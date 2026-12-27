import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  UpscaleJobManager,
  checkFreeSpace,
  estimateUpscaleBytes,
  normalizeUpscaleJobs,
  planUpscaleFolders,
  type StoredUpscaleJob,
  type UpscaleEnginePort,
  type UpscaleJobManagerOptions
} from '../src/main/upscale-jobs'
import { emptyLibrary, type Library, type UpscaleFileResult } from '../src/shared/types'
import { makeZip } from './fixtures'

const MB = 1024 * 1024

function makeLibrary(seriesRoot: string): Library {
  const library = emptyLibrary()
  library.series = [
    {
      id: 'series-1',
      title: 'Test Series',
      rootPath: seriesRoot,
      volumeMap: null,
      spreadOffset: false,
      readingDirection: 'rtl',
      addedAt: 1,
      chapters: [
        {
          key: '1',
          number: 1,
          label: 'Chapter 1',
          file: 'Chapter 1',
          kind: 'images',
          variants: [],
          pageCount: 2
        }
      ]
    }
  ]
  return library
}

/** Only the header of a PNG: enough to read its size. */
const makePng = (width: number, height: number): Buffer => {
  const bytes = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12, 'latin1')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  return bytes
}

function fakeEngine(delayMs = 0): UpscaleEnginePort {
  return {
    detectUpscaler: async () => ({ available: true, gpuName: 'Fake Vulkan GPU' }),
    setPaused: () => {},
    cancel: () => false,
    start: async (raw) => {
      const job = raw as { id: string; inputs: string[]; outputDir: string }
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      await fsp.mkdir(job.outputDir, { recursive: true })
      const files: UpscaleFileResult[] = []
      for (const input of job.inputs) {
        if (/^(?:no picture|$)/.test(readFileSync(input).subarray(0, 10).toString('latin1'))) { files.push({ input, output: null, ok: false, error: `${basename(input)} is damaged, or no picture.`, unreadable: true }); continue }
        const output = join(job.outputDir, `${basename(input).replace(/\.[^.]+$/, '')}.jpg`)
        await fsp.writeFile(output, Buffer.from('jpg'))
        files.push({ input, output, ok: true })
      }
      return { id: job.id, cancelled: false, files, ...(files.some((file) => file.ok) ? {} : { error: `Every page failed to upscale. ${files[0].error}` }) }
    }
  }
}

describe('upscale job persistence', () => {
  it('resumes unfinished jobs as queued and resets their page progress', () => {
    const raw = {
      version: 1,
      jobs: [
        {
          id: 'job-1',
          seriesId: 's1',
          seriesTitle: 'Series',
          chapterKey: '2',
          chapterLabel: 'Chapter 2',
          sourceKind: 'pdf',
          sourcePath: 'C:\\Manga\\Series\\ch2.pdf',
          sourcePageCount: 20,
          outputRoot: 'D:\\Out',
          outputDir: 'D:\\Out\\Series\\Chapter 2',
          workDir: 'D:\\Out\\Series\\.upscaling\\job-1',
          model: 'realesr-animevideov3',
          scale: 2,
          pageCount: 20,
          fileIndex: 8,
          fileCount: 20,
          progress: 42,
          status: 'running',
          stage: 'upscaling',
          createdAt: 10,
          updatedAt: 20
        }
      ]
    }
    const jobs = normalizeUpscaleJobs(raw)
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ id: 'job-1', status: 'queued', stage: 'extracting', progress: 0, fileIndex: 0, fileCount: 0 })
  })

  it('drops malformed entries and forces a valid model/scale pair', () => {
    const jobs = normalizeUpscaleJobs({
      jobs: [
        { id: '../escape', status: 'queued' },
        {
          id: 'x4',
          seriesId: 's1',
          seriesTitle: 'Series',
          chapterKey: '1',
          chapterLabel: 'Chapter 1',
          sourceKind: 'images',
          sourcePath: 'C:\\Manga\\Series\\Chapter 1',
          outputRoot: 'D:\\Out',
          outputDir: 'D:\\Out\\Series\\Chapter 1',
          workDir: 'D:\\Out\\Series\\.upscaling\\x4',
          model: 'realesrgan-x4plus-anime',
          scale: 2,
          pageCount: 4,
          status: 'done',
          createdAt: 1,
          updatedAt: 2
        },
        { id: 'missing-paths', seriesId: 's1', chapterKey: '1', status: 'queued' }
      ]
    })
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ id: 'x4', model: 'realesrgan-x4plus-anime', scale: 4, status: 'done', progress: 100 })
  })
})

describe('upscale output planning', () => {
  it('uses one folder per series and chapter, with a hidden work folder', () => {
    const plan = planUpscaleFolders('D:\\Out', 'Tokyo Ghoul: re', 'Chapter 12', '12', 'job-1')
    expect(plan.seriesDir).toBe('D:\\Out\\Tokyo Ghoul re')
    expect(plan.outputDir).toBe('D:\\Out\\Tokyo Ghoul re\\Chapter 12')
    expect(plan.workDir).toBe('D:\\Out\\Tokyo Ghoul re\\.upscaling\\job-1')
    expect(plan.pagesDir).toBe('D:\\Out\\Tokyo Ghoul re\\.upscaling\\job-1\\pages')
    expect(plan.engineOutputDir).toBe('D:\\Out\\Tokyo Ghoul re\\.upscaling\\job-1\\out')
  })

  it('replaces characters Windows does not allow', () => {
    const plan = planUpscaleFolders('D:\\Out', 'A/B?C*D', 'Chapter 1', '1', 'job-2')
    expect(plan.seriesDir).toBe('D:\\Out\\A B C D')
  })

  it('estimates space and reports a friendly shortage', () => {
    const required = estimateUpscaleBytes({ sourceBytes: 40 * MB, pageCount: 20, kind: 'pdf' })
    expect(required).toBeGreaterThanOrEqual(20 * 6 * MB)
    expect(checkFreeSpace(required + 1, required).ok).toBe(true)
    const short = checkFreeSpace(100 * MB, required)
    expect(short.ok).toBe(false)
    expect(short.message).toMatch(/Not enough free space on the output drive/)
    expect(short.message).toMatch(/GB/)
  })
})

describe('UpscaleJobManager', () => {
  let root: string
  let userData: string
  let seriesRoot: string
  let outputRoot: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'manga-shelf-upscale-jobs-'))
    userData = join(root, 'userdata')
    seriesRoot = join(root, 'library', 'Test Series')
    outputRoot = join(root, 'out')
    mkdirSync(userData, { recursive: true })
    mkdirSync(join(seriesRoot, 'Chapter 1'), { recursive: true })
    writeFileSync(join(seriesRoot, 'Chapter 1', '001.png'), Buffer.from('page-1'))
    writeFileSync(join(seriesRoot, 'Chapter 1', '002.png'), Buffer.from('page-2'))
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const makeManager = (
    engine: UpscaleEnginePort,
    freeBytes = 10_000 * MB,
    extra: Partial<UpscaleJobManagerOptions> = {}
  ): UpscaleJobManager =>
    new UpscaleJobManager({
      directory: userData,
      readLibrary: () => makeLibrary(seriesRoot),
      defaultOutputRoot: outputRoot,
      getModel: () => ({ model: 'realesr-animevideov3', scale: 2 }),
      engine,
      freeBytes: async () => freeBytes,
      now: () => 1000,
      ...extra
    })

  it('takes a drive as its output folder, although Windows refuses to make a drive', async () => {
    mkdirSync(outputRoot)
    const { mkdir } = fsp
    // What Windows answers for "E:\\", though the drive is there.
    vi.spyOn(fsp, 'mkdir').mockImplementation(async (path, ...rest) => { if (String(path) === outputRoot) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return mkdir(path, ...rest) })
    try {
      const manager = makeManager(fakeEngine())
      manager.startProcessing()
      await manager.start('series-1', '1')
      await manager.whenIdle()
      expect(manager.list().map((job) => job.status)).toEqual(['done'])
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('queues a chapter, writes the edition and persists the finished job', async () => {
    const manager = makeManager(fakeEngine())
    manager.startProcessing()
    const queued = await manager.start('series-1', '1')
    expect(['queued', 'running']).toContain(queued.status)
    await manager.whenIdle()

    const done = manager.list().find((job) => job.id === queued.id)
    expect(done).toMatchObject({ status: 'done', progress: 100, pageCount: 2, seriesId: 'series-1', chapterKey: '1' })
    expect(done?.outputDir).toBe(join(outputRoot, 'Test Series', 'Chapter 1'))
    expect(existsSync(join(outputRoot, 'Test Series', 'Chapter 1', '001.jpg'))).toBe(true)
    expect(existsSync(join(outputRoot, 'Test Series', 'Chapter 1', '002.jpg'))).toBe(true)
    expect(existsSync(join(outputRoot, 'Test Series', '.upscaling'))).toBe(false)
    // The editor-facing state never leaks internal paths.
    expect('sourcePath' in (done as object)).toBe(false)

    const saved = JSON.parse(readFileSync(join(userData, 'upscale-jobs.json'), 'utf8'))
    expect(saved.jobs[0]).toMatchObject({ id: queued.id, status: 'done', outputDir: done?.outputDir })

    // A new manager sees the finished job (so the edition can be applied after a restart).
    const restarted = makeManager(fakeEngine())
    expect(restarted.list()).toHaveLength(1)
    expect(restarted.list()[0].status).toBe('done')
  })

  it('upscales each page as far as the screen needs and keeps sharp pages as they are', async () => {
    const chapter = join(seriesRoot, 'Chapter 1')
    writeFileSync(join(chapter, '001.png'), makePng(728, 1087))
    writeFileSync(join(chapter, '002.png'), makePng(1700, 2400))
    writeFileSync(join(chapter, '003.png'), makePng(400, 600))
    let asked: { inputs: string[]; scales?: number[] } | undefined
    const engine = fakeEngine()
    const spying: UpscaleEnginePort = { ...engine, start: (raw) => { asked = raw as typeof asked; return engine.start(raw) } }
    const manager = makeManager(spying, undefined, { getModel: () => ({ model: 'realesr-animevideov3', scale: 2, screen: 1440 }) })
    manager.startProcessing()
    await manager.start('series-1', '1')
    await manager.whenIdle()
    expect(asked?.inputs.map((input) => basename(input))).toEqual(['001.png', '003.png'])
    expect(asked?.scales).toEqual([2, 4])
    expect(manager.list()[0]).toMatchObject({ status: 'done', pageCount: 3 })
    const out = join(outputRoot, 'Test Series', 'Chapter 1')
    expect(readFileSync(join(out, '002.png')).equals(readFileSync(join(chapter, '002.png')))).toBe(true)
    expect(existsSync(join(out, '001.jpg')) && existsSync(join(out, '003.jpg'))).toBe(true)
  })

  it.each([['a folder', false], ['an archive', true]])('leaves no page of %s out: what the program cannot read goes in as it is', async (_what, packed) => {
    const folder = join(seriesRoot, 'Chapter 1')
    writeFileSync(join(folder, '001.jfif'), makePng(728, 1087))
    writeFileSync(join(folder, '003.gif'), 'moving')
    writeFileSync(join(folder, '004.bmp'), 'old')
    rmSync(join(folder, '001.png'))
    const names = ['001.jfif', '002.png', '003.gif', '004.bmp']
    if (packed) writeFileSync(join(seriesRoot, 'Chapter 1.cbz'), makeZip(names.map((name) => ({ name, data: readFileSync(join(folder, name)) }))))
    const library = makeLibrary(seriesRoot)
    if (packed) Object.assign(library.series[0].chapters[0], { file: 'Chapter 1.cbz', kind: 'zip' })
    let asked: string[] = []
    const engine = fakeEngine()
    const manager = makeManager({ ...engine, start: (raw) => { asked = (raw as { inputs: string[] }).inputs.map((input) => basename(input)); return engine.start(raw) } }, undefined, { readLibrary: () => library })
    manager.startProcessing()
    await manager.start('series-1', '1')
    await manager.whenIdle()
    expect(manager.list()[0]).toMatchObject({ status: 'done', pageCount: 4 })
    expect(asked).toEqual(packed ? ['page-0001.jpg', 'page-0002.png'] : ['001.jfif', '002.png'])
    const out = readdirSync(manager.list()[0].outputDir!).sort()
    expect(out).toEqual(packed ? ['page-0001.jpg', 'page-0002.jpg', 'page-0003.gif', 'page-0004.bmp'] : ['001.jpg', '002.jpg', '003.gif', '004.bmp'])
    expect(readFileSync(join(manager.list()[0].outputDir!, out[2]), 'utf8')).toBe('moving')
  })

  it.each([['a folder', false], ['an archive', true]])('a page of %s that the program cannot open costs the others nothing: it goes in as it is, and is named', async (_what, packed) => {
    const folder = join(seriesRoot, 'Chapter 1')
    writeFileSync(join(folder, '003.webp'), 'no picture, only words')
    writeFileSync(join(folder, '004.jpg'), '')
    const names = ['001.png', '002.png', '003.webp', '004.jpg']
    const archive = join(seriesRoot, 'Chapter 1.cbz')
    if (packed) {
      const damaged = randomBytes(4000)
      const bytes = makeZip([...names.map((name) => ({ name, data: readFileSync(join(folder, name)) })), { name: '005.png', data: damaged, deflate: true }])
      // One entry is damaged, the archive around it is whole.
      bytes.fill(0xff, bytes.indexOf('005.png') + 7, bytes.indexOf('005.png') + 900)
      writeFileSync(archive, bytes)
    }
    const library = makeLibrary(seriesRoot)
    if (packed) Object.assign(library.series[0].chapters[0], { file: 'Chapter 1.cbz', kind: 'zip' })
    const manager = makeManager(fakeEngine(), undefined, { readLibrary: () => library })
    manager.startProcessing()
    await manager.start('series-1', '1')
    await manager.whenIdle()
    const [job] = manager.list()
    expect(job).toMatchObject({ status: 'done', pageCount: packed ? 5 : 4, failedPages: packed ? [3, 4, 5] : [3, 4] })
    const out = readdirSync(job.outputDir!).sort()
    expect(out).toEqual(packed ? ['page-0001.jpg', 'page-0002.jpg', 'page-0003.webp', 'page-0004.jpg', 'page-0005.png'] : ['001.jpg', '002.jpg', '003.webp', '004.jpg'])
    expect(readFileSync(join(job.outputDir!, out[2]), 'utf8')).toBe('no picture, only words')
  })

  it('a chapter without a single page the program can open says so and makes no copy', async () => {
    for (const name of ['001.png', '002.png']) writeFileSync(join(seriesRoot, 'Chapter 1', name), 'no picture')
    const manager = makeManager(fakeEngine())
    manager.startProcessing()
    await manager.start('series-1', '1')
    await manager.whenIdle()
    expect(manager.list()[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('Every page failed') })
    expect(existsSync(join(outputRoot, 'Test Series', 'Chapter 1'))).toBe(false)
  })

  it('says so when every page is sharp enough already, and changes nothing', async () => {
    for (const name of ['001.png', '002.png']) writeFileSync(join(seriesRoot, 'Chapter 1', name), makePng(1700, 2400))
    const manager = makeManager(fakeEngine(), undefined, { getModel: () => ({ model: 'realesr-animevideov3', scale: 2, screen: 1080 }) })
    manager.startProcessing()
    await manager.start('series-1', '1')
    await manager.whenIdle()
    expect(manager.list()[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('already sharp enough for a Full HD screen') })
    expect(existsSync(join(outputRoot, 'Test Series', 'Chapter 1'))).toBe(false)
  })

  it('resumes a job that was running when the app last closed', async () => {
    const id = 'resume-job'
    const job: StoredUpscaleJob = {
      id,
      seriesId: 'series-1',
      seriesTitle: 'Test Series',
      chapterKey: '1',
      chapterLabel: 'Chapter 1',
      sourceKind: 'images',
      sourcePath: join(seriesRoot, 'Chapter 1'),
      sourcePageCount: 2,
      outputRoot,
      outputDir: join(outputRoot, 'Test Series', 'Chapter 1'),
      workDir: join(outputRoot, 'Test Series', '.upscaling', id),
      model: 'realesr-animevideov3',
      scale: 2,
      pageCount: 2,
      fileIndex: 1,
      fileCount: 2,
      progress: 50,
      status: 'running',
      stage: 'upscaling',
      createdAt: 1,
      updatedAt: 2
    }
    writeFileSync(
      join(userData, 'upscale-jobs.json'),
      JSON.stringify({ version: 1, jobs: [job] }),
      'utf8'
    )
    const manager = makeManager(fakeEngine())
    expect(manager.list()[0]).toMatchObject({ id, status: 'queued', progress: 0 })
    manager.startProcessing()
    await manager.whenIdle()
    expect(manager.list()[0]).toMatchObject({ id, status: 'done', progress: 100 })
    expect(readdirSync(join(outputRoot, 'Test Series', 'Chapter 1')).sort()).toEqual(['001.jpg', '002.jpg'])
  })

  it('refuses to start when the output drive is almost full', async () => {
    const manager = makeManager(fakeEngine(), 100 * MB)
    manager.startProcessing()
    await expect(manager.start('series-1', '1')).rejects.toThrow(/Not enough free space on the output drive/)
    expect(manager.list()).toHaveLength(0)
  })

  it('fails with a clear message when the source chapter disappears mid-job', async () => {
    const manager = makeManager(fakeEngine(), 10_000 * MB, { delayMs: 250 })
    manager.startProcessing()
    const job = await manager.start('series-1', '1')
    rmSync(join(seriesRoot, 'Chapter 1'), { recursive: true, force: true })
    await manager.whenIdle()
    expect(manager.list().find((item) => item.id === job.id)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/no longer be found|missing or empty/)
    })
  })

  it('marks a crashed chapter as failed and can retry it', async () => {    let failing = true
    const working = fakeEngine()
    const engine: UpscaleEnginePort = {
      ...working,
      start: async (raw) => {
        if (failing) throw new Error('The upscaler crashed on this page.')
        return working.start(raw)
      }
    }
    const manager = makeManager(engine)
    manager.startProcessing()
    const job = await manager.start('series-1', '1')
    await manager.whenIdle()
    const failed = manager.list().find((item) => item.id === job.id)
    expect(failed).toMatchObject({ status: 'failed', error: expect.stringMatching(/crashed/) })
    expect(existsSync(join(outputRoot, 'Test Series', 'Chapter 1'))).toBe(false)

    failing = false
    manager.retry(job.id)
    expect(['queued', 'running']).toContain(manager.list().find((item) => item.id === job.id)?.status)
    await manager.whenIdle()
    expect(manager.list().find((item) => item.id === job.id)).toMatchObject({ status: 'done', progress: 100 })
    expect(existsSync(join(outputRoot, 'Test Series', 'Chapter 1', '001.jpg'))).toBe(true)
  })

  it('refuses an output folder inside a manga folder', async () => {
    const manager = new UpscaleJobManager({
      directory: userData,
      readLibrary: () => makeLibrary(seriesRoot),
      defaultOutputRoot: join(seriesRoot, 'Upscaled'),
      getModel: () => ({ model: 'realesr-animevideov3', scale: 2 }),
      engine: fakeEngine(),
      freeBytes: async () => 10_000 * MB
    })
    await expect(manager.start('series-1', '1')).rejects.toThrow(/outside your series folders/)
  })

  it('refuses an output folder where the per-series folder would be a manga folder', async () => {
    const manager = new UpscaleJobManager({
      directory: userData,
      readLibrary: () => makeLibrary(seriesRoot),
      defaultOutputRoot: join(root, 'library'),
      getModel: () => ({ model: 'realesr-animevideov3', scale: 2 }),
      engine: fakeEngine(),
      freeBytes: async () => 10_000 * MB
    })
    await expect(manager.start('series-1', '1')).rejects.toThrow(/is a series folder/)
  })
})

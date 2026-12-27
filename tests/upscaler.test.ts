import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_UPSCALER_MODEL,
  DEFAULT_UPSCALER_SCALE,
  ProgressParser,
  UPSCALER_EXE,
  UpscalerEngine,
  describeUpscalerFailure,
  encodePng,
  isPathInside,
  parseGpuName,
  resolveUpscalerLocation,
  validateUpscaleJob,
  type UpscalerEngineOptions
} from '../src/main/upscaler'
import { describeError } from '../src/shared/errors'
import type { UpscaleProgress } from '../src/shared/types'

const FAKE = fileURLToPath(new URL('./fixtures/fake-upscaler.mjs', import.meta.url))

describe('Real-ESRGAN stderr progress parser', () => {
  it('reads percentages across arbitrary chunks and carriage returns', () => {
    const parser = new ProgressParser()
    expect(parser.push('0.00%\r25.0')).toEqual([0])
    expect(parser.push('0%\r50.00%\r')).toEqual([25, 50])
    expect(parser.push('75.00%\r')).toEqual([75])
    expect(parser.flush()).toEqual([])
  })

  it('reads a trailing percentage that arrived without a newline', () => {
    const parser = new ProgressParser()
    expect(parser.push('12.5')).toEqual([])
    expect(parser.push('0%')).toEqual([])
    expect(parser.flush()).toEqual([12.5])
    expect(parser.flush()).toEqual([])
  })

  it('ignores device noise and keeps values sane', () => {
    const parser = new ProgressParser()
    expect(parser.push('[0 AMD Radeon RX 6600 XT]  queueC=1[8]  queueG=0[8]\n')).toEqual([])
    expect(parser.push('5.5%\n300%\n5.5%\n100.00%\r100.00%\r')).toEqual([5.5, 100])
  })

  it('finds the Vulkan device name', () => {
    const log = [
      '[0 AMD Radeon RX 6600 XT]  queueC=1[8]  queueG=0[8]  queueT=2[1]',
      '[1 Intel(R) UHD Graphics 630]  queueC=0[1]  queueG=0[1]',
      '0.00%'
    ].join('\n')
    expect(parseGpuName(log)).toBe('AMD Radeon RX 6600 XT')
    expect(parseGpuName('0.00%\n100.00%')).toBeUndefined()
  })

  it('explains failed runs in plain language', () => {
    expect(describeUpscalerFailure('find_blob failed: missing model', 1)).toMatch(/model files are missing.*Install Manga Shelf again/)
    expect(describeUpscalerFailure('something odd happened', 3)).toContain('something odd happened')
    expect(describeUpscalerFailure('', 3)).toContain('code 3')
  })

  it('says the same truth to everybody whose PC has no Vulkan, whoever made its graphics card', () => {
    // What the real tool prints, and how Windows ends it before its first line where vulkan-1.dll is missing (Node may give the code with a sign).
    const said = [describeUpscalerFailure('vkCreateInstance failed -9', 255), describeUpscalerFailure('', 3221225781), describeUpscalerFailure('', -1073741515)]
    expect(new Set(said).size).toBe(1)
    expect(said[0]).toMatch(/graphics card/)
    expect(said[0]).toMatch(/NVIDIA, AMD or Intel/)
    // The window shows a longer one, or one with a path in it, as "Something went wrong".
    expect(describeError(new Error(said[0]))).toBe(said[0])
    expect(describeUpscalerFailure('', 0xC0000005)).toMatch(/stopped.*driver/)
  })
  it('never sends a reader to the tools of developers', async () => {
    const nowhere = new UpscalerEngine({ executable: join(tmpdir(), 'no-such-folder', 'tool.exe') })
    const { reason } = await nowhere.detectUpscaler()
    expect(reason).toMatch(/Install Manga Shelf again/)
    for (const text of [reason!, describeUpscalerFailure('find_blob failed', 1)]) expect(text).not.toMatch(/npm|fetch-tools|Real-ESRGAN/)
  })
})

describe('upscaler paths', () => {
  const root = resolve('upscaler-test-root')

  it('resolves vendor/ in development and resources/ when packaged', () => {
    const dev = resolveUpscalerLocation({ isPackaged: false, appPath: root, resourcesPath: join(root, 'resources') })
    expect(dev.executable).toBe(join(root, 'vendor', 'realesrgan', UPSCALER_EXE))
    expect(dev.modelsDir).toBe(join(root, 'vendor', 'realesrgan', 'models'))
    const packaged = resolveUpscalerLocation({
      isPackaged: true,
      appPath: join(root, 'app.asar'),
      resourcesPath: join(root, 'resources')
    })
    expect(packaged.executable).toBe(join(root, 'resources', 'realesrgan', UPSCALER_EXE))
  })

  it('knows what is inside a folder', () => {
    const outside = join(root, '..', 'outside')
    expect(isPathInside(root, join(root, 'page.png'))).toBe(true)
    expect(isPathInside(root, join(root, 'sub', 'page.png'))).toBe(true)
    expect(isPathInside(root, join(outside, 'page.png'))).toBe(false)
    expect(isPathInside(root, root)).toBe(false)
    expect(isPathInside(root, join(root, '..', 'escape.png'))).toBe(false)
  })

  it('encodes a probe PNG without native image libraries', () => {
    const png = encodePng(16, 16, (x, y) => [x * 16, y * 16, 128])
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(16)
    expect(png.readUInt32BE(20)).toBe(16)
  })
})

describe('upscale job validation', () => {
  let root: string
  let pages: string
  let outputDir: string
  let page: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'manga-shelf-upscaler-validate-'))
    pages = join(root, 'pages')
    outputDir = join(root, 'out')
    mkdirSync(pages, { recursive: true })
    page = join(pages, 'page-1.png')
    writeFileSync(page, 'not decoded during validation')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('fills in the manga defaults and keeps names and order', () => {
    const second = join(pages, 'page-2.JPG')
    writeFileSync(second, 'x')
    const prepared = validateUpscaleJob({ id: 'job_1', inputs: [page, second], outputDir })
    expect(prepared.model).toBe(DEFAULT_UPSCALER_MODEL)
    expect(prepared.scale).toBe(DEFAULT_UPSCALER_SCALE)
    expect(prepared.files.map((file) => file.target)).toEqual([
      join(outputDir, 'page-1.png'),
      join(outputDir, 'page-2.JPG')
    ])
    expect(prepared.files.map((file) => file.format)).toEqual(['png', 'jpg'])
    expect(prepared.files.every((file) => isPathInside(outputDir, file.temp))).toBe(true)
  })

  it('rejects unsafe or ambiguous requests before any process starts', () => {
    const base = { id: 'job_1', inputs: [page], outputDir }
    expect(() => validateUpscaleJob(null)).toThrow(/Invalid/)
    expect(() => validateUpscaleJob({ ...base, id: '../escape' })).toThrow(/id/)
    expect(() => validateUpscaleJob({ ...base, inputs: [] })).toThrow(/at least one/)
    expect(() => validateUpscaleJob({ ...base, inputs: ['page-1.png'] })).toThrow(/absolute/)
    expect(() => validateUpscaleJob({ ...base, inputs: [join(pages, 'notes.txt')] })).toThrow(/PNG, JPG or WebP/)
    expect(() => validateUpscaleJob({ ...base, inputs: [page, page] })).toThrow(/listed twice/)
    expect(() => validateUpscaleJob({ ...base, outputDir: 'relative/out' })).toThrow(/absolute output/)
    expect(() => validateUpscaleJob({ ...base, outputDir: pages })).toThrow(/other than/)
    expect(() => validateUpscaleJob({ ...base, model: 'nope' })).toThrow(/Unknown/)
    expect(() => validateUpscaleJob({ ...base, model: 'realesrgan-x4plus-anime', scale: 2 })).toThrow(/4×/)
  })

  it('refuses two pages that would overwrite each other', () => {
    const other = join(root, 'other')
    mkdirSync(other)
    writeFileSync(join(other, 'page-1.png'), 'x')
    expect(() => validateUpscaleJob({ id: 'job_1', inputs: [page, join(other, 'page-1.png')], outputDir })).toThrow(
      /share the file name/
    )
  })

  it('refuses to write over the source pages', () => {
    const nested = join(pages, 'out')
    const prepared = validateUpscaleJob({ id: 'job_1', inputs: [page], outputDir: nested })
    expect(prepared.files[0].target).toBe(join(nested, 'page-1.png'))
    expect(() => validateUpscaleJob({ id: 'job_2', inputs: [join(nested, 'page-1.png')], outputDir: nested })).toThrow(
      /source images|other than/
    )
  })

  it('writes every page in the requested format (the chapter edition uses JPEG)', () => {
    const prepared = validateUpscaleJob({ id: 'job_jpg', inputs: [page], outputDir, format: 'jpg' })
    expect(prepared.files[0].target).toBe(join(outputDir, 'page-1.jpg'))
    expect(prepared.files[0].format).toBe('jpg')
    expect(prepared.files[0].temp.endsWith('.jpg')).toBe(true)
    expect(() => validateUpscaleJob({ id: 'job_bad_format', inputs: [page], outputDir, format: 'gif' })).toThrow(/format/)
  })
})

describe('upscaler engine with a fake executable', () => {
  let root: string
  let pages: string
  let outputDir: string
  let modelsDir: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'manga-shelf-upscaler-engine-'))
    pages = join(root, 'pages')
    outputDir = join(root, 'out')
    modelsDir = join(root, 'realesrgan', 'models')
    mkdirSync(pages, { recursive: true })
    mkdirSync(modelsDir, { recursive: true })
    for (const scale of [2, 3, 4]) {
      writeFileSync(join(modelsDir, `realesr-animevideov3-x${scale}.param`), '')
      writeFileSync(join(modelsDir, `realesr-animevideov3-x${scale}.bin`), '')
    }
    writeFileSync(join(modelsDir, 'realesrgan-x4plus-anime.param'), '')
    writeFileSync(join(modelsDir, 'realesrgan-x4plus-anime.bin'), '')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const makePage = (name: string): string => {
    const path = join(pages, name)
    writeFileSync(path, encodePng(8, 8, (x, y) => [x * 30, y * 30, 90]))
    return path
  }

  const makeEngine = (events: UpscaleProgress[], extra: Partial<UpscalerEngineOptions> = {}): UpscalerEngine =>
    new UpscalerEngine({
      executable: process.execPath,
      executableArgs: [FAKE],
      modelsDir,
      tempDir: join(root, 'tmp'),
      probeTimeoutMs: 15_000,
      fileTimeoutMs: 20_000,
      onProgress: (progress) => events.push(progress),
      ...extra
    })

  it('detects the Vulkan GPU with a real probe run', async () => {
    const events: UpscaleProgress[] = []
    const status = await makeEngine(events).detectUpscaler()
    expect(status).toEqual({ available: true, gpuName: 'Fake Vulkan GPU' })
  })

  it('reports a friendly reason when the executable is missing', async () => {
    const events: UpscaleProgress[] = []
    const status = await makeEngine(events, { executable: join(root, 'missing', UPSCALER_EXE) }).detectUpscaler()
    expect(status.available).toBe(false)
    expect(status.reason).toMatch(/Upscaling is missing/)
  })

  it('upscales pages in order, keeps names, and survives a bad page', async () => {
    const events: UpscaleProgress[] = []
    const first = makePage('page-1.png')
    const bad = makePage('bad-page.png')
    const last = makePage('page-3.png')
    const engine = makeEngine(events)
    const result = await engine.start({ id: 'job-1', inputs: [first, bad, last], outputDir })

    expect(result.cancelled).toBe(false)
    expect(result.error).toBeUndefined()
    expect(result.files.map((file) => file.input)).toEqual([first, bad, last])
    expect(result.files.map((file) => file.ok)).toEqual([true, false, true])
    expect(result.files[1].error).toMatch(/could not decode page/)
    expect(result.files[0].output).toBe(join(outputDir, 'page-1.png'))
    expect(existsSync(join(outputDir, 'page-1.png'))).toBe(true)
    expect(existsSync(join(outputDir, 'page-3.png'))).toBe(true)
    expect(existsSync(join(outputDir, 'bad-page.png'))).toBe(false)
    expect(readdirSync(outputDir).filter((name) => name.includes('partial'))).toEqual([])

    expect(events.filter((event) => event.phase === 'file-done')).toHaveLength(2)
    expect(events.filter((event) => event.phase === 'file-error')).toHaveLength(1)
    expect(events.some((event) => event.phase === 'running' && event.fileProgress > 0)).toBe(true)
    expect(events.at(-1)).toMatchObject({ phase: 'done', progress: 100, fileCount: 3 })
  })

  it('a picture the tool cannot open is told apart from a page that failed, and not tried twice', async () => {
    const events: UpscaleProgress[] = []
    const [good, words, empty, bad] = ['page-1.png', 'page-2.jpg', 'page-3.webp', 'bad-4.png'].map((name) => makePage(name))
    writeFileSync(words, 'no picture, only words')
    writeFileSync(empty, '')
    const result = await makeEngine(events).start({ id: 'unreadable', inputs: [good, words, empty, bad], outputDir: join(root, 'out-unreadable'), model: 'realesr-animevideov3', scale: 2, format: 'jpg' })
    expect(result.files.map(({ ok, unreadable }) => [ok, unreadable ?? false])).toEqual([[true, false], [false, true], [false, true], [false, false]])
    expect(result.files[1].error).toBe('page-2.jpg is damaged or not a picture.')
    expect(events.filter((event) => event.attempt).map((event) => event.fileIndex)).toEqual([3])
    expect(result.error).toBeUndefined()
  })

  it('fails the whole job only when every page fails', async () => {
    const events: UpscaleProgress[] = []
    const engine = makeEngine(events)
    const result = await engine.start({
      id: 'job-all-bad',
      inputs: [makePage('bad-1.png'), makePage('bad-2.png')],
      outputDir
    })
    expect(result.files.filter((file) => file.ok)).toHaveLength(0)
    expect(result.error).toMatch(/Every page failed/)
    expect(events.at(-1)).toMatchObject({ phase: 'failed', error: expect.stringMatching(/Every page failed/) })
    expect(readdirSync(outputDir)).toEqual([])
  })

  it('retries a crashed page once and keeps the chapter going', async () => {
    const events: UpscaleProgress[] = []
    const engine = makeEngine(events)
    const flaky = makePage('flaky-page.png')
    const good = makePage('page-2.png')
    const result = await engine.start({ id: 'job-retry', inputs: [flaky, good], outputDir })

    expect(result.files.map((file) => file.ok)).toEqual([true, true])
    expect(existsSync(join(outputDir, 'flaky-page.png'))).toBe(true)
    expect(existsSync(join(outputDir, 'page-2.png'))).toBe(true)
    expect(events.some((event) => event.attempt === 1)).toBe(true)
    expect(readdirSync(outputDir).filter((name) => name.includes('flaky-attempted'))).toEqual([])
  })

  it('waits while paused before starting the next page', async () => {
    const events: UpscaleProgress[] = []
    const engine = makeEngine(events)
    const page = makePage('page-1.png')
    engine.setPaused(true)
    const running = engine.start({ id: 'job-pause', inputs: [page], outputDir })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(existsSync(join(outputDir, 'page-1.png'))).toBe(false)
    engine.setPaused(false)
    const result = await running
    expect(result.files.map((file) => file.ok)).toEqual([true])
    expect(existsSync(join(outputDir, 'page-1.png'))).toBe(true)
  })

  it.each([['one page after the other', false], ['several pages in one run', true]])('writes into folders with Arabic and Japanese names: %s', async (_name, interactive) => {
    const publicDir = join(root, 'public')
    const before = process.env.PUBLIC
    process.env.PUBLIC = publicDir
    try {
      const inputs = ['صفحة 1.png', 'page-2.png'].map((name) => join(root, 'رواية', name))
      mkdirSync(join(root, 'رواية'), { recursive: true })
      for (const input of inputs) writeFileSync(input, encodePng(8, 8, () => [1, 2, 3]))
      const folder = join(root, '漫画', 'الفصل 1')
      // The temporary folder of somebody whose Windows user name is Arabic.
      const engine = makeEngine([], { tempDir: join(root, 'مستخدم', 'temp') })
      expect((await engine.detectUpscaler()).available).toBe(true)
      const result = await engine.start({ id: 'arabic', inputs, outputDir: folder, format: 'jpg', interactive })
      expect(result.files.map((file) => file.ok)).toEqual([true, true])
      expect(readdirSync(folder).sort()).toEqual(['page-2.jpg', 'صفحة 1.jpg'])
      expect(readdirSync(join(publicDir, 'Manga Shelf'))).toEqual([])
    } finally {
      if (before === undefined) delete process.env.PUBLIC
      else process.env.PUBLIC = before
    }
  })

  it('kills the active process and removes the partial output on cancel', async () => {
    const events: UpscaleProgress[] = []
    const slow = makePage('slow-page.png')
    let release: () => void = () => {}
    const sawProgress = new Promise<void>((resolvePromise) => {
      release = resolvePromise
    })
    const engine = makeEngine(events, {
      onProgress: (progress) => {
        events.push(progress)
        if (progress.id === 'job-cancel' && progress.phase === 'running' && progress.fileProgress > 0) release()
      }
    })

    const running = engine.start({ id: 'job-cancel', inputs: [slow], outputDir })
    await Promise.race([
      sawProgress,
      new Promise<void>((_resolve, reject) => setTimeout(() => reject(new Error('fake upscaler never reported progress')), 8000))
    ])
    expect(engine.cancel('job-cancel')).toBe(true)
    expect(engine.cancel('unknown-job')).toBe(false)

    const result = await running
    expect(result.cancelled).toBe(true)
    expect(existsSync(join(outputDir, 'slow-page.png'))).toBe(false)
    expect(readdirSync(outputDir)).toEqual([])
    expect(events.at(-1)?.phase).toBe('cancelled')
  })
})

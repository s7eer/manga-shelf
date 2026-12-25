/** What enlarging a chapter may never do to folders that are not its own. */
import { existsSync, mkdirSync, mkdtempSync, promises as fsp, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UpscaleJobManager, normalizeUpscaleJobs, type UpscaleEnginePort, type UpscaleJobManagerOptions } from '../src/main/upscale-jobs'
import { emptyLibrary, type Library, type Series } from '../src/shared/types'
import { withUpscaledVariant } from '../src/shared/variants'

const dirs: string[] = []
const fresh = () => { const dir = mkdtempSync(join(tmpdir(), 'manga-enlarge-')); dirs.push(dir); return dir }
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

/** Writes down whose page it was given, so a test can see whose pages lie where. */
const engine: UpscaleEnginePort = {
  detectUpscaler: async () => ({ available: true }), setPaused: () => {}, cancel: () => false,
  start: async (raw) => {
    const job = raw as { id: string; inputs: string[]; outputDir: string }
    await fsp.mkdir(job.outputDir, { recursive: true })
    const files = []
    for (const input of job.inputs) {
      const output = join(job.outputDir, `${basename(input).replace(/\.[^.]+$/, '')}.jpg`)
      await fsp.writeFile(output, `made from ${readFileSync(input, 'latin1').slice(-7).trim()}`)
      files.push({ input, output, ok: true })
    }
    return { id: job.id, cancelled: false, files }
  }
}
const work = (root: string, id: string, title: string, mark: string): Series => {
  mkdirSync(join(root, 'Chapter 1'), { recursive: true })
  writeFileSync(join(root, 'Chapter 1', '001.png'), mark.padStart(7))
  return { id, title, rootPath: root, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [{ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1', kind: 'images', variants: [] }] }
}
const setup = (dir: string, output: string, works: Series[], extra: Partial<UpscaleJobManagerOptions> = {}) => {
  const library: Library = { ...emptyLibrary(), series: works }
  const manager = new UpscaleJobManager({ directory: dir, readLibrary: () => library, defaultOutputRoot: output, getModel: () => ({ model: 'realesr-animevideov3', scale: 2 }), engine, freeBytes: async () => 1e12, ...extra })
  manager.startProcessing()
  /** Enlarge chapter 1 of a work, and note its new edition in the library as the window does. */
  const enlarge = async (seriesId: string): Promise<string> => {
    const { id } = await manager.start(seriesId, '1')
    await manager.whenIdle()
    const { outputDir } = manager.list().find((job) => job.id === id)!
    const series = library.series.find((item) => item.id === seriesId)!
    series.chapters = [withUpscaledVariant(series.chapters[0], outputDir)]
    return outputDir
  }
  return { manager, library, enlarge }
}
const pageOf = (folder: string): string => readFileSync(join(folder, '001.jpg'), 'utf8')

describe('the folder of enlarged chapters', () => {
  it('leaves a folder of the same name alone that the app did not make', async () => {
    const dir = fresh()
    // The English scans lie in the folder the person chose for enlarged pages, and are not in the library.
    const mine = join(dir, 'Manga', 'Berserk', 'Chapter 1')
    mkdirSync(mine, { recursive: true })
    for (let page = 1; page <= 20; page++) writeFileSync(join(mine, `english_${page}.png`), 'mine')
    const { enlarge } = setup(dir, join(dir, 'Manga'), [work(join(dir, 'arabic', 'Berserk'), 'berserk-a1b2c3', 'Berserk', 'ARABIC')])
    const made = await enlarge('berserk-a1b2c3')
    expect(readdirSync(mine)).toHaveLength(20)
    expect(readdirSync(join(dir, 'Manga', 'Berserk'))).toEqual(['Chapter 1'])
    expect(made).toBe(join(dir, 'Manga', 'Berserk (a1b2c3)', 'Chapter 1'))
    expect(pageOf(made)).toBe('made from ARABIC')
  })

  it('keeps two works of one title apart', async () => {
    const dir = fresh()
    const { manager, enlarge } = setup(dir, join(dir, 'Upscaled'), [work(join(dir, 'ar', 'Berserk'), 'berserk-aaaaaa', 'Berserk', 'ARABIC'), work(join(dir, 'en', 'Berserk'), 'berserk-eeeeee', 'Berserk', 'ENGLISH')])
    const first = await enlarge('berserk-aaaaaa')
    const second = await enlarge('berserk-eeeeee')
    expect(dirname(first)).toBe(join(dir, 'Upscaled', 'Berserk'))
    expect([pageOf(first), pageOf(second)]).toEqual(['made from ARABIC', 'made from ENGLISH'])
    // Also when both wait in the queue at once.
    const waiting = await Promise.all([manager.start('berserk-aaaaaa', '1'), manager.start('berserk-eeeeee', '1')])
    await manager.whenIdle()
    const folders = manager.list().filter((job) => waiting.some(({ id }) => id === job.id)).map((job) => job.outputDir)
    expect(folders.map(pageOf).sort()).toEqual(['made from ARABIC', 'made from ENGLISH'])
  })

  it('moves the older edition of the same chapter to the Recycle Bin', async () => {
    const dir = fresh()
    const binned: string[] = []
    const { enlarge } = setup(dir, join(dir, 'Upscaled'), [work(join(dir, 'books'), 'one', 'One', 'FIRST')], {
      trash: async (path) => { binned.push(path); renameSync(path, join(dir, 'bin')) }
    })
    const first = await enlarge('one')
    writeFileSync(join(first, 'my note.txt'), 'kept in the bin')
    writeFileSync(join(dir, 'books', 'Chapter 1', '001.png'), 'SECOND ')
    expect(await enlarge('one')).toBe(first)
    expect(pageOf(first)).toBe('made from SECOND')
    expect(binned).toEqual([first])
    expect(readdirSync(join(dir, 'bin')).sort()).toEqual(['001.jpg', 'my note.txt'])
  })

  it('keeps the older edition when the drive does not take the new pages', async () => {
    const dir = fresh()
    const { manager, enlarge } = setup(dir, join(dir, 'Upscaled'), [work(join(dir, 'books'), 'one', 'One', 'FIRST')], { trash: async (path) => rmSync(path, { recursive: true }) })
    const first = await enlarge('one')
    const { open } = fsp
    vi.spyOn(fsp, 'open').mockImplementation(async (...given) => { const file = await open(...given); file.sync = async () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }) }; return file })
    await manager.start('one', '1')
    await manager.whenIdle()
    expect(manager.list().at(-1)?.status).toBe('failed')
    expect(pageOf(first)).toBe('made from FIRST')
  })

  it('puts the new one beside the older one when there is no Recycle Bin', async () => {
    const dir = fresh()
    const { enlarge } = setup(dir, join(dir, 'Upscaled'), [work(join(dir, 'books'), 'one', 'One', 'FIRST')], { trash: async () => { throw new Error('This drive has no Recycle Bin.') } })
    const first = await enlarge('one')
    expect(await enlarge('one')).toBe(`${first} (2)`)
    expect(existsSync(join(first, '001.jpg'))).toBe(true)
  })

  it('never takes a folder that appeared while the pages were being made', async () => {
    const dir = fresh()
    const { enlarge } = setup(dir, join(dir, 'Upscaled'), [work(join(dir, 'books'), 'one', 'One', 'MINE')], {
      engine: { ...engine, start: async (raw) => {
        mkdirSync(join(dir, 'Upscaled', 'One', 'Chapter 1'), { recursive: true })
        writeFileSync(join(dir, 'Upscaled', 'One', 'Chapter 1', 'other.txt'), 'x')
        return engine.start(raw)
      } }, trash: async (path) => rmSync(path, { recursive: true })
    })
    expect(await enlarge('one')).toBe(join(dir, 'Upscaled', 'One', 'Chapter 1 (2)'))
    expect(existsSync(join(dir, 'Upscaled', 'One', 'Chapter 1', 'other.txt'))).toBe(true)
  })
})

describe('a damaged or edited queue', () => {
  const saved = (dir: string, change: object) => ({ version: 1, jobs: [{ id: 'j1', seriesId: 's', seriesTitle: 'S', chapterKey: '1', chapterLabel: 'C', sourceKind: 'images', sourcePath: join(dir, 'gone'), outputRoot: join(dir, 'out'), outputDir: join(dir, 'out', 'S', 'C'), workDir: join(dir, 'out', 'S', '.upscaling', 'j1'), model: 'realesr-animevideov3', scale: 2, status: 'queued', ...change }] })
  it('cannot point the clean-up at another folder', async () => {
    const dir = fresh()
    const precious = join(dir, 'precious')
    mkdirSync(precious)
    writeFileSync(join(precious, 'a.txt'), 'x')
    writeFileSync(join(dir, 'upscale-jobs.json'), JSON.stringify(saved(dir, { workDir: precious })))
    const { manager } = setup(dir, join(dir, 'out'), [])
    await manager.whenIdle()
    expect(manager.list()[0].status).toBe('failed')
    expect(existsSync(join(precious, 'a.txt'))).toBe(true)
  })
  it('is only believed when its result lies where results go', () => {
    const dir = 'C:\\books'
    expect(normalizeUpscaleJobs(saved(dir, {}))).toHaveLength(1)
    for (const outputDir of ['C:\\books\\out', 'C:\\books\\out\\S', 'C:\\books\\out\\S\\C\\D', 'C:\\books\\out\\..\\S\\C', 'C:\\Windows\\S', 'C:\\books\\out\\S\\.upscaling']) expect(normalizeUpscaleJobs(saved(dir, { outputDir })), outputDir).toHaveLength(0)
  })
})

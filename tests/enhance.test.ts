import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EnhanceCache } from '../src/main/enhance-cache'
import { EnhanceManager, parseEnhanceSource, validateEnhanceRequest } from '../src/main/enhance'
import { UpscalerEngine, encodePng, isPathInside } from '../src/main/upscaler'
import type { EnhanceEvent, UpscaleProgress } from '../src/shared/types'

const FAKE = fileURLToPath(new URL('./fixtures/fake-upscaler.mjs', import.meta.url))

interface Run { start: number; end: number; folder: boolean; pages: number; ok: boolean }

describe('enhance requests and sources', () => {
  const allowed = (path: string) => isPathInside('C:\\Manga', path)

  it('accepts library chapters only', () => {
    const pdf = `manga://file/${encodeURIComponent('C:\\Manga\\Series\\ch01.pdf')}`
    expect(parseEnhanceSource(pdf, allowed)).toMatchObject({ kind: 'pdf', path: resolve('C:\\Manga\\Series\\ch01.pdf') })
    expect(parseEnhanceSource(`manga://img/${encodeURIComponent('C:\\Manga\\Series\\Chapter 3')}`, allowed)?.kind).toBe('images')
    expect(parseEnhanceSource(`manga://zip/${encodeURIComponent('C:\\Manga\\Series\\ch02.cbz')}`, allowed)?.kind).toBe('zip')
  })

  it('rejects paths outside the library, traversal, device paths and wrong types', () => {
    const bad = [
      `manga://file/${encodeURIComponent('C:\\Windows\\win.ini')}`,
      `manga://file/${encodeURIComponent('C:\\Manga\\..\\Windows\\a.pdf')}`,
      `manga://img/${encodeURIComponent('\\\\?\\C:\\Manga\\x')}`,
      `manga://file/${encodeURIComponent('C:\\Manga\\Series\\ch01.exe')}`,
      `manga://zip/${encodeURIComponent('C:\\Manga\\Series\\ch01.pdf')}`,
      `manga://enhanced/${'a'.repeat(40)}.jpg`,
      'https://example.com/a.pdf',
      42
    ]
    for (const url of bad) expect(parseEnhanceSource(url, allowed)).toBeNull()
  })

  it('validates request shapes', () => {
    expect(validateEnhanceRequest({ generation: 1, sourceUrl: 'x', pages: [3, 3, 4], visibleCount: 9 }))
      .toEqual({ generation: 1, sourceUrl: 'x', pages: [3, 4], visibleCount: 2 })
    expect(() => validateEnhanceRequest({ generation: 1, sourceUrl: 'x', pages: [0] })).toThrow()
    expect(() => validateEnhanceRequest({ generation: -1, sourceUrl: 'x', pages: [] })).toThrow()
    expect(() => validateEnhanceRequest({ generation: 1, sourceUrl: 'x', pages: Array.from({ length: 20 }, (_, i) => i + 1) })).toThrow()
    expect(() => validateEnhanceRequest(null)).toThrow()
  })
})

describe('engine priority and batching', () => {
  let root: string
  let modelsDir: string
  let log: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'manga-shelf-enhance-engine-'))
    modelsDir = join(root, 'models')
    mkdirSync(modelsDir, { recursive: true })
    writeFileSync(join(modelsDir, 'realesr-animevideov3-x2.param'), '')
    writeFileSync(join(modelsDir, 'realesr-animevideov3-x2.bin'), '')
    log = join(root, 'runs.jsonl')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const runs = (): Run[] => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [])
  const page = (dir: string, name: string) => {
    mkdirSync(dir, { recursive: true })
    const path = join(dir, name)
    writeFileSync(path, encodePng(8, 8, (x, y) => [x * 30, y * 30, 90]))
    return path
  }
  const engine = (events: UpscaleProgress[] = [], delay = 0) => new UpscalerEngine({
    executable: process.execPath,
    executableArgs: [FAKE],
    modelsDir,
    tempDir: join(root, 'tmp'),
    env: { MANGA_SHELF_FAKE_UPSCALER_LOG: log, MANGA_SHELF_FAKE_UPSCALER_DELAY_MS: String(delay) },
    onProgress: (progress) => events.push(progress)
  })

  it('upscales several reader pages in one tool run', async () => {
    const inputs = [1, 2, 3].map((n) => page(join(root, 'in'), `p${n}.png`))
    const outputDir = join(root, 'out')
    const result = await engine().start({ id: 'enhance-1', inputs, outputDir, format: 'jpg', interactive: true })
    expect(result.files.map((file) => file.ok)).toEqual([true, true, true])
    expect(readdirSync(outputDir).sort()).toEqual(['p1.jpg', 'p2.jpg', 'p3.jpg'])
    expect(runs()).toHaveLength(1)
    expect(runs()[0]).toMatchObject({ folder: true, pages: 3, ok: true })
  })

  it('falls back to one page at a time when the batch run fails for some pages', async () => {
    const inputs = [page(join(root, 'in'), 'p1.png'), page(join(root, 'in'), 'bad-2.png')]
    const result = await engine().start({ id: 'enhance-2', inputs, outputDir: join(root, 'out'), format: 'jpg', interactive: true })
    expect(result.files.map((file) => file.ok)).toEqual([true, false])
    // One folder run, then a single-page run for the page it did not write (which fails twice).
    expect(runs().filter((run) => run.folder)).toHaveLength(1)
    expect(runs().filter((run) => !run.folder)).toHaveLength(2)
  })

  it('runs reader work before queued chapter work and while chapter work is paused, one process at a time', async () => {
    const shared = engine([], 60)
    shared.setPaused(true)
    const chapterInputs = [1, 2, 3].map((n) => page(join(root, 'chapter'), `c${n}.png`))
    const chapter = shared.start({ id: 'chapter-job', inputs: chapterInputs, outputDir: join(root, 'chapter-out') })
    await new Promise((r) => setTimeout(r, 300))
    expect(runs()).toHaveLength(0) // paused before its first page

    const reader = await shared.start({ id: 'enhance-3', inputs: [page(join(root, 'in'), 'p1.png')], outputDir: join(root, 'out'), interactive: true })
    expect(reader.files[0].ok).toBe(true)
    expect(runs()).toHaveLength(1)

    shared.setPaused(false)
    const result = await chapter
    expect(result.files.every((file) => file.ok)).toBe(true)
    const all = runs().sort((a, b) => a.start - b.start)
    expect(all).toHaveLength(4)
    for (let i = 1; i < all.length; i++) expect(all[i].start).toBeGreaterThanOrEqual(all[i - 1].end)
  })

  it('cancels reader work run between chapter pages', async () => {
    const shared = engine([], 400)
    shared.setPaused(true)
    const chapter = shared.start({ id: 'chapter-job', inputs: [page(join(root, 'chapter'), 'c1.png')], outputDir: join(root, 'chapter-out') })
    const reader = shared.start({ id: 'enhance-4', inputs: [page(join(root, 'in'), 'p1.png')], outputDir: join(root, 'out'), interactive: true })
    await new Promise((r) => setTimeout(r, 250))
    expect(shared.cancel('enhance-4')).toBe(true)
    expect((await reader).cancelled).toBe(true)
    shared.setPaused(false)
    expect((await chapter).files[0].ok).toBe(true)
  })
})

describe('enhance manager', () => {
  let root: string
  let library: string
  let modelsDir: string
  let failFile: string
  let events: EnhanceEvent[]

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'manga-shelf-enhance-manager-'))
    library = join(root, 'library')
    modelsDir = join(root, 'models')
    failFile = join(root, 'fail')
    mkdirSync(modelsDir, { recursive: true })
    writeFileSync(join(modelsDir, 'realesr-animevideov3-x2.param'), '')
    writeFileSync(join(modelsDir, 'realesr-animevideov3-x2.bin'), '')
    for (const chapter of ['Chapter 1', 'Chapter 2']) {
      mkdirSync(join(library, chapter), { recursive: true })
      for (let n = 1; n <= 4; n++) writeFileSync(join(library, chapter, `${n}.png`), encodePng(10, 14, () => [n * 40, 80, 120]))
    }
    writeFileSync(join(library, 'Chapter 1', '5.gif'), 'GIF89a')
    events = []
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const make = (delay = 0, extra: Partial<ConstructorParameters<typeof EnhanceManager>[0]> = {}) => {
    const engine = new UpscalerEngine({
      executable: process.execPath,
      executableArgs: [FAKE],
      modelsDir,
      tempDir: join(root, 'tmp'),
      env: { MANGA_SHELF_FAKE_UPSCALER_FAIL: failFile, MANGA_SHELF_FAKE_UPSCALER_DELAY_MS: String(delay) }
    })
    const cache = new EnhanceCache({ directory: join(root, 'enhance-cache') })
    const manager = new EnhanceManager({
      cache,
      engine,
      isAllowedFile: (path) => isPathInside(library, path),
      onEvent: (event) => events.push(event),
      ...extra
    })
    return { manager, cache }
  }
  const source = (chapter: string) => `manga://img/${encodeURIComponent(join(library, chapter))}`
  const ready = () => events.flatMap((event) => (event.type === 'page' && event.result.status === 'ready' ? [event.result] : []))

  it('queues missing pages, then answers from the cache; the library is never written', async () => {
    const { manager, cache } = make()
    const before = readdirSync(join(library, 'Chapter 1')).sort()
    const reply = await manager.request({ generation: 1, sourceUrl: source('Chapter 1'), pages: [2, 3, 4], visibleCount: 1 })
    expect(reply.results).toEqual([])
    expect(reply.queued).toEqual([2, 3, 4])
    await manager.whenIdle()
    expect(ready().map((result) => result.page).sort()).toEqual([2, 3, 4])
    expect(ready()[0].page).toBe(2) // the visible page is done first
    expect(ready().every((result) => /^manga:\/\/enhanced\/[a-f0-9]{40}\.jpg$/.test(result.url!))).toBe(true)
    expect(cache.stats().count).toBe(3)

    const again = await manager.request({ generation: 1, sourceUrl: source('Chapter 1'), pages: [3, 2], visibleCount: 1 })
    expect(again.queued).toEqual([])
    expect(again.results.map((result) => [result.page, result.status])).toEqual([[3, 'ready'], [2, 'ready']])
    expect(readdirSync(join(library, 'Chapter 1')).sort()).toEqual(before)
    expect(existsSync(join(root, 'enhance-cache', '.work')) ? readdirSync(join(root, 'enhance-cache', '.work')) : []).toEqual([])
  })

  it('skips images the upscaler cannot read', async () => {
    const { manager } = make()
    const reply = await manager.request({ generation: 1, sourceUrl: source('Chapter 1'), pages: [5], visibleCount: 1 })
    expect(reply.results).toMatchObject([{ page: 5, status: 'skipped' }])
  })

  it('drops stale work when the reader moves to another chapter', async () => {
    const { manager } = make(1500)
    await manager.request({ generation: 1, sourceUrl: source('Chapter 1'), pages: [1, 2], visibleCount: 2 })
    await new Promise((r) => setTimeout(r, 300))
    await manager.request({ generation: 2, sourceUrl: source('Chapter 2'), pages: [1], visibleCount: 1 })
    await manager.whenIdle()
    expect(ready().map((result) => result.sourceUrl)).toEqual([source('Chapter 2')])
  })

  it('ignores requests from an older generation', async () => {
    const { manager } = make()
    await manager.request({ generation: 5, sourceUrl: source('Chapter 1'), pages: [1], visibleCount: 1 })
    const stale = await manager.request({ generation: 4, sourceUrl: source('Chapter 2'), pages: [1], visibleCount: 1 })
    expect(stale.queued).toEqual([])
    await manager.whenIdle()
    expect(ready().map((result) => result.sourceUrl)).toEqual([source('Chapter 1')])
  })

  it('reports failed pages (the reader then shows them normally)', async () => {
    const { manager, cache } = make()
    writeFileSync(failFile, '1')
    await manager.request({ generation: 1, sourceUrl: source('Chapter 1'), pages: [1, 2], visibleCount: 2 })
    await manager.whenIdle()
    const failed = events.flatMap((event) => (event.type === 'page' ? [event.result] : []))
    expect(failed.map((result) => [result.page, result.status])).toEqual([[1, 'failed'], [2, 'failed']])
    expect(failed[0].error).toMatch(/upscaler/i)
    expect(cache.stats().count).toBe(0)
  })

  it('cancel() stops the run and nothing is reported', async () => {
    const { manager } = make(1500)
    await manager.request({ generation: 1, sourceUrl: source('Chapter 1'), pages: [1], visibleCount: 1 })
    await new Promise((r) => setTimeout(r, 300))
    manager.cancel()
    await manager.whenIdle()
    expect(events).toEqual([])
  })

  it('clearing the cache removes every page and tells the reader', async () => {
    const { manager, cache } = make()
    await manager.request({ generation: 1, sourceUrl: source('Chapter 1'), pages: [1], visibleCount: 1 })
    await manager.whenIdle()
    expect(cache.stats().count).toBe(1)
    expect(await manager.clearCache()).toMatchObject({ bytes: 0, count: 0 })
    expect(events.at(-1)).toEqual({ type: 'cleared' })
    expect(readdirSync(join(root, 'enhance-cache')).filter((name) => name.endsWith('.jpg'))).toEqual([])
  })

  it('renders PDF pages through the app window', async () => {
    writeFileSync(join(library, 'ch01.pdf'), '%PDF-1.4 test')
    const requested: number[] = []
    const { manager } = make(0, {
      requestPdfPage: async (request) => {
        requested.push(request.page)
        return { pageCount: 9, png: new Uint8Array(encodePng(12, 16, () => [10, 20, 30])) }
      }
    })
    const url = `manga://file/${encodeURIComponent(join(library, 'ch01.pdf'))}`
    await manager.request({ generation: 1, sourceUrl: url, pages: [7], visibleCount: 1 })
    await manager.whenIdle()
    expect(requested).toEqual([7])
    expect(ready()).toMatchObject([{ page: 7, sourceUrl: url }])
  })
})

/**
 * Unit tests for enhancing web-source chapters: the service resolves a chapter
 * URL to its page images, and the enhance manager fetches those pages, upscales
 * them and answers from its cache. No network; a fake GPU tool stands in.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EnhanceCache } from '../src/main/enhance-cache'
import { EnhanceManager } from '../src/main/enhance'
import { SourceService } from '../src/main/sources/service'
import type { SourceConnector } from '../src/main/sources/base'
import { encodePng, isPathInside, UpscalerEngine } from '../src/main/upscaler'
import type { EnhanceEvent } from '../src/shared/types'
import type { SourceChapterPages, SourceId, SourceInfo } from '../src/shared/sources'

const FAKE = fileURLToPath(new URL('./fixtures/fake-upscaler.mjs', import.meta.url))

/** A connector that answers chapterPages from a fixed table; everything else throws. */
function fakeConnector(info: SourceInfo, pages: Record<string, string[]>): SourceConnector {
  return {
    info,
    imageHostSuffixes: [new URL(info.baseUrl).hostname],
    async browse() { throw new Error('browse is not needed') },
    async search() { throw new Error('search is not needed') },
    async details() { throw new Error('details is not needed') },
    async chapterPages(chapterUrl: string): Promise<SourceChapterPages> {
      const images = pages[chapterUrl]
      if (!images) throw new Error('unknown chapter')
      return { chapterUrl, images }
    }
  }
}

describe('SourceService.findChapterPages', () => {
  const info = (id: SourceId, baseUrl: string): SourceInfo => ({ id, name: id, baseUrl, language: 'ar', hasSearch: true })
  const shared = 'https://site-a.test/manga/x/1/'

  const service = () => new SourceService({
    connectors: [
      // The non-matching connector is listed first: priority must still win.
      fakeConnector(info('inkwell', 'https://site-b.test'), {
        [shared]: ['https://img-b.test/9.jpg'],
        // A chapter URL on a host that matches no connector: only the fall-through finds it.
        'https://unknown.test/series/7/': ['https://img-b.test/1.png']
      }),
      fakeConnector(info('hazelwood', 'https://site-a.test'), { [shared]: ['https://img-a.test/1.jpg'] })
    ]
  })

  it('prefers the connector whose site hosts the chapter URL', async () => {
    expect(await service().findChapterPages(shared)).toEqual(['https://img-a.test/1.jpg'])
  })

  it('falls through to the other sites when the host is unknown', async () => {
    expect(await service().findChapterPages('https://unknown.test/series/7/'))
      .toEqual(['https://img-b.test/1.png'])
  })

  it('returns null when no site answers and when the URL is not usable', async () => {
    expect(await service().findChapterPages('https://unknown.test/nothing/here/')).toBeNull()
    expect(await service().findChapterPages('not a url')).toBeNull()
  })
})

describe('enhancing web chapter pages', () => {
  let root: string
  let modelsDir: string
  let events: EnhanceEvent[]
  let fetched: string[]

  const CHAPTER_URL = 'https://site-a.test/manga/x/1/'
  const IMAGES = ['https://img-a.test/1.jpg', 'https://img-a.test/2.jpg', 'https://img-a.test/3.gif']
  const png = () => new Uint8Array(encodePng(12, 16, () => [200, 100, 50]))

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'manga-shelf-source-enhance-'))
    modelsDir = join(root, 'models')
    mkdirSync(modelsDir, { recursive: true })
    writeFileSync(join(modelsDir, 'realesr-animevideov3-x2.param'), '')
    writeFileSync(join(modelsDir, 'realesr-animevideov3-x2.bin'), '')
    events = []
    fetched = []
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const make = (extra: Partial<ConstructorParameters<typeof EnhanceManager>[0]> = {}) => {
    const engine = new UpscalerEngine({
      executable: process.execPath,
      executableArgs: [FAKE],
      modelsDir,
      tempDir: join(root, 'tmp')
    })
    const cache = new EnhanceCache({ directory: join(root, 'enhance-cache') })
    const manager = new EnhanceManager({
      cache,
      engine,
      isAllowedFile: () => true,
      webChapterPages: async (url) => (url === CHAPTER_URL ? IMAGES : null),
      webImageBytes: async (url) => {
        fetched.push(url)
        if (url.endsWith('.gif')) return null
        return { bytes: png(), contentType: 'image/png' }
      },
      onEvent: (event) => events.push(event),
      ...extra
    })
    return manager
  }

  const ready = () => events.flatMap((event) => (event.type === 'page' && event.result.status === 'ready' ? [event.result] : []))

  it('fetches, upscales and caches the pages of a web chapter by its URL', async () => {
    const manager = make()
    const reply = await manager.request({ generation: 1, sourceUrl: CHAPTER_URL, pages: [1, 2], visibleCount: 1 })
    expect(reply.results).toEqual([])
    expect(reply.queued).toEqual([1, 2])
    await manager.whenIdle()
    expect(ready().map((result) => result.page).sort()).toEqual([1, 2])
    expect(ready()[0].page).toBe(1) // the visible page is done first
    expect(ready().every((result) => /^manga:\/\/enhanced\/[a-f0-9]{40}\.jpg$/.test(result.url!))).toBe(true)
    expect(fetched.sort()).toEqual(['https://img-a.test/1.jpg', 'https://img-a.test/2.jpg'])
  })

  it('answers from the cache on a second request and fetches nothing', async () => {
    const manager = make()
    await manager.request({ generation: 1, sourceUrl: CHAPTER_URL, pages: [2], visibleCount: 1 })
    await manager.whenIdle()
    expect(fetched).toEqual(['https://img-a.test/2.jpg'])
    fetched = []
    const again = await manager.request({ generation: 2, sourceUrl: CHAPTER_URL, pages: [2], visibleCount: 1 })
    expect(again.queued).toEqual([])
    expect(again.results).toMatchObject([{ page: 2, status: 'ready' }])
    expect(fetched).toEqual([])
  })

  it('rejects a chapter URL that no site answers for', async () => {
    const manager = make()
    await expect(manager.request({ generation: 1, sourceUrl: 'https://unknown.test/x/1/', pages: [1], visibleCount: 1 }))
      .rejects.toThrow(/not in your library/i)
  })

  it('fails a page beyond the end of the chapter', async () => {
    const manager = make()
    const reply = await manager.request({ generation: 1, sourceUrl: CHAPTER_URL, pages: [4], visibleCount: 1 })
    expect(reply.results).toMatchObject([{ page: 4, status: 'failed' }])
    expect(reply.results[0].error).toMatch(/does not exist/i)
  })

  it('skips pages the upscaler cannot read (gif) and fails pages that cannot be fetched', async () => {
    const manager = make()
    const reply = await manager.request({ generation: 1, sourceUrl: CHAPTER_URL, pages: [3], visibleCount: 1 })
    expect(reply.results).toMatchObject([{ page: 3, status: 'skipped' }])

    // A page whose bytes cannot be fetched fails the page, not the whole run.
    const other = make({ webImageBytes: async () => null })
    await other.request({ generation: 1, sourceUrl: CHAPTER_URL, pages: [1], visibleCount: 1 })
    await other.whenIdle()
    const failed = events.flatMap((event) => (event.type === 'page' && event.result.status === 'failed' ? [event.result] : []))
    expect(failed).toMatchObject([{ page: 1, sourceUrl: CHAPTER_URL }])
    expect(failed[0].error).toMatch(/could not be downloaded/i)
  })

  it('local library chapters still work alongside the web plumbing', async () => {
    const library = join(root, 'library')
    mkdirSync(join(library, 'Chapter 1'), { recursive: true })
    writeFileSync(join(library, 'Chapter 1', '01.png'), Buffer.from(png()))
    const manager = make({ isAllowedFile: (path) => isPathInside(library, path) })
    const url = `manga://img/${encodeURIComponent(join(library, 'Chapter 1'))}`
    const reply = await manager.request({ generation: 1, sourceUrl: url, pages: [1], visibleCount: 1 })
    expect(reply.queued).toEqual([1])
    await manager.whenIdle()
    expect(ready()).toMatchObject([{ page: 1, sourceUrl: url }])
    expect(fetched).toEqual([])
  })
})
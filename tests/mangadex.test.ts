import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildMangaDexVolumeSplit,
  chooseCoverPerVolume,
  chooseMangaDexVolumeSplit,
  mapMangaDexAggregate,
  mapMangaDexCovers,
  mapMangaDexSearch,
  mergeMangaDexAggregates,
  parseMangaDexChapter,
  parseMangaDexVolume,
  pickMangaDexManga,
  scoreMangaDexManga,
  type MangaDexManga
} from '../src/shared/mangadex'
import { CoverStore } from '../src/main/covers'
import { LookupError } from '../src/main/lookup'
import { MangaDexClient, MangaDexService, type MangaDexFetcher } from '../src/main/mangadex'

const PNG = readFileSync(resolve(import.meta.dirname, 'fixtures/lookup/images/re-01.png'))
const temps: string[] = []
const tempDir = () => { const dir = mkdtempSync(join(tmpdir(), 'manga-mangadex-')); temps.push(dir); return dir }
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const MANGA = {
  id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  type: 'manga',
  attributes: {
    title: { en: 'Tokyo Ghoul:re', ja: '東京喰種:re' },
    altTitles: [{ en: 'Tokyo Ghoul Re' }, { ja: '東京喰種:re' }],
    links: { al: '30013' },
    year: 2014,
    originalLanguage: 'ja'
  }
}

const DECOY = {
  id: '11111111-2222-3333-4444-555555555555',
  type: 'manga',
  attributes: {
    title: { en: 'Tokyo Ghoul' },
    altTitles: [],
    links: {},
    year: 2011
  }
}

describe('MangaDex response mapping', () => {
  it('maps manga titles, alternative titles and the AniList link', () => {
    const mangas = mapMangaDexSearch({ result: 'ok', data: [MANGA, DECOY, { id: 'bad' }] })
    expect(mangas).toHaveLength(2)
    expect(mangas[0]).toMatchObject({
      id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      title: 'Tokyo Ghoul:re',
      anilistId: 30013,
      year: 2014
    })
    expect(mangas[0].altTitles).toEqual(expect.arrayContaining(['Tokyo Ghoul Re', '東京喰種:re']))
    expect(mangas[1]).toMatchObject({ title: 'Tokyo Ghoul', anilistId: null, year: 2011 })
    // The language it was written in tells manga from manhwa; anything but a language is left out.
    expect([mangas[0].language, mangas[1].language]).toEqual(['ja', undefined])
    const [strange] = mapMangaDexSearch({ data: [{ ...MANGA, attributes: { ...MANGA.attributes, originalLanguage: '<b>ko' } }] })
    expect('language' in strange).toBe(false)
    expect(mapMangaDexSearch(null)).toEqual([])
  })

  it('parses volume labels and one cover per volume (ja > en > other)', () => {
    expect(parseMangaDexVolume('1')).toBe(1)
    expect(parseMangaDexVolume('01')).toBe(1)
    expect(parseMangaDexVolume('1.5')).toBe(1.5)
    expect(parseMangaDexVolume(' 007 ')).toBe(7)
    expect(parseMangaDexVolume(null)).toBeNull()
    expect(parseMangaDexVolume('')).toBeNull()
    expect(parseMangaDexVolume('extra')).toBeNull()
    expect(parseMangaDexVolume('0')).toBeNull()

    const covers = mapMangaDexCovers({
      result: 'ok',
      data: [
        { attributes: { volume: '1', locale: 'en', fileName: 'v1-en.png' } },
        { attributes: { volume: '01', locale: 'ja', fileName: 'v1-ja.png' } },
        { attributes: { volume: '1', locale: 'fr', fileName: 'v1-fr.png' } },
        { attributes: { volume: '2', locale: 'fr', fileName: 'v2-fr.png' } },
        { attributes: { volume: '2', locale: 'en', fileName: 'v2-en.png' } },
        { attributes: { volume: '3', locale: 'es', fileName: 'v3-es.png' } },
        { attributes: { volume: null, locale: 'en', fileName: 'none.png' } },
        { attributes: { volume: '4', locale: 'en', fileName: '../evil.png' } }
      ]
    })
    const chosen = chooseCoverPerVolume(covers)
    expect(chosen.get(1)?.fileName).toBe('v1-ja.png')
    expect(chosen.get(2)?.fileName).toBe('v2-en.png')
    expect(chosen.get(3)?.fileName).toBe('v3-es.png')
    // "1.5" is its own extra, never merged into volume 1.
    expect(chosen.has(4)).toBe(false)
    expect([...chosen.keys()]).toEqual([1, 2, 3])
    expect(mapMangaDexCovers({ data: [{ attributes: { volume: '1.5', locale: 'ja', fileName: 'half.png' } }] })[0])
      .toMatchObject({ volume: 1.5, fileName: 'half.png' })
  })
})

describe('MangaDex aggregate volume split', () => {
  const aggregate = (volumes: Record<string, string[]>) => ({
    result: 'ok',
    volumes: Object.fromEntries(Object.entries(volumes).map(([volume, chapters]) => [
      volume,
      {
        volume,
        count: chapters.length,
        chapters: Object.fromEntries(chapters.map((chapter) => [
          `${volume}-${chapter}`,
          { chapter, id: `${volume}-${chapter}`, count: 1, others: [] }
        ]))
      }
    ]))
  })

  const range = (from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))

  it('parses volumes, ignores the none volume and keeps fractional chapters', () => {
    const volumes = mapMangaDexAggregate(aggregate({
      '1': ['1', '2', '3'],
      '2': ['3.5', '4'],
      none: ['12.5', 'Extra']
    }))
    expect(volumes).toEqual([
      { volume: 1, chapters: [1, 2, 3] },
      { volume: 2, chapters: [3.5, 4] }
    ])
    expect(parseMangaDexChapter('12.5')).toBe(12.5)
    expect(parseMangaDexChapter(' 007 ')).toBe(7)
    expect(parseMangaDexChapter('Extra')).toBeNull()
    expect(parseMangaDexChapter(null)).toBeNull()
    expect(mapMangaDexAggregate(null)).toEqual([])
  })

  it('counts whole chapters per volume and lets 12.5 ride with chapter 12', () => {
    const volumes = mapMangaDexAggregate(aggregate({
      '1': range(1, 12),
      '2': ['12.5', ...range(13, 22)]
    }))
    expect(buildMangaDexVolumeSplit(volumes, [...range(1, 22).map(Number), 12.5])).toEqual([12, 10])
  })

  it('rejects gaps, non-monotonic volumes and splits covering only a small part', () => {
    const gap = mapMangaDexAggregate(aggregate({ '1': range(1, 5), '3': range(11, 15) }))
    expect(buildMangaDexVolumeSplit(gap, [...range(1, 5), ...range(11, 15)].map(Number))).toBeNull()

    const backwards = mapMangaDexAggregate(aggregate({ '1': range(5, 9), '2': range(1, 4) }))
    expect(buildMangaDexVolumeSplit(backwards, range(1, 9).map(Number))).toBeNull()

    const duplicate = mapMangaDexAggregate(aggregate({ '1': range(1, 5), '2': ['5', '6'] }))
    expect(buildMangaDexVolumeSplit(duplicate, range(1, 6).map(Number))).toBeNull()

    const partial = mapMangaDexAggregate(aggregate({ '1': range(1, 4) }))
    expect(buildMangaDexVolumeSplit(partial, range(1, 20).map(Number))).toBeNull()
  })

  it('accepts a partial last volume and leaves later chapters uncollected', () => {
    const volumes = mapMangaDexAggregate(aggregate({ '1': range(1, 10), '2': range(11, 15) }))
    expect(buildMangaDexVolumeSplit(volumes, range(1, 20).map(Number))).toEqual([10, 5])
  })

  it('picks the most complete language answer and merges agreeing ones', () => {
    const english = mapMangaDexAggregate(aggregate({ '1': range(1, 5), '2': range(6, 10) }))
    const all = mapMangaDexAggregate(aggregate({ '1': range(1, 5), '2': range(6, 10), '3': range(11, 15) }))
    const chapters = range(1, 15).map(Number)
    const chosen = chooseMangaDexVolumeSplit([english, all], chapters)
    expect(chosen).toMatchObject({ volumeMap: [5, 5, 5], volumes: [1, 2, 3], chapters: 15 })

    const merged = mergeMangaDexAggregates([english, all])
    expect(merged.map((volume) => volume.volume)).toEqual([1, 2, 3])
    expect(merged[0].chapters).toEqual([1, 2, 3, 4, 5])

    // Disagreeing answers make the union non-monotonic: the first consistent answer wins.
    const other = mapMangaDexAggregate(aggregate({
      '1': range(6, 10),
      '2': range(11, 15)
    }))
    const disagreed = chooseMangaDexVolumeSplit([english, other], chapters)
    expect(disagreed?.volumeMap).toEqual([5, 5])
    expect(mergeMangaDexAggregates([english, other])[1].chapters).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
  })
})

describe('MangaDex matching', () => {
  const [manga, decoy] = mapMangaDexSearch({ data: [MANGA, DECOY] })

  it('prefers the AniList id link over a better title', () => {
    const other = { ...decoy, title: 'Tokyo Ghoul:re' } as MangaDexManga
    const picked = pickMangaDexManga([other, manga], { title: 'Tokyo Ghoul:re', anilistId: 30013 })
    expect(picked).toMatchObject({ viaAniListLink: true, confidence: 100 })
    expect(picked?.manga.id).toBe(manga.id)
  })

  it('falls back to an exact title or alternative title', () => {
    expect(pickMangaDexManga([decoy, manga], { title: 'Tokyo Ghoul Re' })?.manga.id).toBe(manga.id)
    expect(pickMangaDexManga([decoy], { title: 'Tokyo Ghoul' })?.manga.id).toBe(decoy.id)
    expect(pickMangaDexManga([manga], { title: 'Tokyo Ghoul Re' })?.confidence).toBe(100)
    expect(scoreMangaDexManga(manga, { title: 'Tokyo Ghoul' })).toBe(75)
    expect(pickMangaDexManga([manga], { title: 'Tokyo Ghoul' })).toBeNull()
    expect(pickMangaDexManga([manga], { title: 'Completely Different' })).toBeNull()
    expect(pickMangaDexManga([], { title: 'Tokyo Ghoul:re' })).toBeNull()
  })
})

describe('MangaDex rate limiting', () => {
  it('keeps about three requests per second between request starts', async () => {
    let nowMs = 0
    const sleeps: number[] = []
    const calls: number[] = []
    const fetcher: MangaDexFetcher = async (url) => {
      calls.push(nowMs)
      if (url.includes('/manga?')) return json({ result: 'ok', data: [] })
      return json({ result: 'ok', data: [] })
    }
    const client = new MangaDexClient({
      fetch: fetcher, minIntervalMs: 350, now: () => nowMs,
      sleep: async (ms) => { sleeps.push(ms); nowMs += ms }
    })
    await client.searchManga('a')
    await client.searchManga('b')
    await client.searchManga('c')
    expect(sleeps).toEqual([350, 350])
    expect(calls[2] - calls[1]).toBeGreaterThanOrEqual(350)
  })

  it('backs off on 429 and gives up with a friendly code after the retries', async () => {
    let nowMs = 0
    const sleeps: number[] = []
    const seen: string[] = []
    let attempts = 0
    const transient: MangaDexFetcher = async () => {
      attempts++
      if (attempts === 1) return new Response('', { status: 429, headers: { 'retry-after': '1' } })
      return json({ result: 'ok', data: [MANGA] })
    }
    const client = new MangaDexClient({
      fetch: transient, minIntervalMs: 0, backoffMs: 1500, now: () => nowMs,
      sleep: async (ms) => { sleeps.push(ms); nowMs += ms }
    })
    expect(await client.searchManga('x')).toHaveLength(1)
    expect(sleeps).toEqual([1000])

    const always: MangaDexFetcher = async () => {
      seen.push('hit')
      return new Response('', { status: 429 })
    }
    const limited = new MangaDexClient({
      fetch: always, minIntervalMs: 0, backoffMs: 100, maxRetries: 1, now: () => nowMs,
      sleep: async (ms) => { sleeps.push(ms); nowMs += ms }
    })
    await expect(limited.searchManga('x')).rejects.toMatchObject({ code: 'rate-limited' })
    expect(seen).toHaveLength(2)
    expect(sleeps).toEqual([1000, 100])
  })
})

describe('MangaDex volume split lookup', () => {
  const aggregateBody = (sizes: number[], from = 1) => {
    const volumes: Record<string, unknown> = {}
    let chapter = from
    sizes.forEach((size, index) => {
      const chapters: Record<string, unknown> = {}
      for (let n = 0; n < size; n++) {
        chapters[`ch-${chapter}`] = { chapter: String(chapter), id: `ch-${chapter}` }
        chapter++
      }
      volumes[String(index + 1)] = { volume: String(index + 1), chapters }
    })
    return { result: 'ok', volumes }
  }

  function splitFetcher(log: string[], options: { fail?: boolean } = {}): MangaDexFetcher {
    return async (url, init) => {
      log.push(url)
      if (options.fail) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
      const target = new URL(url)
      if (target.pathname === '/manga') return json({ result: 'ok', data: [DECOY, MANGA] })
      if (target.pathname === `/manga/${MANGA.id}/aggregate`) {
        const english = target.searchParams.getAll('translatedLanguage[]').includes('en')
        return json(aggregateBody(english ? [5, 5] : [5, 5, 5]))
      }
      return new Response('', { status: 404 })
    }
  }

  const service = (dir: string, fetch: MangaDexFetcher) => new MangaDexService({
    directory: dir,
    client: new MangaDexClient({ fetch, minIntervalMs: 0, now: () => 0, sleep: async () => {} })
  })

  it('reads English and all languages, prefers the more complete one and caches it', async () => {
    const dir = tempDir()
    const log: string[] = []
    const found = await service(dir, splitFetcher(log)).findVolumeSplit({
      title: 'TokyoGhoulRe',
      anilistId: 30013,
      chapterNumbers: [...Array(15)].map((_, i) => i + 1)
    })
    expect(found).toMatchObject({
      ok: true,
      value: {
        volumeMap: [5, 5, 5],
        volumes: [1, 2, 3],
        chapters: 15,
        mangaId: MANGA.id,
        mangaTitle: 'Tokyo Ghoul:re'
      }
    })
    const aggregates = log.filter((url) => url.includes('/aggregate'))
    expect(aggregates).toHaveLength(2)
    expect(aggregates[0]).toContain('translatedLanguage%5B%5D=en')
    expect(aggregates[1]).not.toContain('translatedLanguage')

    const requests = log.length
    await service(dir, splitFetcher(log)).findVolumeSplit({
      title: 'TokyoGhoulRe',
      anilistId: 30013,
      chapterNumbers: [...Array(15)].map((_, i) => i + 1)
    })
    expect(log.length).toBe(requests)
    const cache = JSON.parse(readFileSync(join(dir, 'mangadex-cache.json'), 'utf8'))
    expect(Object.keys(cache.aggregates)).toHaveLength(2)
  })

  it('returns null for a partial answer and stays quiet offline', async () => {
    const dir = tempDir()
    const partial: MangaDexFetcher = async (url) => {
      const target = new URL(url)
      if (target.pathname === '/manga') return json({ result: 'ok', data: [MANGA] })
      return json(aggregateBody([2]))
    }
    expect(await service(dir, partial).findVolumeSplit({
      title: 'TokyoGhoulRe',
      chapterNumbers: [...Array(15)].map((_, i) => i + 1)
    })).toEqual({ ok: true, value: null })

    const offline = await service(tempDir(), splitFetcher([], { fail: true })).findVolumeSplit({
      title: 'Other Series',
      chapterNumbers: [1, 2, 3]
    })
    expect(offline).toMatchObject({ ok: false, error: 'offline' })
  })
})

describe('MangaDex cover fill', () => {
  const coversBody = {
    result: 'ok',
    total: 6,
    data: [
      { attributes: { volume: '1', locale: 'en', fileName: 'v1-en.png' } },
      { attributes: { volume: '1', locale: 'ja', fileName: 'v1-ja.png' } },
      { attributes: { volume: '2', locale: 'ja', fileName: 'v2-ja.png' } },
      { attributes: { volume: '3', locale: 'ja', fileName: 'v3-ja.png' } },
      { attributes: { volume: '4', locale: 'ja', fileName: 'v4-ja.png' } }
    ]
  }

  function fetcher(log: string[], options: { fail?: boolean; noThumb?: string[] } = {}): MangaDexFetcher {
    return async (url, init) => {
      log.push(`${init.headers['User-Agent']} ${url}`)
      if (options.fail) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
      const target = new URL(url)
      if (target.pathname === '/manga') return json({ result: 'ok', data: [DECOY, MANGA] })
      if (target.pathname === '/cover') return json(coversBody)
      if (target.pathname.startsWith('/covers/')) {
        const file = decodeURIComponent(target.pathname.split('/').pop() ?? '')
        if (file.endsWith('.512.jpg')) {
          const base = file.slice(0, -'.512.jpg'.length)
          if (options.noThumb?.includes(base)) return new Response('', { status: 404 })
        }
        return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } })
      }
      return new Response('', { status: 404 })
    }
  }

  it('stores only the missing volumes, using ja covers and the full image when 512 is missing', async () => {
    const dir = tempDir()
    const log: string[] = []
    const store = new CoverStore(join(dir, 'covers'))
    const service = new MangaDexService({
      directory: dir,
      covers: store,
      now: () => 1000,
      client: new MangaDexClient({
        fetch: fetcher(log, { noThumb: ['v3-ja.png'] }),
        minIntervalMs: 0,
        now: () => 0,
        sleep: async () => {}
      })
    })
    const result = await service.fillMissingCovers({
      seriesId: 'series-1',
      title: 'TokyoGhoulRe',
      anilistId: 30013,
      volumes: [2, 3, 9]
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.mangaId).toBe(MANGA.id)
    expect(result.value.language).toBe('ja')
    expect(Object.keys(result.value.covers)).toEqual(['2', '3'])
    expect(result.value.failed).toBe(1)
    expect(result.value.covers['2']).toMatch(/^series-1_v2_[0-9a-f]{10}\.png$/)
    expect(readdirSync(store.directory).sort()).toEqual(Object.values(result.value.covers).sort())
    // Every request names the app, never a person; no query carried an email or key.
    expect(log.every((line) => line.startsWith('MangaShelf/1.1 '))).toBe(true)
    expect(log.some((line) => line.includes('/covers/') && line.includes('v3-ja.png') && !line.includes('.512.jpg'))).toBe(true)
    // Search used the humanized title.
    expect(log.some((line) => line.includes('/manga?') && line.includes('Tokyo+Ghoul+Re'))).toBe(true)
    expect(existsSync(join(dir, 'mangadex-cache.json'))).toBe(true)
    const cache = JSON.parse(readFileSync(join(dir, 'mangadex-cache.json'), 'utf8'))
    expect(cache.version).toBe(1)
    expect(Object.keys(cache.covers)).toContain(MANGA.id)
  })

  it('swaps only its own 512-pixel copies for the full pictures', async () => {
    /** The start of a JPEG file that says it is this wide. */
    const jpeg = (width: number, mark: number) => {
      const bytes = new Uint8Array(64).fill(mark)
      bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 3, 0x20, width >> 8, width & 255, 3])
      return bytes
    }
    const dir = tempDir()
    const log: string[] = []
    const store = new CoverStore(join(dir, 'covers'))
    const spineSides: boolean[] = []
    const service = new MangaDexService({
      directory: dir,
      covers: store,
      now: () => 1000,
      prepareCover: (_bytes, spineRight) => { spineSides.push(spineRight); return { bytes: jpeg(1400, 9), width: 1400 } },
      client: new MangaDexClient({ fetch: fetcher(log), minIntervalMs: 0, now: () => 0, sleep: async () => {} })
    })
    const files = {
      '1': await store.importBytes('series-6', 1, jpeg(512, 1)),
      '2': await store.importBytes('series-6', 2, jpeg(630, 2)), // the reader's own picture
      '3': await store.importBytes('series-6', 3, PNG),
      '9': await store.importBytes('series-6', 9, jpeg(512, 3)) // not on MangaDex
    }
    const result = await service.sharpenCovers({ seriesId: 'series-6', title: 'TokyoGhoulRe', volumes: [1, 2, 3, 9], files })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.keys(result.value.covers)).toEqual(['1'])
    expect(result.value.small).toBe(2)
    expect(await store.jpegWidth(result.value.covers['1'])).toBe(1400)
    expect(spineSides).toEqual([true])
    expect(log.filter((line) => line.includes('/covers/'))).toHaveLength(1)
    expect(log.some((line) => line.endsWith('v1-ja.png'))).toBe(true)
    expect(await store.jpegWidth('../state.json')).toBeNull()

    const again = await service.sharpenCovers({ seriesId: 'series-6', title: 'TokyoGhoulRe', volumes: [1], files: result.value.covers })
    expect(again).toEqual({ ok: true, value: { covers: {}, small: 0 } })
  })

  it('answers offline quietly and reuses the cached search', async () => {
    const dir = tempDir()
    const log: string[] = []
    const store = new CoverStore(join(dir, 'covers'))
    const fetching = fetcher(log)
    const service = new MangaDexService({
      directory: dir,
      covers: store,
      now: () => 1000,
      client: new MangaDexClient({ fetch: fetching, minIntervalMs: 0, now: () => 0, sleep: async () => {} })
    })
    await service.fillMissingCovers({ seriesId: 'series-2', title: 'TokyoGhoulRe', volumes: [2] })
    const searches = log.filter((line) => line.includes('/manga?')).length
    await service.fillMissingCovers({ seriesId: 'series-3', title: 'TokyoGhoulRe', volumes: [2] })
    expect(log.filter((line) => line.includes('/manga?')).length).toBe(searches)

    const offlineService = new MangaDexService({
      directory: tempDir(),
      covers: store,
      client: new MangaDexClient({
        fetch: fetcher([], { fail: true }), minIntervalMs: 0, now: () => 0, sleep: async () => {}
      })
    })
    expect(await offlineService.fillMissingCovers({ seriesId: 'series-4', title: 'X', volumes: [1] }))
      .toMatchObject({ ok: false, error: 'offline' })
  })

  it('returns not-found for an unmatched title and timeout errors stay coded', async () => {
    const dir = tempDir()
    const store = new CoverStore(join(dir, 'covers'))
    const noMatch: MangaDexFetcher = async (url) => {
      if (url.includes('/manga?')) return json({ result: 'ok', data: [DECOY] })
      return json({ result: 'ok', data: [] })
    }
    const service = new MangaDexService({
      directory: dir,
      covers: store,
      client: new MangaDexClient({ fetch: noMatch, minIntervalMs: 0, now: () => 0, sleep: async () => {} })
    })
    expect(await service.fillMissingCovers({ seriesId: 'series-5', title: 'Something Else', volumes: [1] }))
      .toMatchObject({ ok: false, error: 'not-found' })

    const slow: MangaDexFetcher = async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
    })
    const timeouts = new MangaDexService({
      directory: dir,
      covers: store,
      client: new MangaDexClient({ fetch: slow, timeoutMs: 20, minIntervalMs: 0, now: () => 0, sleep: async () => {} })
    })
    expect(await timeouts.fillMissingCovers({ seriesId: 'series-6', title: 'Tokyo Ghoul:re', volumes: [1] }))
      .toMatchObject({ ok: false, error: 'timeout' })
    expect(new LookupError('offline').code).toBe('offline')
  })
})

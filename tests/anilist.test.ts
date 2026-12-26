import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isGoodAlike,
  MYANIMELIST_PROVIDER,
  allChaptersRead,
  anilistCacheFresh,
  anilistProgressStatus,
  anilistSearchTerm,
  anilistSyncTarget,
  isOngoing,
  highestFinishedWholeChapter,
  normalizeAniListMetadata,
  parseAniListEntry,
  parseAniListMediaBody,
  parseAniListSearchBody,
  parseAniListViewer,
  pickAniListMedia,
  scoreAniListCandidate,
  stripHtml,
  toAniListMetadata,
  type AniListMedia
} from '../src/shared/anilist'
import { AniListClient, AniListService, type AniListFetcher } from '../src/main/anilist'
import { decideAniListInfo } from '../src/shared/auto-lookup'
import { CoverStore } from '../src/main/covers'

const IMAGE = readFileSync(resolve(import.meta.dirname, 'fixtures/lookup/images/re-01.png'))
const temps: string[] = []
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'manga-anilist-'))
  temps.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const mediaNode = (overrides: Record<string, unknown> = {}) => ({
  id: 30013,
  title: { romaji: 'Tokyo Ghoul:re', english: 'Tokyo Ghoul:re', native: '東京喰種:re' },
  synonyms: ['Tokyo Kushu:re'],
  description: '<p>A story &amp; its <i>ghouls</i>.<br>Second line.</p>',
  format: 'MANGA',
  status: 'FINISHED',
  startDate: { year: 2014 },
  chapters: 180,
  volumes: 16,
  averageScore: 80,
  siteUrl: 'https://anilist.co/manga/30013',
  coverImage: { extraLarge: 'https://s4.anilist.co/file/manga-30013.jpg' },
  genres: ['Action', 'Horror', 'Action'],
  tags: [
    { name: 'Gore', rank: 90, isMediaSpoiler: false },
    { name: 'Spoiler tag', rank: 99, isMediaSpoiler: true },
    { name: 'Tragedy', rank: 70, isMediaSpoiler: false }
  ],
  staff: { edges: [{ role: 'Story & Art', node: { name: { full: 'Sui Ishida' } } }] },
  ...overrides
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

interface FakeOptions {
  media?: unknown[]
  byId?: Record<number, unknown>
  viewer?: { id: number; name: string }
  entryProgress?: number | null
  fail?: 'offline' | 'rate-limit' | 'unauthorized'
  onMutation?: (variables: Record<string, unknown>) => void
  count?: { requests: number; mutations: number }
}

/** A fake AniList GraphQL endpoint (and cover CDN) for the client/service tests. */
function fakeFetch(options: FakeOptions = {}): AniListFetcher {
  const count = options.count ?? { requests: 0, mutations: 0 }
  return async (url, init) => {
    count.requests += 1
    if (options.fail === 'offline') throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
    if (url.includes('s4.anilist.co')) return new Response(IMAGE, { status: 200, headers: { 'content-type': 'image/png' } })
    if (options.fail === 'rate-limit') return json({ errors: [{ message: 'Too many requests' }] }, 429)
    if (options.fail === 'unauthorized') return json({ errors: [{ message: 'Invalid token' }] }, 401)
    const body = JSON.parse(String(init.body ?? '{}')) as { query: string; variables: Record<string, unknown> }
    const query = body.query
    if (query.includes('SaveMediaListEntry')) {
      count.mutations += 1
      options.onMutation?.(body.variables)
      return json({ data: { SaveMediaListEntry: { id: 1, mediaId: body.variables.mediaId, progress: body.variables.progress, status: body.variables.status } } })
    }
    if (query.includes('Viewer')) {
      return json({ data: { Viewer: options.viewer ?? { id: 7, name: 'Test Otaku' } } })
    }
    if (query.includes('mediaListEntry')) {
      const progress = options.entryProgress ?? 0
      return json({ data: { Media: { id: body.variables.id, mediaListEntry: progress === null ? null : { progress, status: 'CURRENT' } } } })
    }
    if (query.includes('Page(')) {
      return json({ data: { Page: { media: options.media ?? [mediaNode()] } } })
    }
    if (query.includes('Media(')) {
      const id = Number(body.variables.id)
      const found = options.byId?.[id] ?? mediaNode()
      return json({ data: { Media: found } })
    }
    return json({ errors: [{ message: 'unknown query' }] }, 400)
  }
}

const client = (fetch: AniListFetcher, extra: Partial<ConstructorParameters<typeof AniListClient>[0]> = {}) =>
  new AniListClient({ fetch, minIntervalMs: 0, maxRetries: 1, backoffMs: 10, timeoutMs: 2000, ...extra })

describe('AniList response parsing', () => {
  it('strips HTML and decodes entities while keeping paragraphs', () => {
    expect(stripHtml('<p>A story &amp; its <i>ghouls</i>.<br>Second &mdash; line.</p>')).toBe('A story & its ghouls.\nSecond — line.')
    expect(stripHtml('One<br/><br/>Two &#039;quoted&#039; &unknown;')).toBe("One\n\nTwo 'quoted' &unknown;")
    expect(stripHtml('')).toBe('')
  })

  it('maps a search response, ignoring non-manga formats', () => {
    const parsed = parseAniListSearchBody({ data: { Page: { media: [mediaNode(), mediaNode({ id: 1, format: 'NOVEL' }), { id: 0 }] } } })
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({
      id: 30013,
      title: 'Tokyo Ghoul:re',
      romaji: 'Tokyo Ghoul:re',
      english: 'Tokyo Ghoul:re',
      native: '東京喰種:re',
      synonyms: ['Tokyo Kushu:re'],
      description: 'A story & its ghouls.\nSecond line.',
      genres: ['Action', 'Horror'],
      tags: ['Gore', 'Tragedy'],
      startYear: 2014,
      status: 'FINISHED',
      chapters: 180,
      volumes: 16,
      averageScore: 80,
      siteUrl: 'https://anilist.co/manga/30013',
      coverUrl: 'https://s4.anilist.co/file/manga-30013.jpg',
      staff: [{ name: 'Sui Ishida', role: 'Story & Art' }]
    })
  })

  it('takes where a work comes from, its key art and what its readers also liked, bounded and checked', () => {
    const recommended = (id: number, more: Record<string, unknown> = {}) => ({
      mediaRecommendation: { id, type: 'MANGA', format: 'MANGA', countryOfOrigin: 'JP', title: { romaji: `Work ${id}`, english: null }, coverImage: { large: `https://s4.anilist.co/${id}.jpg` }, ...more }
    })
    const [parsed] = parseAniListSearchBody({ data: { Page: { media: [mediaNode({
      countryOfOrigin: 'KR', bannerImage: 'https://s4.anilist.co/banner.jpg', coverImage: { extraLarge: 'https://s4.anilist.co/c.jpg', color: '#E4A15D' },
      tags: [{ name: 'Long Strip', rank: 66 }],
      recommendations: { nodes: [recommended(1), recommended(1), recommended(2, { type: 'ANIME' }), recommended(3, { format: 'NOVEL' }), { mediaRecommendation: null }, null,
        ...Array.from({ length: 20 }, (_, index) => recommended(10 + index, { countryOfOrigin: 'Korea', coverImage: { large: 'javascript:alert(1)' } }))] }
    })] } } })
    expect(parsed.more).toMatchObject({ country: 'KR', bannerUrl: 'https://s4.anilist.co/banner.jpg', color: '#e4a15d', strip: true })
    expect(parsed.more?.alike).toHaveLength(12)
    expect(parsed.more?.alike[0]).toEqual({ id: 1, title: 'Work 1', country: 'JP', coverUrl: 'https://s4.anilist.co/1.jpg' })
    expect(parsed.more?.alike[1]).toEqual({ id: 10, title: 'Work 10', country: null, coverUrl: null })
    // It is kept on a series and read back the same; an answer that was not asked for it has none.
    const metadata = toAniListMetadata(parsed, 100, 5)
    expect(normalizeAniListMetadata(structuredClone(metadata))).toEqual(metadata)
    expect(normalizeAniListMetadata({ ...metadata, more: { country: 7, alike: 'no', color: 'red', bannerUrl: 'file:///c' } })?.more).toEqual({ country: null, bannerUrl: null, color: null, strip: false, alike: [] })
    expect(parseAniListSearchBody({ data: { Page: { media: [mediaNode()] } } })[0].more).toBeUndefined()
  })

  it('rejects junk and keeps a safe AniList URL fallback', () => {
    expect(parseAniListSearchBody(null)).toEqual([])
    expect(parseAniListMediaBody({ data: { Media: null } })).toBeNull()
    const fallback = parseAniListMediaBody({ data: { Media: mediaNode({ siteUrl: 'javascript:alert(1)', coverImage: {} }) } })
    expect(fallback?.siteUrl).toBe('https://anilist.co/manga/30013')
    expect(fallback?.coverUrl).toBeNull()
  })

  it('parses the viewer and the current list entry', () => {
    expect(parseAniListViewer({ data: { Viewer: { id: 7, name: 'Test Otaku' } } })).toEqual({ id: 7, name: 'Test Otaku' })
    expect(parseAniListViewer({ data: { Viewer: null } })).toBeNull()
    expect(parseAniListEntry({ data: { Media: { mediaListEntry: { progress: 41, status: 'CURRENT' } } } })).toEqual({ progress: 41, status: 'CURRENT' })
    expect(parseAniListEntry({ data: { Media: { mediaListEntry: null } } })).toBeNull()
  })

  it('rebuilds stored metadata without trusting malformed fields', () => {
    const metadata = toAniListMetadata(parseAniListMediaBody({ data: { Media: mediaNode() } })!, 100, 123)
    expect(normalizeAniListMetadata(structuredClone(metadata))).toEqual(metadata)
    expect(normalizeAniListMetadata({ id: 0, title: '' })).toBeNull()
    expect(normalizeAniListMetadata({ ...metadata, staff: 'no', genres: [1, 'Action'] })?.staff).toEqual([])
  })
})

describe('AniList title matching', () => {
  const entry = parseAniListSearchBody({ data: { Page: { media: [mediaNode()] } } })[0] as AniListMedia

  it('scores an exact romaji, English, native or synonym match as certain', () => {
    for (const title of ['Tokyo Ghoul:re', 'TokyoGhoulRe', '東京喰種:re', 'Tokyo Kushu:re']) {
      expect(scoreAniListCandidate(entry, { title })).toBeGreaterThanOrEqual(80)
    }
  })

  it('of what its readers also liked it leaves out what is explicit, and knows which works are good and known', () => {
    const node = (id: number, more: Record<string, unknown>) => ({ mediaRecommendation: { id, type: 'MANGA', format: 'MANGA', isAdult: false, averageScore: 84, popularity: 60_000, genres: ['Action'], title: { romaji: `Work ${id}` }, ...more } })
    const [{ more }] = parseAniListSearchBody({ data: { Page: { media: [mediaNode({ countryOfOrigin: 'JP', recommendations: { nodes: [
      node(1, {}), node(2, { isAdult: true }), node(3, { genres: ['Hentai'] }), node(4, { genres: ['Ecchi'], popularity: 20_000 }), node(5, { genres: ['Ecchi'], popularity: 90_000 }),
      node(6, { averageScore: 57 }), node(7, { popularity: 451 }), node(8, { averageScore: null, popularity: null })
    ] } })] } } })
    expect(more?.alike.map(({ id }) => id)).toEqual([1, 5, 6, 7, 8])
    expect(more?.alike[0]).toMatchObject({ score: 84, readers: 60_000 })
    expect(more?.alike.filter(isGoodAlike).map(({ id }) => id)).toEqual([1, 5])
  })

  it('never treats a look-alike as certain', () => {
    const score = scoreAniListCandidate(entry, { title: 'Tokyo Ghoul' })
    expect(score).toBeGreaterThan(0)
    expect(score).toBeLessThan(80)
    expect(scoreAniListCandidate(entry, { title: 'One Piece' })).toBe(0)
  })

  it('picks the exact entry among similar candidates', () => {
    const other = parseAniListSearchBody({ data: { Page: { media: [mediaNode({ id: 9, title: { romaji: 'Tokyo Ghoul' }, synonyms: [] })] } } })[0]!
    const best = pickAniListMedia([other, entry], { title: 'Tokyo Ghoul:re' })
    expect(best?.media.id).toBe(30013)
    expect(best?.confidence).toBeGreaterThanOrEqual(80)
    expect(pickAniListMedia([other], { title: 'Tokyo Ghoul:re' })?.confidence).toBeLessThan(80)
  })

  it('uses chapter and volume totals only as a tie-breaker', () => {
    expect(scoreAniListCandidate(entry, { title: 'Tokyo Ghoul:re', chapterNumbers: [...Array(180)].map((_, i) => i + 1), volumeCount: 16 })).toBe(100)
    expect(scoreAniListCandidate(entry, { title: 'Tokyo Ghoul', chapterNumbers: [...Array(180)].map((_, i) => i + 1) })).toBeLessThan(80)
  })

  it('lets the automatic pipeline apply only confident matches', () => {
    expect(decideAniListInfo([entry], { title: 'Tokyo Ghoul:re' })).toMatchObject({ confidence: expect.any(Number), confident: true })
    expect(decideAniListInfo([entry], { title: 'Tokyo Ghoul' })).toMatchObject({ confident: false })
    expect(decideAniListInfo([], { title: 'Tokyo Ghoul:re' })).toEqual({ media: null, confidence: 0, confident: false })
  })
})

describe('finished chapters to AniList progress', () => {
  const chapters = [1, 2, 30, 31, 31.5, 32]

  it('counts whole chapters only (31.5 is an extra, not progress)', () => {
    expect(highestFinishedWholeChapter(chapters, ['1', '2', '31'])).toBe(31)
    expect(highestFinishedWholeChapter(chapters, ['1', '2', '31.5'])).toBe(2)
    expect(highestFinishedWholeChapter(chapters, ['31.5'])).toBe(0)
    expect(anilistSyncTarget({ seriesId: 's', mediaId: 1, chapterNumbers: chapters, readKeys: ['31.5'], totalChapters: 180 })).toBeNull()
  })

  it('picks the highest finished chapter regardless of list order', () => {
    expect(highestFinishedWholeChapter([10, 2, 7, 31], ['2', '31', '7', '10'])).toBe(31)
    expect(highestFinishedWholeChapter([], ['1'])).toBe(0)
  })

  it('marks COMPLETED only at the AniList total or when the whole folder is read', () => {
    expect(anilistProgressStatus(179, 180)).toBe('CURRENT')
    expect(anilistProgressStatus(180, 180)).toBe('COMPLETED')
    expect(anilistProgressStatus(3, null, [1, 2, 3], ['1', '2', '3'])).toBe('COMPLETED')
    expect(anilistProgressStatus(3, null, [1, 2, 3, 4], ['1', '2', '3'])).toBe('CURRENT')
    expect(allChaptersRead([1, 2.5], ['1', '2.5'])).toBe(true)
    expect(anilistSyncTarget({ seriesId: 's', mediaId: 1, chapterNumbers: [1, 2], readKeys: ['1', '2'], totalChapters: 2 }))
      .toEqual({ progress: 2, status: 'COMPLETED' })
  })

  it('does not call a story read that still goes on: who is up to date is not done', () => {
    const upToDate = { seriesId: 's', mediaId: 1, chapterNumbers: [1, 2], readKeys: ['1', '2'], totalChapters: null }
    expect(anilistSyncTarget({ ...upToDate, ongoing: true })).toEqual({ progress: 2, status: 'CURRENT' })
    expect(anilistSyncTarget(upToDate)).toEqual({ progress: 2, status: 'COMPLETED' })
    expect(['RELEASING', 'HIATUS', 'NOT_YET_RELEASED', 'FINISHED', 'CANCELLED', null].filter(isOngoing)).toEqual(['RELEASING', 'HIATUS', 'NOT_YET_RELEASED'])
  })

  it('knows when the weekly cache is fresh', () => {
    expect(anilistCacheFresh(1000, 1000 + 6 * 24 * 3600 * 1000)).toBe(true)
    expect(anilistCacheFresh(1000, 1000 + 8 * 24 * 3600 * 1000)).toBe(false)
    expect(anilistCacheFresh(0, 1000)).toBe(false)
  })

  it('keeps a MyAnimeList placeholder behind the same provider shape', () => {
    expect(MYANIMELIST_PROVIDER).toMatchObject({ id: 'myanimelist', available: false })
  })
})

describe('AniList rate limits and backoff', () => {
  it('spaces request starts by the rate-limit interval', async () => {
    let time = 0
    const starts: number[] = []
    const fetch: AniListFetcher = async () => {
      starts.push(time)
      return json({ data: { ok: true } })
    }
    const spaced = new AniListClient({
      fetch, minIntervalMs: 500, now: () => time, sleep: async (ms) => { time += ms }
    })
    await Promise.all([spaced.query('a'), spaced.query('b'), spaced.query('c')])
    expect(starts).toEqual([0, 500, 1000])
  })

  it('lets nobody wait for a question that stands aside, and asks it when all is quiet', async () => {
    let time = 0
    const asked: [string, number][] = []
    let answer = (): void => undefined
    const fetch: AniListFetcher = async (_url, init) => {
      const { query } = JSON.parse(String(init.body)) as { query: string }
      asked.push([query, time])
      if (query === 'slow') await new Promise<void>((done) => { answer = done })
      return new Response(JSON.stringify({ data: {} }), { status: 200 })
    }
    const client = new AniListClient({ fetch, minIntervalMs: 500, now: () => time, sleep: async (ms) => { time += ms } })
    const aside = client.query('slow', {}, null, undefined, true)
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    // That one hangs. Somebody opens a work.
    await client.query('wanted')
    const quiet = client.query('later', {}, null, undefined, true)
    await Promise.all([client.query('wanted too'), quiet])
    expect(asked).toEqual([['slow', 0], ['wanted', 0], ['wanted too', 500], ['later', 1000]])
    answer()
    await aside
    // A clock that was set back does not keep it for hours.
    time = -7_200_000
    await client.query('after', {}, null, undefined, true)
    expect(asked.at(-1)).toEqual(['after', -7_200_000])
  })

  it('retries 429 with exponential backoff and then succeeds', async () => {
    let calls = 0
    const pauses: number[] = []
    let time = 0
    const fetch: AniListFetcher = async () => {
      calls += 1
      if (calls < 3) return json({ errors: [{ message: 'Too many requests' }] }, 429)
      return json({ data: { ok: true } })
    }
    const backoff = new AniListClient({
      fetch, minIntervalMs: 0, maxRetries: 3, backoffMs: 1000,
      now: () => time, sleep: async (ms) => { pauses.push(ms); time += ms }
    })
    expect(await backoff.query('a')).toEqual({ ok: true })
    expect(calls).toBe(3)
    expect(pauses).toEqual([1000, 2000])
  })

  it('honours Retry-After and gives up after the retry budget', async () => {
    const pauses: number[] = []
    let calls = 0
    const limited: AniListFetcher = async () => {
      calls += 1
      return new Response(JSON.stringify({ errors: [{ message: 'Too many requests' }] }), {
        status: 429, headers: { 'content-type': 'application/json', 'retry-after': '5' }
      })
    }
    const retrying = new AniListClient({
      fetch: limited, minIntervalMs: 0, maxRetries: 1, backoffMs: 10, sleep: async (ms) => { pauses.push(ms) }
    })
    await expect(retrying.query('a')).rejects.toMatchObject({ code: 'rate-limited' })
    expect(pauses).toEqual([5000])
    expect(calls).toBe(2)
  })

  it('turns an invalid token into an unauthorized error', async () => {
    await expect(new AniListClient({ fetch: fakeFetch({ fail: 'unauthorized' }), minIntervalMs: 0 }).query('a'))
      .rejects.toMatchObject({ code: 'unauthorized' })
  })

  it('classifies a dead connection as offline', async () => {
    await expect(client(fakeFetch({ fail: 'offline' })).query('a')).rejects.toMatchObject({ code: 'offline' })
  })
})

describe('AniList service: cache, covers and progress sync', () => {
  const query = { title: 'Tokyo Ghoul:re', seriesId: 'series-1', chapterNumbers: [1, 2], hasCustomCovers: false }

  it('returns confident metadata and stores only a non-custom cover', async () => {
    const directory = tempDir()
    const covers = new CoverStore(join(directory, 'covers'))
    const count = { requests: 0, mutations: 0 }
    const service = new AniListService({
      directory, covers, client: client(fakeFetch({ count })), debounceMs: 999_999, retryBaseMs: 10
    })
    const result = await service.lookup(query)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.match?.id).toBe(30013)
    expect(result.value.match?.cover).toMatchObject({ volume: 1 })
    expect(result.value.match?.cover?.name).toMatch(/^series-1_v1_/)
    expect(existsSync(join(directory, 'anilist-cache.json'))).toBe(true)
    expect(service.provider).toMatchObject({ id: 'anilist', available: true })

    // A second lookup inside the week uses the cache, not the network.
    const before = count.requests
    const again = await service.lookup({ ...query, hasCustomCovers: true })
    expect(again.ok && again.value.match?.id).toBe(30013)
    expect(count.requests).toBe(before)
  })

  it('of a work somebody only looks at nothing is kept here', async () => {
    const directory = tempDir()
    const service = new AniListService({ directory, client: client(fakeFetch()), debounceMs: 999_999 })
    const found = await service.lookup({ title: 'Tokyo Ghoul:re', chapterNumbers: [1, 2], keep: false })
    expect(found.ok && found.value.match).toMatchObject({ id: 30013, cover: null })
    expect(existsSync(join(directory, 'anilist-cache.json'))).toBe(false)
  })

  it('asks once, ten in a request, where works come from that were looked up before', async () => {
    const directory = tempDir()
    const count = { requests: 0, mutations: 0 }
    const known = fakeFetch({ count, media: [mediaNode({ id: 1, countryOfOrigin: 'KR' }), mediaNode({ id: 12, countryOfOrigin: 'CN' })] })
    const service = new AniListService({ directory, client: client(known), debounceMs: 999_999 })
    const found = await service.more(Array.from({ length: 12 }, (_, index) => index + 1))
    expect(count.requests).toBe(2)
    expect(found.ok && [found.value['1'].country, found.value['2'].country, found.value['12'].country]).toEqual(['KR', null, 'CN'])
    const offline = new AniListService({ directory, client: client(fakeFetch({ fail: 'offline' })), debounceMs: 999_999 })
    expect(await offline.more([1])).toMatchObject({ ok: false, error: 'offline' })
    expect(await offline.more([])).toEqual({ ok: true, value: {} })
  })

  it('keeps old data silently when the refresh is offline', async () => {
    const directory = tempDir()
    let time = 1_000_000
    const online = new AniListService({
      directory, client: client(fakeFetch()), now: () => time, debounceMs: 999_999
    })
    expect((await online.lookup({ title: 'Tokyo Ghoul:re' })).ok).toBe(true)
    time += 30 * 24 * 3600 * 1000
    const offline = new AniListService({
      directory, client: client(fakeFetch({ fail: 'offline' })), now: () => time, debounceMs: 999_999
    })
    const stale = await offline.lookup({ title: 'Tokyo Ghoul:re' })
    expect(stale.ok).toBe(true)
    if (stale.ok) expect(stale.value.match?.id).toBe(30013)
  })

  it('uses the manual choice even when the automatic match was uncertain', async () => {
    const directory = tempDir()
    const weak = [mediaNode({ id: 9, title: { romaji: 'Tokyo Ghoul' }, synonyms: [] })]
    const service = new AniListService({ directory, client: client(fakeFetch({ media: weak })), debounceMs: 999_999 })
    const result = await service.lookup({ title: 'Tokyo Ghoul:re' })
    expect(result.ok && result.value.match).toBeNull()
    expect(result.ok && result.value.candidates.length).toBe(1)
    const chosen = await service.choose({ title: 'Tokyo Ghoul:re' }, 9)
    expect(chosen.ok && chosen.value.match).toMatchObject({ id: 9, confidence: 100, manual: true })
  })

  it('queues a finished chapter and never lowers progress on AniList', async () => {
    const directory = tempDir()
    const mutations: Record<string, unknown>[] = []
    const service = new AniListService({
      directory,
      client: client(fakeFetch({ entryProgress: 0, onMutation: (variables) => mutations.push(variables) })),
      getToken: () => 'fake-token',
      getAccountId: () => 7,
      debounceMs: 999_999,
      retryBaseMs: 10
    })
    service.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1, 2, 3], readKeys: ['1', '2'], totalChapters: 180 })
    await service.flush()
    expect(mutations).toEqual([{ mediaId: 30013, progress: 2, status: 'CURRENT' }])

    mutations.length = 0
    service.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1, 2, 3], readKeys: ['1', '2', '3'], totalChapters: 180 })
    await service.flush()
    expect(mutations).toEqual([{ mediaId: 30013, progress: 3, status: 'CURRENT' }])
    expect(service.getSyncState()).toMatchObject({ pending: 0, lastError: null })

    mutations.length = 0
    service.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1, 2, 3], readKeys: ['1'], totalChapters: 180 })
    await service.flush()
    expect(mutations).toEqual([])
    service.quit()
  })

  it('does not send progress AniList already has', async () => {
    const directory = tempDir()
    const mutations: Record<string, unknown>[] = []
    const service = new AniListService({
      directory,
      client: client(fakeFetch({ entryProgress: 40, onMutation: (variables) => mutations.push(variables) })),
      getToken: () => 'fake-token', getAccountId: () => 7, debounceMs: 999_999
    })
    service.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1, 2, 3], readKeys: ['1', '2'], totalChapters: 180 })
    await service.flush()
    expect(mutations).toEqual([])
    expect(service.getSyncState().pending).toBe(0)
    service.quit()
  })

  it('keeps the queue across a restart and sends it when back online', async () => {
    const directory = tempDir()
    const offline = new AniListService({
      directory, client: client(fakeFetch({ fail: 'offline' })),
      getToken: () => 'fake-token', getAccountId: () => 7, debounceMs: 999_999, retryBaseMs: 10
    })
    offline.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1, 2, 3, 4, 5], readKeys: ['1', '2'], totalChapters: 180 })
    await offline.flush()
    expect(offline.getSyncState()).toMatchObject({ pending: 1, lastError: 'offline' })
    offline.quit()
    expect(existsSync(join(directory, 'anilist-sync.json'))).toBe(true)

    const mutations: Record<string, unknown>[] = []
    const online = new AniListService({
      directory, client: client(fakeFetch({ onMutation: (variables) => mutations.push(variables) })),
      getToken: () => 'fake-token', getAccountId: () => 7, debounceMs: 999_999, retryBaseMs: 10
    })
    // The retry time was stored in the future: make it due now.
    await new Promise((resolveWait) => setTimeout(resolveWait, 20))
    const state = online.getSyncState()
    expect(state.pending).toBe(1)
    ;(online as unknown as { sync: { queue: { nextAt: number }[] } }).sync.queue[0].nextAt = 0
    await online.flush()
    expect(mutations).toEqual([{ mediaId: 30013, progress: 2, status: 'CURRENT' }])
    expect(online.getSyncState().pending).toBe(0)
    online.quit()
  })

  it('does not run wild or wait for months when the clock was wrong', async () => {
    const DAY = 24 * 60 * 60_000
    for (const days of [1, 30, 400]) {
      const directory = tempDir()
      const entry = { seriesId: 'series-1', mediaId: 30013, progress: 3, status: 'CURRENT', accountId: 7, attempts: 1, nextAt: Date.now() + days * DAY }
      writeFileSync(join(directory, 'anilist-sync.json'), JSON.stringify({ version: 1, accountId: 7, queue: [entry], synced: {}, lastError: 'offline', lastSyncedAt: null }))
      const mutations: Record<string, unknown>[] = []
      const service = new AniListService({ directory, client: client(fakeFetch({ onMutation: (variables) => mutations.push(variables) })), getToken: () => 'fake-token', getAccountId: () => 7 })
      await service.flush()
      expect(mutations, `${days} days ahead`).toHaveLength(1)
      service.quit()
    }
  })

  it('does not try again every second while nobody is connected', async () => {
    const directory = tempDir()
    let token: string | null = null
    let asked = 0
    const service = new AniListService({ directory, client: client(fakeFetch()), getToken: () => { asked++; return token }, getAccountId: () => 7, debounceMs: 5 })
    service.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1, 2], readKeys: ['1'], totalChapters: 9 })
    await new Promise((done) => setTimeout(done, 2300))
    expect(asked).toBe(1)
    // Connecting again sends it at once.
    token = 'fake-token'
    service.setAccount(7)
    await new Promise((done) => setTimeout(done, 200))
    expect(service.getSyncState().pending).toBe(0)
    service.quit()
  })

  it('drops the queue on disconnect and stops without a token', async () => {
    const directory = tempDir()
    const service = new AniListService({
      directory, client: client(fakeFetch()), getToken: () => 'fake-token', getAccountId: () => 7, debounceMs: 999_999
    })
    service.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1], readKeys: ['1'], totalChapters: 1 })
    expect(service.getSyncState().pending).toBe(1)
    service.cancelProgress('series-1')
    expect(service.getSyncState().pending).toBe(0)
    service.queueProgress({ seriesId: 'series-1', mediaId: 30013, chapterNumbers: [1], readKeys: ['1'], totalChapters: 1 })
    service.setAccount(null)
    expect(service.getSyncState().pending).toBe(0)
    expect(service.getSyncState().lastError).toBeNull()
    service.quit()
  })
})

describe('search words for AniList', () => {
  it('takes a name in one piece apart, and leaves "JoJo\'s" alone', () => {
    expect(anilistSearchTerm('TokyoGhoulRe')).toBe('Tokyo Ghoul Re')
    expect(anilistSearchTerm("JoJo's Bizarre Adventure - Part 8 - Jojolion")).toBe("JoJo's Bizarre Adventure - Part 8 - Jojolion")
    expect(anilistSearchTerm('Chainsaw_Man')).toBe('Chainsaw Man')
  })
})

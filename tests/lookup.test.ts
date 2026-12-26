import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { comicVineStatus, mapIssueCovers, mapVolumeSearch } from '../src/shared/comicvine'
import { humanizeTitle, normalizeTitle } from '../src/shared/online'
import { CoverStore, imageExtension } from '../src/main/covers'
import { classifyError, OnlineLookup, type Fetcher } from '../src/main/lookup'
import { fixtureFetcher } from '../src/main/lookup-fixtures'

const FIXTURES = resolve(import.meta.dirname, 'fixtures/lookup')
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'))
const KEY = 'abcdef0123456789abcdef0123456789abcdef01'
const temps: string[] = []
const tempDir = () => { const dir = mkdtempSync(join(tmpdir(), 'manga-lookup-')); temps.push(dir); return dir }
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const lookup = (fetch: Fetcher, covers?: CoverStore) => new OnlineLookup({ fetch, apiDelayMs: 0, imageDelayMs: 0, timeoutMs: 2000 }, covers)

describe('ComicVine response mapping', () => {
  it('maps the top five volume candidates', () => {
    const candidates = mapVolumeSearch(fixture('comicvine-search.json'))
    expect(candidates).toHaveLength(5)
    expect(candidates[0]).toEqual({
      id: 103466, name: 'Tokyo Ghoul:re', startYear: 2017, publisher: 'Viz', issueCount: 16,
      thumbnailUrl: 'https://comicvine.gamespot.com/a/uploads/scale_avatar/fixture/cv-thumb-1.png'
    })
    expect(candidates[3].thumbnailUrl).toBeNull() // ComicVine's blank placeholder
    expect(candidates[4]).toMatchObject({ startYear: null, publisher: null })
  })

  it('maps issues to volumes: sorted, whole numbers, first cover wins', () => {
    const covers = mapIssueCovers(fixture('comicvine-issues-103466.json'))
    expect(covers.map((c) => c.volume)).toEqual([...Array(16)].map((_, i) => i + 1))
    expect(covers[0].imageUrl).toMatch(/scale_medium\/fixture\/re-01\.png$/)
  })

  it('reads status codes and ignores junk', () => {
    expect(comicVineStatus(fixture('comicvine-bad-key.json'))).toBe('bad-key')
    expect(comicVineStatus({ status_code: 107 })).toBe('rate-limited')
    expect(comicVineStatus({ status_code: 1 })).toBeNull()
    expect(mapVolumeSearch(null)).toEqual([])
    expect(mapIssueCovers({ results: [{ issue_number: '2', image: { medium_url: 'javascript:alert(1)' } }] })).toEqual([])
  })

  it('normalizes titles for searching and matching', () => {
    expect(humanizeTitle('TokyoGhoulRe')).toBe('Tokyo Ghoul Re')
    expect(humanizeTitle('one_piece.vol')).toBe('one piece vol')
    expect(normalizeTitle("The ''Tokyo Ghoul:re''")).toBe('tokyoghoulre')
  })
})

describe('online lookup with recorded responses', () => {
  it('searches ComicVine with thumbnails as data URLs', async () => {
    const result = await lookup(fixtureFetcher(FIXTURES)).searchComicVine(KEY, 'Tokyo Ghoul:re')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.map((c) => c.id)).toEqual([103466, 89123, 84021, 97310, 110501])
    expect(result.value[0].thumbnail).toMatch(/^data:image\/png;base64,/)
    expect(result.value[3].thumbnail).toBeNull()
  })

  it('sends a generic User-Agent and only the title and key', async () => {
    const seen: { url: string; headers: Record<string, string> }[] = []
    const inner = fixtureFetcher(FIXTURES)
    await lookup((url, init) => { seen.push({ url, headers: init.headers }); return inner(url, init) }).searchComicVine(KEY, 'TokyoGhoulRe')
    expect(seen[0].headers['User-Agent']).toBe('MangaShelf/1.0')
    const params = new URL(seen[0].url).searchParams
    expect(params.get('query')).toBe('Tokyo Ghoul Re')
    expect(params.get('resources')).toBe('volume')
  })

  it('tests keys', async () => {
    const online = lookup(fixtureFetcher(FIXTURES))
    expect(await online.testKey(KEY)).toEqual({ ok: true, value: true })
    expect(await online.testKey('0'.repeat(40))).toMatchObject({ ok: false, error: 'bad-key' })
  })

  it('downloads issue covers into the cover store with progress', async () => {
    const store = new CoverStore(tempDir())
    const online = lookup(fixtureFetcher(FIXTURES), store)
    const issues = await online.issueCovers(KEY, 103466)
    expect(issues.ok && issues.value.length).toBe(16)
    const progress: string[] = []
    const result = await online.downloadCovers(103466, 'new-abc123', [1, 2, 3, 20], (done, total) => progress.push(`${done}/${total}`))
    expect(progress).toEqual(['0/3', '1/3', '2/3', '3/3'])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.keys(result.value.covers)).toEqual(['1', '2', '3'])
    expect(result.value.covers['1']).toMatch(/^new-abc123_v1_[0-9a-f]{10}\.png$/)
    expect(readdirSync(store.directory).sort()).toEqual(Object.values(result.value.covers).sort())
  })

  it('lets go of downloaded covers when cancelled, but not of one that is in use', async () => {
    const store = new CoverStore(tempDir())
    const online = new OnlineLookup({ fetch: fixtureFetcher(FIXTURES, { delayMs: 30 }), apiDelayMs: 0, imageDelayMs: 0 }, store)
    await online.issueCovers(KEY, 103466)
    const controller = new AbortController()
    const result = await online.downloadCovers(103466, 'new-abc123', [1, 2, 3, 4, 5, 6], (done) => { if (done === 2) controller.abort() }, controller.signal)
    expect(result).toMatchObject({ ok: false, error: 'cancelled' })
    // The work can have had the very same picture before: then it is the same file.
    await store.clear(async (names) => new Set(names.filter((name) => name.startsWith('new-abc123_v1_'))))
    expect(readdirSync(store.directory).filter((name) => name.endsWith('.png'))).toEqual([expect.stringMatching(/^new-abc123_v1_/)])
    await store.clear(async () => new Set())
    expect(readdirSync(store.directory)).toEqual([])
  })

  it('finds the Wikipedia split through search and parse', async () => {
    const result = await lookup(fixtureFetcher(FIXTURES)).findVolumeSplit('Tokyo Ghoul:re')
    expect(result).toEqual({
      ok: true,
      value: { volumeMap: [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12], source: 'List of Tokyo Ghoul chapters', names: ['Tokyo Ghoul:re'] }
    })
    expect(await lookup(fixtureFetcher(FIXTURES)).findVolumeSplit('Some Unknown Manga')).toEqual({ ok: true, value: null })
  })

  it('turns failures into friendly error codes', async () => {
    const offline = lookup(fixtureFetcher(FIXTURES, { fail: 'offline' }))
    expect(await offline.findVolumeSplit('Tokyo Ghoul:re')).toMatchObject({ ok: false, error: 'offline', message: expect.stringContaining('offline') })
    expect(await offline.searchComicVine(KEY, 'x')).toMatchObject({ ok: false, error: 'offline' })
    expect(await lookup(fixtureFetcher(FIXTURES, { fail: 'ratelimit' })).searchComicVine(KEY, 'x')).toMatchObject({ ok: false, error: 'rate-limited' })
    const slow = new OnlineLookup({ fetch: fixtureFetcher(FIXTURES, { fail: 'timeout' }), timeoutMs: 50 })
    expect(await slow.findVolumeSplit('x')).toMatchObject({ ok: false, error: 'timeout' })
    const html: Fetcher = async () => new Response('<html>oops</html>', { status: 502 })
    expect(await lookup(html).searchComicVine(KEY, 'x')).toMatchObject({ ok: false, error: 'server' })
    expect(classifyError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe('offline')
    expect(classifyError(new Error('net::ERR_TIMED_OUT'))).toBe('timeout')
    // The certificate of the site ran out, or the clock of this PC stands wrong: what waits for the site goes on later.
    expect(classifyError(new Error('net::ERR_CERT_DATE_INVALID'))).toBe('down')
  })

  it('recognises image bytes', () => {
    expect(imageExtension(readFileSync(join(FIXTURES, 'images/re-01.png')))).toBe('.png')
    expect(imageExtension(new TextEncoder().encode('<html>not an image</html>'))).toBeNull()
  })
})

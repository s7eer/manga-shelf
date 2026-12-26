import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { LookupError } from '../src/main/lookup'
import { MostReadFile, readMostRead } from '../src/main/most-read'
import type { SourceConnector } from '../src/main/sources/base'
import { SourceService } from '../src/main/sources/service'
import type { SourceListing, SourceMangaDetails, SourceMangaSummary } from '../src/shared/sources'

const dir = mkdtempSync(join(tmpdir(), 'manga-most-read-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
afterEach(() => { vi.useRealTimers() })

const HOUR = 3_600_000
const BASE = 'https://some-site.com'
const work = (slug: string, more: Partial<SourceMangaSummary> = {}): SourceMangaSummary => ({ sourceId: 'custom:some-site.com', url: `${BASE}/manga/${slug}/`, title: `Work ${slug}`, thumbnail: `https://covers.test/${slug}.jpg`, latestChapter: null, ...more })
const listing = (items: SourceMangaSummary[]): SourceListing => ({ items, hasMore: false, page: 1 })

interface Fake { mostRead?: () => Promise<SourceListing>; browse?: () => Promise<SourceListing>; details?: () => Promise<SourceMangaDetails>; baseUrl?: string }
const connector = ({ baseUrl = BASE, browse = async () => listing([]), details, mostRead }: Fake): SourceConnector => ({
  info: { id: 'custom:some-site.com', name: 'Some', baseUrl, language: 'en', hasSearch: true }, imageHostSuffixes: [], browse, search: browse,
  details: details ?? (async () => { throw new LookupError('not-found') }), chapterPages: async (chapterUrl) => ({ chapterUrl, images: [] }), ...(mostRead ? { mostRead } : {})
})
const titles = async (service: SourceService): Promise<string[] | string> => { const answer = await service.mostRead('custom:some-site.com'); return answer.ok ? answer.value.items.map((item) => item.title) : answer.error }

describe('what is read most on a site', () => {
  it('is asked for once a day, however often the app starts', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-25T20:00:00Z') })
    const file = join(dir, 'day.json')
    let asked = 0
    const start = (baseUrl?: string): SourceService => new SourceService({ connectors: [connector({ baseUrl, mostRead: async () => { asked++; return listing([work('a', { kind: 'manhwa', genres: ['Action'], latestAt: 5 }), work('b')]) } })], mostRead: new MostReadFile(file) })
    const first = start()
    expect([await titles(first), await titles(first), asked]).toEqual([['Work a', 'Work b'], ['Work a', 'Work b'], 1])
    await vi.waitFor(() => expect(readFileSync(file, 'utf8')).toContain('Work b'))
    const second = start()
    const again = await second.mostRead('custom:some-site.com')
    expect(asked).toBe(1)
    expect(again.ok && again.value.items[0]).toEqual(work('a', { kind: 'manhwa', genres: ['Action'], latestAt: 5 }))
    // The covers of a list that was kept can be shown before the site was asked for anything.
    expect(second.webImageHosts()).toContain('covers.test')
    vi.setSystemTime(Date.now() + 23 * HOUR)
    await titles(start())
    expect(asked).toBe(1)
    // The site has another address now.
    await titles(start('https://new-home.com'))
    expect(asked).toBe(2)
    vi.setSystemTime(Date.now() + 25 * HOUR)
    await titles(start('https://new-home.com'))
    expect(asked).toBe(3)
  })
  it('is asked for once when two want it at the same time', async () => {
    let asked = 0
    const service = new SourceService({ connectors: [connector({ mostRead: async () => { asked++; await new Promise((done) => setTimeout(done, 5)); return listing([work('a')]) } })] })
    expect(await Promise.all([titles(service), titles(service)])).toEqual([['Work a'], ['Work a']])
    expect(asked).toBe(1)
  })
  it('ends after forty works', async () => {
    const service = new SourceService({ connectors: [connector({ mostRead: async () => listing(Array.from({ length: 155 }, (_, index) => work(`w${index}`))) })] })
    expect(await titles(service)).toHaveLength(40)
  })
  it('is empty where the site does not say it, and that is an answer for the day', async () => {
    expect(await titles(new SourceService({ connectors: [connector({})] }))).toEqual([])
    expect(await titles(new SourceService({ connectors: [] }))).toBe('no-site')
    let asked = 0
    const gone = new SourceService({ connectors: [connector({ mostRead: async () => { asked++; throw new LookupError('not-found') } })] })
    expect([await titles(gone), await titles(gone), asked]).toEqual([[], [], 1])
  })
  it('is asked for again when the site could not be reached', async () => {
    let online = false
    const service = new SourceService({ connectors: [connector({ mostRead: async () => { if (!online) throw new LookupError('offline'); return listing([work('a')]) } })] })
    expect(await titles(service)).toBe('offline')
    online = true
    expect(await titles(service)).toEqual(['Work a'])
  })
  it('a file that is broken, or from somebody else, is only not there', async () => {
    const file = join(dir, 'broken.json')
    for (const text of ['{half', '[]', '{"sites":{"custom:some-site.com":7}}', '{"sites":{"custom:some-site.com":{"at":1,"baseUrl":"https://some-site.com"}}}']) {
      writeFileSync(file, text)
      expect(await new MostReadFile(file).get('custom:some-site.com')).toBeNull()
    }
    const [entry] = readMostRead({ sites: { 'custom:some-site.com': { at: 1, baseUrl: BASE, items: [work('a', { genres: ['x', 7 as never], adult: 'yes' as never, kind: 'opera' as never }), { title: 'No address' }, null] }, nobody: { at: 1, baseUrl: BASE, items: [] } } }).values()
    expect(entry.items).toEqual([work('a', { genres: ['x'] })])
  })
})

describe('what a site said of a work', () => {
  const facts = (answer: { ok: true; value: SourceListing } | { ok: false }) => (answer.ok ? answer.value.items.map(({ title, kind, genres, names, latestChapter }) => [title, kind, genres, names, latestChapter]) : null)

  it('holds for its other lists, which say less', async () => {
    let items = [work('a', { kind: 'manhwa', genres: ['Action'], names: ['Other'] }), work('b')]
    const service = new SourceService({ connectors: [connector({ browse: async () => listing(items) })] })
    await service.browse('custom:some-site.com', 2)
    items = [work('a', { latestChapter: 'Chapter 5' }), work('b', { latestChapter: 'Chapter 7' }), work('a', { genres: ['Drama'] })]
    // What a list says itself counts first.
    expect(facts(await service.browse('custom:some-site.com', 1))).toEqual([['Work a', 'manhwa', ['Action'], ['Other'], 'Chapter 5'], ['Work b', undefined, undefined, undefined, 'Chapter 7'], ['Work a', 'manhwa', ['Drama'], ['Other'], null]])
  })
  it('is learned from its own page as well', async () => {
    const page = { ...work('a'), kind: 'manhua' as const, description: null, author: null, artist: null, genres: ['Magic'], status: 'ongoing' as const, chapters: [] }
    const service = new SourceService({ connectors: [connector({ browse: async () => listing([work('a')]), details: async () => page })] })
    await service.details('custom:some-site.com', page.url)
    expect(facts(await service.newest('custom:some-site.com'))).toEqual([['Work a', 'manhua', ['Magic'], undefined, null]])
  })
})

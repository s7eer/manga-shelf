/** What the app asks of its sites, and what it keeps of the answers. No network. */
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { SourceConnector } from '../src/main/sources/base'
import { SourceService } from '../src/main/sources/service'
import type { Library } from '../src/shared/types'

/* The site in here is made up. */

const HOME = 'https://hazelwood.example', ID = 'custom:hazelwood.example'
const asking = (fetch: (url: string) => Promise<Response>) => new AddedSiteConnector({ id: ID, name: 'Hazelwood', baseUrl: HOME, language: 'en', recipe: { render: [], works: 'manga/*', list: '/manga?page={n}', search: null } }, { fetch, minIntervalMs: 0, backoffMs: 0 })
const CATALOG = Array.from({ length: 6 }, (_, at) => `<a href="/manga/work-${at}/"><img src="/c/${at}.jpg" alt="Work ${at}"></a>`).join('')

describe('a site that is asked', () => {
  it('is asked again when it is busy', async () => {
    const answers = [new Response('slow down', { status: 429 }), new Response('', { status: 503 }), new Response(CATALOG)]
    expect((await asking(async () => answers.shift()!).browse(1)).items).toHaveLength(6)
  })
  it('is not asked twice for what it does not have', async () => {
    let asked = 0
    await expect(asking(async () => { asked++; return new Response('', { status: 404 }) }).browse(1)).rejects.toMatchObject({ code: 'not-found' })
    expect(asked).toBe(1)
  })
  it('that cannot be reached is called offline', async () => {
    await expect(asking(async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }) }).browse(1)).rejects.toMatchObject({ code: 'offline' })
  })
})

describe('the sites together', () => {
  it('says what went wrong on a site, not what it would mean for a title that is looked up', async () => {
    const service = new SourceService({ connectors: [asking(async () => new Response('', { status: 404 }))] })
    // Everything there answers "404".
    expect(await service.chapterPages(ID, 'https://hazelwood.example/manga/silver-road/9/')).toEqual({ ok: false, error: 'not-found', message: 'The site does not have this page any more.' })
    // A work of a site that was removed: the site is not to blame.
    const gone = { ok: false, error: 'no-site', message: 'This site is not among your sites. Add it, and its works open again.' }
    expect([await service.details('nobody', 'https://site.test/'), await service.chapterPages('nobody', 'https://site.test/1'), await service.novelChapter('nobody', 'https://site.test/1')]).toEqual([gone, gone, gone])
  })
  const minimalDetails = {
    sourceId: ID,
    url: 'https://hazelwood.example/manga/one-piece/',
    title: 'One Piece',
    thumbnail: 'https://hazelwood.example/covers/one-piece.jpg',
    latestChapter: null,
    description: null,
    author: null,
    artist: null,
    genres: [],
    status: 'unknown' as const,
    chapters: []
  }

  function fakeConnector(): { connector: SourceConnector; detailsCalls: () => number; imageCalls: string[] } {
    const counts = { details: 0 }
    const imageCalls: string[] = []
    const connector: SourceConnector = {
      info: { id: ID, name: 'fake — test', baseUrl: 'https://hazelwood.example', language: 'ar', hasSearch: true },
      imageHostSuffixes: ['hazelwood.example'],
      browse: async () => ({ items: [], hasMore: false, page: 1 }),
      search: async () => ({ items: [], hasMore: false, page: 1 }),
      details: async () => {
        counts.details += 1
        return minimalDetails
      },
      chapterPages: async () => ({ chapterUrl: 'x', images: [] }),
      fetchImage: async (url: string) => {
        imageCalls.push(url)
        // PNG magic bytes, no content-type from the server.
        return { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), contentType: '' }
      }
    }
    return { connector, detailsCalls: () => counts.details, imageCalls }
  }

  it('lists the sources it was given', () => {
    const service = new SourceService({ connectors: [fakeConnector().connector] })
    expect(service.list()).toEqual([
      { id: ID, name: 'fake — test', baseUrl: 'https://hazelwood.example', language: 'ar', hasSearch: true }
    ])
  })

  it('knows where the covers of the library lie, before any site was asked', () => {
    const service = new SourceService({ connectors: [fakeConnector().connector] })
    const work = (thumbnail: string | null) => ({ sourceId: ID, url: 'https://hazelwood.example/manga/x/', thumbnail })
    const series = { id: 'x', title: 'X', web: { ...work('https://cdn.shelf.test/x.jpg'), shelved: true, checkedAt: 1 } } as unknown as Library['series'][number]
    service.noteWorks({ followed: [{ ...work('https://cdn.follow.test/y.jpg'), title: 'Y', followedAt: 1 }], series: [series, { ...series, web: undefined }, { ...series, web: { ...series.web!, thumbnail: null } }] })
    // They can lie on another host than the site.
    expect(service.webImageHosts()).toEqual(expect.arrayContaining(['cdn.shelf.test', 'cdn.follow.test']))
  })

  it('an unknown source id fails with no-site', async () => {
    const service = new SourceService({ connectors: [fakeConnector().connector] })
    const result = await service.browse('nope', 1)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe('no-site')
  })

  it('caches manga details within the TTL', async () => {
    const fake = fakeConnector()
    const service = new SourceService({ connectors: [fake.connector], cacheTtlMs: 60_000 })
    const first = await service.details(ID, 'https://hazelwood.example/manga/one-piece/')
    const second = await service.details(ID, 'https://hazelwood.example/manga/one-piece/')
    expect(first.ok && second.ok).toBe(true)
    expect(fake.detailsCalls()).toBe(1)
  })

  it('fetches an image as a data URL, sniffing the mime type', async () => {
    const fake = fakeConnector()
    const service = new SourceService({ connectors: [fake.connector] })
    const result = await service.imageData('https://hazelwood.example/cover.png')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.startsWith('data:image/png;base64,')).toBe(true)
      expect(Buffer.from(result.value.split(',')[1], 'base64')).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))
    }
    expect(fake.imageCalls).toEqual(['https://hazelwood.example/cover.png'])
  })

  it('rejects a non-http image url', async () => {
    const service = new SourceService({ connectors: [fakeConnector().connector] })
    const result = await service.imageData('file:///C:/x.png')
    expect(result.ok).toBe(false)
  })
})
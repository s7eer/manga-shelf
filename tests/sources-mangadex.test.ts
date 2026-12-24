/**
 * Unit tests for the MangaDex browse connector, using a fake fetch that serves
 * API-shaped fixtures. Mirrors the sources-3asq tests: no network.
 */
import { describe, expect, it } from 'vitest'
import { MangaDexConnector } from '../src/main/sources/mangadex'
import type { SourceFetcher } from '../src/main/sources/base'

interface Route {
  match: RegExp
  body: unknown | string
  status?: number
}

interface SeenRequest {
  url: string
}

function fakeFetch(routes: Route[], seen: SeenRequest[] = []): SourceFetcher {
  return async (url) => {
    seen.push({ url })
    const route = routes.find((candidate) => candidate.match.test(url))
    if (!route) return new Response('{"result":"error"}', { status: 404 })
    const body = typeof route.body === 'string' ? route.body : JSON.stringify(route.body)
    return new Response(body, { status: route.status ?? 200, headers: { 'content-type': 'application/json' } })
  }
}

const connectorOptions = (fetcher: SourceFetcher) => ({ fetch: fetcher, minIntervalMs: 0, backoffMs: 0 })

const MANGA_ID = 'dc07afaa-643a-4bf4-a9d0-b21ecc101736'
const CHAPTER_ID = 'dd5b2eda-d7aa-4f43-ad4b-12ec02a39389'

function mangaEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: MANGA_ID,
    type: 'manga',
    attributes: {
      title: { en: 'One Piece', ja: 'ワンピース' },
      description: { en: 'Pirates and straw hats.' },
      status: 'ongoing',
      year: 1997,
      lastChapter: '1100',
      tags: [
        { attributes: { group: 'genre', name: { en: 'Action' } } },
        { attributes: { group: 'genre', name: { en: 'Adventure' } } },
        { attributes: { group: 'theme', name: { en: 'Sea' } } }
      ]
    },
    relationships: [
      { id: 'author-id', type: 'author', attributes: { name: 'Eiichiro Oda' } },
      { id: 'artist-id', type: 'artist', attributes: { name: 'Eiichiro Oda' } },
      { id: 'cover-id', type: 'cover_art', attributes: { fileName: 'cover.png' } }
    ],
    ...overrides
  }
}

function collection(data: unknown[], total: number) {
  return { result: 'ok', response: 'collection', data, total, limit: 20, offset: 0 }
}

describe('MangaDex browse', () => {
  it('leaves out fan-made erotica but keeps published mature works', async () => {
    const entry = (id: string, contentRating: string, tag: string) => mangaEntry({ id, attributes: { title: { en: id }, contentRating, tags: [{ attributes: { group: 'format', name: { en: tag } } }] } })
    const connector = new MangaDexConnector(connectorOptions(fakeFetch([{ match: /\/manga\?/, body: collection([entry('Berserk', 'erotica', 'Gore'), entry('Fan', 'erotica', 'Doujinshi'), entry('Funny fan', 'safe', 'Doujinshi')], 3) }], [])))
    expect((await connector.browse(1)).items.map((item) => item.title)).toEqual(['Berserk', 'Funny fan'])
  })

  it('lists works with titles, urls, covers and the latest chapter', async () => {
    const seen: SeenRequest[] = []
    const connector = new MangaDexConnector(
      connectorOptions(
        fakeFetch([{ match: /\/manga\?limit=20&offset=0/, body: collection([mangaEntry()], 45) }], seen)
      )
    )
    const listing = await connector.browse(1)
    expect(seen[0].url).toContain('order%5BlatestUploadedChapter%5D=desc')
    expect(seen[0].url).toContain('includes%5B%5D=cover_art')
    expect(listing.items).toHaveLength(1)
    expect(listing.items[0]).toMatchObject({
      sourceId: 'mangadex',
      url: `https://mangadex.org/title/${MANGA_ID}`,
      title: 'One Piece',
      thumbnail: `https://uploads.mangadex.org/covers/${MANGA_ID}/cover.png.512.jpg`,
      latestChapter: 'Chapter 1100'
    })
    expect(listing.hasMore).toBe(true)
  })

  it('page 2 asks for offset 20 and reports no next page at the end', async () => {
    const seen: SeenRequest[] = []
    const connector = new MangaDexConnector(
      connectorOptions(
        fakeFetch([{ match: /offset=20/, body: collection([mangaEntry()], 21) }], seen)
      )
    )
    const listing = await connector.browse(2)
    expect(seen[0].url).toContain('offset=20')
    expect(listing.page).toBe(2)
    expect(listing.hasMore).toBe(false)
  })
})

describe('MangaDex search', () => {
  it('encodes the query and parses results', async () => {
    const seen: SeenRequest[] = []
    const connector = new MangaDexConnector(
      connectorOptions(
        fakeFetch([{ match: /\/manga\?title=berserk/, body: collection([mangaEntry({ id: 'berserk-id', attributes: { title: { en: 'Berserk' } } })], 1) }], seen)
      )
    )
    const listing = await connector.search('berserk')
    expect(seen[0].url).toContain('title=berserk')
    expect(listing.items[0].url).toBe('https://mangadex.org/title/berserk-id')
    expect(listing.hasMore).toBe(false)
  })

  it('an empty query does not touch the network', async () => {
    const seen: SeenRequest[] = []
    const connector = new MangaDexConnector(connectorOptions(fakeFetch([], seen)))
    const listing = await connector.search('  ')
    expect(listing.items).toHaveLength(0)
    expect(seen).toHaveLength(0)
  })
})

describe('MangaDex details', () => {
  it('reads metadata and the chapter feed', async () => {
    const seen: SeenRequest[] = []
    const connector = new MangaDexConnector(
      connectorOptions(
        fakeFetch(
          [
            { match: /\/manga\/dc07afaa[^/]*\?includes/, body: { result: 'ok', response: 'entity', data: mangaEntry() } },
            {
              match: /\/feed\?limit=100/,
              body: {
                result: 'ok',
                response: 'collection',
                total: 2,
                data: [
                  {
                    id: CHAPTER_ID,
                    type: 'chapter',
                    attributes: { title: null, chapter: '1100', volume: '103', publishAt: '2026-12-15T18:25:00+00:00' }
                  },
                  {
                    id: 'older-id',
                    type: 'chapter',
                    attributes: { title: 'Special', chapter: '1099.5', volume: null, publishAt: '2026-11-01T00:00:00+00:00' }
                  }
                ]
              }
            }
          ],
          seen
        )
      )
    )
    const details = await connector.details(`https://mangadex.org/title/${MANGA_ID}/one-piece`)
    expect(details.title).toBe('One Piece')
    expect(details.description).toBe('Pirates and straw hats.')
    expect(details.genres).toEqual(['Action', 'Adventure'])
    expect(details.status).toBe('ongoing')
    expect(details.author).toBe('Eiichiro Oda')
    expect(details.artist).toBe('Eiichiro Oda')
    expect(details.thumbnail).toBe(`https://uploads.mangadex.org/covers/${MANGA_ID}/cover.png.512.jpg`)
    expect(details.chapters).toHaveLength(2)
    expect(details.chapters[0]).toMatchObject({
      url: `https://mangadex.org/chapter/${CHAPTER_ID}`,
      title: 'Volume 103 - Chapter 1100',
      number: 1100,
      dateText: '2026-12-15'
    })
    expect(details.chapters[1]).toMatchObject({ title: 'Chapter 1099.5 - Special', number: 1099.5, dateText: '2026-11-01' })
    expect(details.latestChapter).toBe('Volume 103 - Chapter 1100')
    expect(seen.some((request) => request.url.includes('/feed?limit=100'))).toBe(true)
  })

  it('skips external chapters and paginates the feed', async () => {
    const seen: SeenRequest[] = []
    // First feed page: 100 entries (one external) → the loop must ask for offset 100.
    const firstBatch = Array.from({ length: 100 }, (_, index) => ({
      id: `ch-${index}`,
      type: 'chapter',
      attributes:
        index === 0
          ? { title: null, chapter: '100', volume: null, externalUrl: 'https://other.site/ch/100' }
          : { title: null, chapter: String(100 - index), volume: null }
    }))
    const secondBatch = [
      { id: 'ch-last', type: 'chapter', attributes: { title: null, chapter: '0.5', volume: null } }
    ]
    const connector = new MangaDexConnector(
      connectorOptions(
        fakeFetch(
          [
            { match: /\/manga\/dc07afaa[^/]*\?includes/, body: { result: 'ok', response: 'entity', data: mangaEntry() } },
            { match: /feed\?limit=100&offset=0/, body: { result: 'ok', response: 'collection', total: 101, data: firstBatch } },
            { match: /feed\?limit=100&offset=100/, body: { result: 'ok', response: 'collection', total: 101, data: secondBatch } }
          ],
          seen
        )
      )
    )
    const details = await connector.details(`https://mangadex.org/title/${MANGA_ID}`)
    expect(seen.filter((request) => request.url.includes('/feed')).map((request) => request.url.split('offset=')[1].split('&')[0])).toEqual(['0', '100'])
    // 100 internal chapters from page 1 + 1 from page 2; the external one is skipped.
    expect(details.chapters).toHaveLength(100)
    expect(details.chapters.some((chapter) => chapter.url === 'https://mangadex.org/chapter/ch-0')).toBe(false)
  })

  it('a non-title URL fails with not-found', async () => {
    const connector = new MangaDexConnector(connectorOptions(fakeFetch([])))
    await expect(connector.details('https://mangadex.org/browse')).rejects.toMatchObject({ code: 'not-found' })
  })
})

describe('MangaDex, a site with every language', () => {
  const languages = new Map<string, string>()
  const upload = (index: number, chapter: string, language: string, title: string | null, team = 'team-a') => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    languages.set(`https://mangadex.org/chapter/${id}`, language)
    return { id, type: 'chapter', attributes: { chapter, volume: '1', translatedLanguage: language, externalUrl: null, publishAt: '2024-01-01T00:00:00+00:00', readableAt: `2024-01-01T0${index % 10}:00:00+00:00`, title }, relationships: [{ id: team, type: 'scanlation_group' }, { id: MANGA_ID, type: 'manga' }] }
  }
  type Upload = ReturnType<typeof upload>
  /** The site filters by language when it is asked to. */
  const site = (feed: Upload[], available?: string[]) => new MangaDexConnector({ minIntervalMs: 0, fetch: async (url) => {
    const at = new URL(url)
    const asked = at.searchParams.getAll('translatedLanguage[]')
    const data = asked.length ? feed.filter((item) => asked.includes(item.attributes.translatedLanguage)) : feed
    if (at.pathname.endsWith('/feed') || at.pathname === '/chapter') return Response.json({ result: 'ok', data, total: data.length })
    return Response.json({ result: 'ok', data: { id: MANGA_ID, attributes: { title: { en: 'Work' }, originalLanguage: 'ko', tags: [], ...(available ? { availableTranslatedLanguages: available } : {}) }, relationships: [] } })
  } })
  const work = `https://mangadex.org/title/${MANGA_ID}`

  it('reads a work in one language, with the names of its chapters', async () => {
    const details = await site([upload(8, '3', 'en', 'Night'), upload(7, '3', 'ar', null), upload(6, '2', 'ru', 'Ночь'), upload(5, '2', 'en', 'The Mark'), upload(3, '1', 'en', 'Dawn'), upload(2, '1', 'bg', 'x')]).details(work)
    expect(details.chapters.map((chapter) => chapter.title)).toEqual(['Chapter 3 - Night', 'Chapter 2 - The Mark', 'Chapter 1 - Dawn'])
    expect(new Set(details.chapters.map((chapter) => languages.get(chapter.url)))).toEqual(new Set(['en']))
    expect(details).toMatchObject({ language: 'en', kind: 'manhwa' })
  })
  it('takes Arabic when it has at least half of the chapters', async () => {
    const details = await site([upload(9, '4', 'en', null), upload(8, '3', 'en', null), upload(7, '2', 'ar', null), upload(6, '2', 'en', null), upload(5, '1', 'ar', null), upload(4, '1', 'en', null)]).details(work)
    expect(details.language).toBe('ar')
    expect(details.chapters).toHaveLength(2)
  })
  it('falls back to what there is', async () => {
    const details = await site([upload(2, '2', 'fr', null), upload(1, '1', 'fr', null), upload(3, '1', 'it', null)], ['fr', 'it']).details(work)
    expect(details.language).toBe('fr')
    expect(details.chapters).toHaveLength(2)
  })
  it('counts a chapter that two teams uploaded once, by the team with more chapters', async () => {
    const details = await site([upload(5, '2', 'en', 'B did it', 'b'), upload(4, '2', 'en', 'A did it', 'a'), upload(3, '1', 'en', null, 'a')]).details(work)
    expect(details.chapters.map((chapter) => chapter.title)).toEqual(['Chapter 2 - A did it', 'Volume 1 - Chapter 1'])
  })
  it('names the works that changed last, with the time', async () => {
    const { items } = await site([upload(5, '2', 'en', null), upload(4, '1', 'en', null)]).newest()
    expect(items).toMatchObject([{ url: work, latestAt: Date.parse('2024-01-01T05:00:00Z'), latestChapter: 'Volume 1 - Chapter 2' }])
  })
})

describe('MangaDex chapter pages', () => {
  it('builds image urls from the at-home server answer', async () => {
    const connector = new MangaDexConnector(
      connectorOptions(
        fakeFetch([
          {
            match: /at-home\/server\/dd5b2eda/,
            body: {
              baseUrl: 'https://cmd-server.mangadex.network',
              chapter: { hash: 'abc123', data: ['1-file.jpg', '2-file.png'], dataSuffix: '.sare' }
            }
          }
        ])
      )
    )
    const pages = await connector.chapterPages(`https://mangadex.org/chapter/${CHAPTER_ID}`)
    expect(pages.images).toEqual([
      'https://cmd-server.mangadex.network/data/abc123/1-file.jpg.sare',
      'https://cmd-server.mangadex.network/data/abc123/2-file.png.sare'
    ])
  })

  it('a non-chapter URL fails with not-found', async () => {
    const connector = new MangaDexConnector(connectorOptions(fakeFetch([])))
    await expect(connector.chapterPages('https://mangadex.org/manga/x')).rejects.toMatchObject({ code: 'not-found' })
  })
})

describe('MangaDex errors', () => {
  it('a result that is not "ok" fails with server', async () => {
    const connector = new MangaDexConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\?limit=20/, body: { result: 'error', errors: [] } }]))
    )
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'server' })
  })

  it('a 404 fails with not-found', async () => {
    const connector = new MangaDexConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\?limit=20/, status: 404, body: '{}' }]))
    )
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'not-found' })
  })
})
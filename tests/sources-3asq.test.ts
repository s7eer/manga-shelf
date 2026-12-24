/**
 * Unit tests for the 3asq connector and the source service, using a fake fetch
 * that serves Madara-shaped fixtures. Mirrors the mangadex tests: no network.
 */
import { describe, expect, it } from 'vitest'
import { ThreeAsqConnector } from '../src/main/sources/three-asq'
import { SourceService } from '../src/main/sources/service'
import type { SourceConnector, SourceFetcher } from '../src/main/sources/base'

interface Route {
  match: RegExp
  body?: string
  status?: number
  contentType?: string
  /** Times to answer with a network error before the route starts working. */
  failTimes?: number
  /** Times to answer 429 before the route answers normally. */
  rateLimitTimes?: number
}

interface SeenRequest {
  url: string
  method?: string
}

function fakeFetch(routes: Route[], seen: SeenRequest[] = []): SourceFetcher {
  const counts = new Map<RegExp, number>()
  return async (url, init) => {
    seen.push({ url, method: init.method })
    const route = routes.find((candidate) => candidate.match.test(url))
    if (!route) return new Response('<html><body>not found</body></html>', { status: 404 })
    const count = (counts.get(route.match) ?? 0) + 1
    counts.set(route.match, count)
    if (route.failTimes && count <= route.failTimes) {
      throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
    }
    if (route.rateLimitTimes && count <= route.rateLimitTimes) return new Response('slow down', { status: 429 })
    return new Response(route.body ?? '', {
      status: route.status ?? 200,
      headers: route.contentType ? { 'content-type': route.contentType } : undefined
    })
  }
}

const connectorOptions = (fetcher: SourceFetcher) => ({ fetch: fetcher, minIntervalMs: 0, backoffMs: 0 })

const CATALOG_HTML = `
<html><head>
<link rel="canonical" href="https://3asq.online/manga/page/2/" />
<link rel="next" href="https://3asq.online/manga/page/3/" />
</head><body>
<div class="c-blog-post">
  <a href="#"><picture><source sizes="(max-width: 175px) 100vw, 175px" srcset="https://3asq.online/wp-content/uploads/op-175x238.jpg 175w, https://3asq.online/wp-content/uploads/op-525x714.jpg 525w"><img class="img-responsive lazyload" src="https://3asq.online/wp-content/themes/madara/images/dflazy.jpg" alt="One Piece"/></picture></a>
  <div class="item-summary">
    <div class="post-title font-title">
      <h3 class="h5"><a href="https://3asq.online/manga/one-piece/">One Piece</a></h3>
    </div>
  </div>
</div>
<div class="c-blog-post">
  <a href="#"><picture><source srcset="https://3asq.online/uploads/sk-175x238.jpg 175w, https://3asq.online/uploads/sk-350x476.jpg 350w"><img src="https://3asq.online/wp-content/themes/madara/images/dflazy.jpg" alt="Skip Beat"/></picture></a>
  <div class="item-summary">
    <div class="post-title font-title">
      <h3 class="h5"><span class="manga-title-badges custom badge-round love-me"><span class="text">Love Me</span></span><a href="https://3asq.online/manga/skip-beat/">Skip Beat</a></h3>
    </div>
  </div>
</div>
</body></html>`

/** A second archive page: different works, one repeats, no rel=next (the end). */
const CATALOG_HTML_B = `
<html><head>
<link rel="canonical" href="https://3asq.online/manga/page/2/" />
</head><body>
<div class="c-blog-post">
  <div class="item-summary">
    <div class="post-title font-title">
      <h3 class="h5"><a href="https://3asq.online/manga/berserk/">Berserk</a></h3>
    </div>
  </div>
</div>
<div class="c-blog-post">
  <div class="item-summary">
    <div class="post-title font-title">
      <h3 class="h5"><a href="https://3asq.online/manga/skip-beat/">Skip Beat</a></h3>
    </div>
  </div>
</div>
</body></html>`

const DETAILS_HTML = `
<html><head>
<meta property="og:title" content="One Piece - مانجا العاشق" />
<meta property="og:image" content="https://3asq.online/wp-content/uploads/2019/04/v1-1-652x1024.jpg" />
</head>
<body class="wp-manga-author-eiichiro-oda wp-manga-artist-eiichiro-oda">
<h1 class="entry-title">One Piece</h1>
<div class="genres-content">
  <a href="https://3asq.online/manga-genre/action/" rel="tag">أكشن</a>,
  <a href="https://3asq.online/manga-genre/fantasy/" rel="tag">خيال</a>
</div>
<div class="summary__content show-more"> <p>تتمحور القصة حول مغامرات طاقم قراصنة قبعة القش.</p> </div>
<div class="post-status">
  <div class="post-content_item">
    <div class="summary-heading"><h5> الحالة </h5></div>
    <div class="summary-content"> مستمرة </div>
  </div>
  <div class="post-content_item">
    <div class="summary-heading"><h5> المؤلف </h5></div>
    <div class="summary-content"> <a href="https://3asq.online/manga-author/oda/">Eiichiro Oda</a> </div>
  </div>
</div>
<div id="manga-chapters-holder" data-id="123"></div>
</body></html>`

const CHAPTERS_PAGE_1 = `
<div class="c-blog__heading style-2 font-heading"><h2 class="h4">فصول المانجا</h2><a href="#" title="Change Order" class="btn-reverse-order">x</a></div>
<div class="page-content-listing single-page">
<div class="listing-chapters_wrap cols-1">
<ul class="main version-chap no-volumn">
<li class="wp-manga-chapter">
  <a href="https://3asq.online/manga/one-piece/1100/">1100 - Country Name</a>
  <span class="chapter-release-date">
    <span class="timediff"><i>منذ يوم واحد</i></span><span class="views"><i class="fa fa-eye"></i> 160</span>
  </span>
</li>
<li class="wp-manga-chapter">
  <a href="https://3asq.online/manga/one-piece/1099/">1099 - Island</a>
  <span class="chapter-release-date"><span class="timediff"><i>منذ 3 أيام</i></span></span>
</li>
</ul>
</div></div>`

const CHAPTERS_PAGE_2 = `<div class="listing-chapters_wrap cols-1">ليس للمانجا أي فصول بعد.</div>`

const CHAPTER_HTML = `
<body><div class="reading-content">
<img src="https://3asq.online/wp-content/uploads/WP-manga/data/manga_1/aaa/p-01.png" id="image-0" class="wp-manga-chapter-img img-responsive" alt="One Piece - page 1">
<img id="image-1" data-src=" https://3asq.online/wp-content/uploads/WP-manga/data/manga_1/bbb/p-02.png" class="wp-manga-chapter-img img-responsive lazyload-ordered" alt="One Piece - page 2">
<img src="https://3asq.online/wp-content/themes/madara/images/dflazy.jpg" class="wp-manga-chapter-img" alt="placeholder">
<img src="https://3asq.online/wp-content/uploads/WP-manga/data/manga_1/aaa/p-01.png" class="wp-manga-chapter-img" alt="duplicate">
</div></body>`

describe('3asq newest chapters', () => {
  /** A card as the site prints it (seen in December 2026): a team's badge first, then the work's own link. */
  const card = (badge: string) => `<div class="page-item-detail manga"><div class="item-thumb"><a href="https://3asq.online/manga/silver-road/" title="Silver Road"><img data-src="https://3asq.online/wp-content/uploads/silver-175x238.jpg"></a></div>
    <div class="item-summary"><div class="post-title font-title"><h3 class="h5">${badge}<a href="https://3asq.online/manga/silver-road/">Silver Road</a></h3></div>
    <div class="list-chapter"><div class="chapter-item "><span class="chapter font-meta"><a href="https://3asq.online/manga/silver-road/15/" class="btn-link"> 15 </a></span><span class="post-on font-meta"><span class="timediff"><i>منذ 5 ساعات</i></span><span class="views"><i></i> 18</span></span></div>
    <div class="chapter-item "><span class="chapter font-meta"><a href="https://3asq.online/manga/silver-road/14/" class="btn-link"> 14 </a></span><span class="post-on font-meta"><span class="timediff"><i>18 ديسمبر، 2026</i></span></span></div></div></div></div>`
  const now = Date.parse('2026-12-24T00:00:00Z')
  const newest = async (html: string) => (await new ThreeAsqConnector({ fetch: async (url) => new Response(url.endsWith('/manga/') ? html : ''), minIntervalMs: 0, backoffMs: 0, now: () => now }).browse(1)).items

  it('are read with their time', async () => {
    expect(await newest(card(''))).toMatchObject([{ title: 'Silver Road', latestChapter: 'Chapter 15', latestAt: now - 5 * 3_600_000 }])
  })
  it('a badge of a team does not hide the work', async () => {
    const items = await newest(card('<a href="https://as-scans.net/" target="_self"><span class="manga-title-badges custom"><span class="text">AS SCANS</span></span></a>'))
    expect(items.map((item) => item.url)).toEqual(['https://3asq.online/manga/silver-road/'])
  })
})

describe('3asq browse', () => {
  it('parses catalog items with titles, urls and the largest cover variant', async () => {
    const connector = new ThreeAsqConnector(connectorOptions(fakeFetch([{ match: /\/manga\/$/, body: CATALOG_HTML }])))
    const listing = await connector.browse(1)
    expect(listing.page).toBe(1)
    expect(listing.hasMore).toBe(true)
    expect(listing.items).toHaveLength(2)
    expect(listing.items[0]).toMatchObject({
      sourceId: '3asq',
      url: 'https://3asq.online/manga/one-piece/',
      title: 'One Piece',
      thumbnail: 'https://3asq.online/wp-content/uploads/op-525x714.jpg'
    })
    // Badges before the link must not leak into the title.
    expect(listing.items[1].title).toBe('Skip Beat')
    expect(listing.items[1].thumbnail).toBe('https://3asq.online/uploads/sk-350x476.jpg')
  })

  it('maps UI page N to site pages 2N-1 and 2N and reports hasMore from rel=next', async () => {
    const seen: SeenRequest[] = []
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\/page\/3\/$/, body: CATALOG_HTML }], seen))
    )
    const listing = await connector.browse(2)
    expect(seen[0].url).toBe('https://3asq.online/manga/page/3/')
    expect(listing.hasMore).toBe(true)
  })

  it('an empty archive page yields no items and no next page', async () => {
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\/page\/197\/$/, body: '<div class="page-content-listing">لا توجد نتائج</div>' }]))
    )
    const listing = await connector.browse(99)
    expect(listing.items).toHaveLength(0)
    expect(listing.hasMore).toBe(false)
  })

  it('merges the next site page into one 20-item window, deduplicated', async () => {
    const seen: SeenRequest[] = []
    const connector = new ThreeAsqConnector(
      connectorOptions(
        fakeFetch(
          [
            { match: /\/manga\/$/, body: CATALOG_HTML }, // page 1: rel=next, 2 items
            { match: /\/manga\/page\/2\/$/, body: CATALOG_HTML_B } // page 2: no rel=next, 1 new + 1 repeat
          ],
          seen
        )
      )
    )
    const listing = await connector.browse(1)
    expect(seen.map((request) => request.url)).toEqual([
      'https://3asq.online/manga/',
      'https://3asq.online/manga/page/2/'
    ])
    expect(listing.items.map((item) => item.title)).toEqual(['One Piece', 'Skip Beat', 'Berserk'])
    expect(listing.hasMore).toBe(false)
  })

  it('keeps the short first page when the next site page fails', async () => {
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\/$/, body: CATALOG_HTML }]))
    )
    const listing = await connector.browse(1)
    expect(listing.items).toHaveLength(2)
    expect(listing.hasMore).toBe(true)
  })
})

describe('3asq search', () => {
  it('searches with post_type=wp-manga and parses the same item markup', async () => {
    const seen: SeenRequest[] = []
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/\?s=one.+piece&post_type=wp-manga/, body: CATALOG_HTML }], seen))
    )
    const listing = await connector.search('one piece')
    expect(seen[0].url).toContain('?s=one%20piece&post_type=wp-manga')
    expect(listing.items.map((item) => item.title)).toEqual(['One Piece', 'Skip Beat'])
  })

  it('an empty query returns an empty listing without touching the network', async () => {
    const seen: SeenRequest[] = []
    const connector = new ThreeAsqConnector(connectorOptions(fakeFetch([], seen)))
    const listing = await connector.search('   ')
    expect(listing.items).toHaveLength(0)
    expect(seen).toHaveLength(0)
  })
})

describe('3asq details', () => {
  it('reads title, cover, description, genres, status and author, then the chapter list', async () => {
    const connector = new ThreeAsqConnector(
      connectorOptions(
        fakeFetch([
          { match: /\/manga\/one-piece\/$/, body: DETAILS_HTML },
          { match: /ajax\/chapters\/\?t=1/, body: CHAPTERS_PAGE_1 },
          { match: /ajax\/chapters\/\?t=2/, body: CHAPTERS_PAGE_2 }
        ])
      )
    )
    const details = await connector.details('https://3asq.online/manga/one-piece/')
    expect(details.title).toBe('One Piece')
    expect(details.thumbnail).toBe('https://3asq.online/wp-content/uploads/2019/04/v1-1-652x1024.jpg')
    expect(details.description).toBe('تتمحور القصة حول مغامرات طاقم قراصنة قبعة القش.')
    expect(details.genres).toEqual(['أكشن', 'خيال'])
    expect(details.status).toBe('ongoing')
    expect(details.author).toBe('Eiichiro Oda')
    expect(details.latestChapter).toBe('1100 - Country Name')
    expect(details.chapters).toHaveLength(2)
    expect(details.chapters[0]).toMatchObject({
      url: 'https://3asq.online/manga/one-piece/1100/',
      title: '1100 - Country Name',
      number: 1100,
      dateText: 'منذ يوم واحد'
    })
    expect(details.chapters[1].number).toBe(1099)
  })

  it('stops paginating chapters at the first empty page', async () => {
    const seen: SeenRequest[] = []
    const connector = new ThreeAsqConnector(
      connectorOptions(
        fakeFetch(
          [
            { match: /\/manga\/one-piece\/$/, body: DETAILS_HTML },
            { match: /ajax\/chapters\/\?t=\d+/, body: CHAPTERS_PAGE_1 }
          ],
          seen
        )
      )
    )
    // Every page returns the same two chapters: the duplicate guard stops the loop.
    const details = await connector.details('https://3asq.online/manga/one-piece/')
    expect(details.chapters).toHaveLength(2)
    const chapterRequests = seen.filter((request) => request.url.includes('ajax/chapters'))
    expect(chapterRequests.length).toBe(2)
    expect(chapterRequests[0].method).toBe('POST')
  })

  it('a page without a title fails with not-found', async () => {
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\/broken\/$/, body: '<html><body><div>gone</div></body></html>' }]))
    )
    await expect(connector.details('https://3asq.online/manga/broken/')).rejects.toMatchObject({ code: 'not-found' })
  })
})

describe('3asq chapter pages', () => {
  it('takes real image urls from src and data-src, trimmed, deduplicated, placeholders dropped', async () => {
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\/one-piece\/1100\/$/, body: CHAPTER_HTML }]))
    )
    const pages = await connector.chapterPages('https://3asq.online/manga/one-piece/1100/')
    expect(pages.images).toEqual([
      'https://3asq.online/wp-content/uploads/WP-manga/data/manga_1/aaa/p-01.png',
      'https://3asq.online/wp-content/uploads/WP-manga/data/manga_1/bbb/p-02.png'
    ])
  })
})

describe('3asq resilience', () => {
  it('moves to the next mirror when the first one is unreachable', async () => {
    const seen: SeenRequest[] = []
    const connector = new ThreeAsqConnector(
      connectorOptions(
        fakeFetch(
          [
            { match: /^https:\/\/3asq\.online\/manga\/$/, failTimes: 1 },
            { match: /^https:\/\/3asq\.org\/manga\/$/, body: CATALOG_HTML }
          ],
          seen
        )
      )
    )
    const listing = await connector.browse(1)
    expect(listing.items).toHaveLength(2)
    // The first host fails and the mirror answers; the merge of the next site
    // page then finds no route and stands down.
    expect(seen.slice(0, 2).map((request) => request.url)).toEqual([
      'https://3asq.online/manga/',
      'https://3asq.org/manga/'
    ])
  })

  it('retries a 429 and then succeeds', async () => {
    const seen: SeenRequest[] = []
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\/$/, body: CATALOG_HTML, rateLimitTimes: 1 }], seen))
    )
    const listing = await connector.browse(1)
    expect(listing.items).toHaveLength(2)
    // The archive page is requested twice (429 then success); the merge of the
    // next site page finds no route and stands down.
    expect(seen.filter((request) => /\/manga\/$/.test(request.url))).toHaveLength(2)
  })

  it('a 404 fails fast with not-found', async () => {
    const connector = new ThreeAsqConnector(
      connectorOptions(fakeFetch([{ match: /\/manga\/$/, status: 404 }]))
    )
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'not-found' })
  })
})

describe('SourceService', () => {
  it('says what went wrong on a site, not what it would mean for a title that is looked up', async () => {
    const service = new SourceService({ connectors: [new ThreeAsqConnector(connectorOptions(fakeFetch([])))] })
    // Everything there answers "404".
    expect(await service.chapterPages('3asq', 'https://3asq.online/manga/silver-road/9/')).toEqual({ ok: false, error: 'not-found', message: 'The site does not have this page any more.' })
    expect(await service.details('nobody' as never, 'https://site.test/')).toMatchObject({ ok: false, message: 'The site does not have this page any more.' })
  })
  const minimalDetails = {
    sourceId: '3asq' as const,
    url: 'https://3asq.online/manga/one-piece/',
    title: 'One Piece',
    thumbnail: null,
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
      info: { id: '3asq', name: 'fake — test', baseUrl: 'https://3asq.online', language: 'ar', hasSearch: true },
      imageHostSuffixes: ['3asq.online'],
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
      { id: '3asq', name: 'fake — test', baseUrl: 'https://3asq.online', language: 'ar', hasSearch: true }
    ])
  })

  it('an unknown source id fails with not-found', async () => {
    const service = new SourceService({ connectors: [fakeConnector().connector] })
    const result = await service.browse('nope', 1)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe('not-found')
  })

  it('caches manga details within the TTL', async () => {
    const fake = fakeConnector()
    const service = new SourceService({ connectors: [fake.connector], cacheTtlMs: 60_000 })
    const first = await service.details('3asq', 'https://3asq.online/manga/one-piece/')
    const second = await service.details('3asq', 'https://3asq.online/manga/one-piece/')
    expect(first.ok && second.ok).toBe(true)
    expect(fake.detailsCalls()).toBe(1)
  })

  it('fetches an image as a data URL, sniffing the mime type', async () => {
    const fake = fakeConnector()
    const service = new SourceService({ connectors: [fake.connector] })
    const result = await service.imageData('https://3asq.online/cover.png')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.startsWith('data:image/png;base64,')).toBe(true)
      expect(Buffer.from(result.value.split(',')[1], 'base64')).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))
    }
    expect(fake.imageCalls).toEqual(['https://3asq.online/cover.png'])
  })

  it('rejects a non-http image url', async () => {
    const service = new SourceService({ connectors: [fakeConnector().connector] })
    const result = await service.imageData('file:///C:/x.png')
    expect(result.ok).toBe(false)
  })
})
/**
 * Unit tests for the Azora (ازورا مانجا) connector, using a fake fetch that
 * serves the site's real shapes: the /api/query JSON and the SSR pages with
 * their embedded $_TSR.router data. Mirrors the weeb-central tests: no network.
 */
import { describe, expect, it } from 'vitest'
import { AzoraConnector } from '../src/main/sources/azorafly'
import type { SourceFetcher } from '../src/main/sources/base'

interface Route {
  match: RegExp
  body?: string
  status?: number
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
    return new Response(route.body ?? '', { status: route.status ?? 200 })
  }
}

const connectorOptions = (fetcher: SourceFetcher) => ({ fetch: fetcher, minIntervalMs: 0, backoffMs: 0 })

/** The catalog API answer: two posts (one without a cover or chapters). */
const CATALOG_JSON = JSON.stringify({
  posts: [
    {
      id: 425,
      slug: 'nano-machine-s',
      postTitle: 'Nano machine',
      featuredImage: 'https://storage.azorafly.com/2020/03/nano-1.jpg',
      seriesType: 'MANHWA',
      seriesStatus: 'ONGOING',
      genres: [{ id: 10, name: 'مانهوا', color: '' }],
      chapters: [
        {
          id: 147651,
          number: 342,
          title: 'صراع تجهيزات',
          slug: 'chapter-342',
          createdAt: '2026-12-09T18:41:13.837Z',
          isLocked: false,
          isAccessible: true
        },
        {
          id: 146973,
          number: 341,
          title: 'قصة جانبية',
          slug: 'chapter-341',
          createdAt: '2026-12-02T17:19:29.280Z',
          isLocked: false,
          isAccessible: true
        }
      ]
    },
    { id: 426, slug: 'no-cover', postTitle: 'No Cover', featuredImage: '', chapters: [] }
  ],
  totalCount: 2537,
  searchTerm: ''
})

/**
 * The series SSR page: embedded router data with the series object (escaped
 * \r\n in postContent, an object-form genres map that must NOT be parsed as
 * the series genres) and initialChapters with all three chapters, newest
 * first — chapter-3 duplicated, titles null/empty/present.
 */
const SERIES_HTML = `<html><head>
<meta property="og:title" content="Test Series مانهوا" />
<meta property="og:image" content="https://azorafly.com/api/og-image/series/test/Y0d.webp" />
</head><body>
<script>
$_TSR.router=($R=>$R[0]={manifest:{}},$R[27]={catalogPageMaxPosts:$R[28]={genres:$R[29]={"\u0623\u0643\u0634\u0646":21}}},$R[54]={slug:"test-series",post:$R[55]={id:1454,slug:"test-series",postTitle:"Test Series",postContent:"وصف السلسلة\\r\\nالسطر الثاني",isNovel:!1,featuredImage:"https://storage.azorafly.com/cover.jpg",seriesType:"MANHWA",seriesStatus:"ONGOING",artist:"",alternativeTitles:""},genres:$R[56]=[$R[57]={id:16,name:"خارق للطبيعة",color:""},$R[58]={id:10,name:"مانهوا",color:""}],chapters:$R[69]=[],author:""},initialChapters:$R[70]=[$R[71]={id:148199,slug:"chapter-3",number:3,title:null,chapterStatus:"PUBLIC",featuredImage:null,createdAt:"2026-01-03T00:00:00.000Z",isLocked:!0,price:50},$R[72]={id:148198,slug:"chapter-2",number:2,title:"البداية",chapterStatus:"PUBLIC",featuredImage:null,createdAt:"2026-01-02T00:00:00.000Z",isLocked:!1,price:0},$R[73]={id:148197,slug:"chapter-1",number:1,title:"",chapterStatus:"PUBLIC",featuredImage:null,createdAt:"2026-01-01T00:00:00.000Z",isLocked:!1,price:0},$R[74]={id:148199,slug:"chapter-3",number:3,title:null,chapterStatus:"PUBLIC",featuredImage:null,createdAt:"2026-01-03T00:00:00.000Z"}]})
</script>
</body></html>`

/** A free chapter: preload links + img tags; covers/logo/emotes must be filtered. */
const CHAPTER_HTML = `<html><head>
<link rel="preload" as="image" href="https://storage.azorafly.com/upload/series/test/chapter-featured/148199-abc.webp" fetchPriority="high" />
<link rel="preload" as="image" href="https://storage.azorafly.com/WP-manga/data/manga_x/c1/1.jpg" />
<link rel="preload" as="image" href="https://storage.azorafly.com/WP-manga/data/manga_x/c1/2.jpg" />
</head><body>
<img class="logo" src="https://i0.wp.com/storage.azorafly.com/public/logo.webp" />
<img src="https://storage.azorafly.com/WP-manga/data/manga_x/c1/1.jpg" alt="p1" />
<img src="https://storage.azorafly.com/WP-manga/data/manga_x/c1/2.jpg" alt="p2" />
<img src="/theme/emotes/webp/like.webp" alt="Like" />
</body></html>`

/** A locked chapter: no page images anywhere. */
const LOCKED_HTML = `<html><body>
<img src="https://storage.azorafly.com/public/upload/logo.webp" />
<p>افتح الفصل بالعملات</p>
</body></html>`

/** No img/preload pages, but the embedded readerImages carry displaySrc. */
const FALLBACK_HTML = `<html><body>
<script>readerImages:$R[1]=[$R[2]={displaySrc:"https://storage.azorafly.com/WP-manga/data/m_x/c9/10.jpg",order:10},$R[3]={displaySrc:"https://storage.azorafly.com/WP-manga/data/m_x/c9/11.jpg",order:11}]</script>
</body></html>`

describe('Azora browse', () => {
  it('queries the catalog API and maps posts to summaries', async () => {
    const seen: SeenRequest[] = []
    const connector = new AzoraConnector(connectorOptions(fakeFetch([{ match: /\/api\/query\?/, body: CATALOG_JSON }], seen)))
    const listing = await connector.browse(1)
    expect(seen[0].url).toBe(
      'https://azorafly.com/api/query?page=1&perPage=20&orderBy=latestUploadedChapter&orderDirection=desc'
    )
    expect(listing.page).toBe(1)
    expect(listing.hasMore).toBe(true)
    expect(listing.items).toHaveLength(2)
    expect(listing.items[0]).toMatchObject({
      sourceId: 'azorafly',
      url: 'https://azorafly.com/series/nano-machine-s',
      title: 'Nano machine',
      thumbnail: 'https://storage.azorafly.com/2020/03/nano-1.jpg',
      latestChapter: '342 - صراع تجهيزات'
    })
    expect(listing.items[1]).toMatchObject({ thumbnail: null, latestChapter: null })
  })

  it('reports no next page on the last page', async () => {
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /page=127/, body: JSON.stringify({ posts: [], totalCount: 2537 }) }]))
    )
    const listing = await connector.browse(127)
    expect(listing.items).toHaveLength(0)
    expect(listing.hasMore).toBe(false)
  })

  it('a malformed answer fails with server', async () => {
    const connector = new AzoraConnector(connectorOptions(fakeFetch([{ match: /\/api\/query\?/, body: '<html>oops</html>' }])))
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'server' })
  })
})

describe('Azora search', () => {
  it('passes the term as searchTerm', async () => {
    const seen: SeenRequest[] = []
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /searchTerm=nano/, body: CATALOG_JSON }], seen))
    )
    const listing = await connector.search('nano')
    expect(seen[0].url).toContain('searchTerm=nano')
    expect(listing.items).toHaveLength(2)
  })

  it('an empty query returns an empty listing without touching the network', async () => {
    const seen: SeenRequest[] = []
    const connector = new AzoraConnector(connectorOptions(fakeFetch([], seen)))
    const listing = await connector.search('   ')
    expect(listing.items).toHaveLength(0)
    expect(seen).toHaveLength(0)
  })
})

describe('Azora details', () => {
  const seriesUrl = 'https://azorafly.com/series/test-series'

  it('reads the embedded series object and the complete chapter list', async () => {
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /\/series\/test-series$/, body: SERIES_HTML }]))
    )
    const details = await connector.details(seriesUrl)
    expect(details.sourceId).toBe('azorafly')
    expect(details.title).toBe('Test Series')
    expect(details.description).toBe('وصف السلسلة\r\nالسطر الثاني')
    expect(details.thumbnail).toBe('https://storage.azorafly.com/cover.jpg')
    expect(details.genres).toEqual(['خارق للطبيعة', 'مانهوا'])
    expect(details.status).toBe('ongoing')
    expect(details.author).toBeNull()
    expect(details.artist).toBeNull()
    expect(details.latestChapter).toBe('الفصل 3')
    expect(details.chapters).toHaveLength(3)
    expect(details.chapters[0]).toMatchObject({
      url: 'https://azorafly.com/series/test-series/chapter-3',
      title: 'الفصل 3',
      number: 3,
      dateText: '2026-01-03T00:00:00.000Z'
    })
    expect(details.chapters[1]).toMatchObject({
      url: 'https://azorafly.com/series/test-series/chapter-2',
      title: '2 - البداية',
      number: 2
    })
    expect(details.chapters[2]).toMatchObject({
      url: 'https://azorafly.com/series/test-series/chapter-1',
      title: 'الفصل 1',
      number: 1
    })
  })

  it('falls back to og:title when postTitle is missing', async () => {
    const html = SERIES_HTML.replace('postTitle:"Test Series",', '')
    const connector = new AzoraConnector(connectorOptions(fakeFetch([{ match: /\/series\/broken$/, body: html }]))  )
    const details = await connector.details('https://azorafly.com/series/broken')
    expect(details.title).toBe('Test Series مانهوا')
  })

  it('a page with neither title fails with not-found', async () => {
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /\/series\/broken$/, body: '<html><body><div>gone</div></body></html>' }]))
    )
    await expect(connector.details('https://azorafly.com/series/broken')).rejects.toMatchObject({ code: 'not-found' })
  })
})

describe('Azora chapter pages', () => {
  it('takes the numbered page images in order, deduplicated', async () => {
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /\/chapter-1$/, body: CHAPTER_HTML }]))
    )
    const pages = await connector.chapterPages('https://azorafly.com/series/test-series/chapter-1')
    expect(pages.chapterUrl).toBe('https://azorafly.com/series/test-series/chapter-1')
    expect(pages.images).toEqual([
      'https://storage.azorafly.com/WP-manga/data/manga_x/c1/1.jpg',
      'https://storage.azorafly.com/WP-manga/data/manga_x/c1/2.jpg'
    ])
  })

  it('a locked chapter yields no images', async () => {
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /\/chapter-109$/, body: LOCKED_HTML }]))
    )
    const pages = await connector.chapterPages('https://azorafly.com/series/test-series/chapter-109')
    expect(pages.images).toHaveLength(0)
  })

  it('falls back to the embedded readerImages displaySrc values', async () => {
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /\/chapter-10$/, body: FALLBACK_HTML }]))
    )
    const pages = await connector.chapterPages('https://azorafly.com/series/test-series/chapter-10')
    expect(pages.images).toEqual([
      'https://storage.azorafly.com/WP-manga/data/m_x/c9/10.jpg',
      'https://storage.azorafly.com/WP-manga/data/m_x/c9/11.jpg'
    ])
  })
})

describe('Azora resilience', () => {
  it('retries a 429 and then succeeds', async () => {
    const seen: SeenRequest[] = []
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /\/api\/query\?/, body: CATALOG_JSON, rateLimitTimes: 1 }], seen))
    )
    const listing = await connector.browse(1)
    expect(listing.items).toHaveLength(2)
    expect(seen).toHaveLength(2)
  })

  it('an unreachable site fails with offline', async () => {
    const connector = new AzoraConnector(
      connectorOptions(fakeFetch([{ match: /\/api\/query\?/, failTimes: 5 }]))
    )
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'offline' })
  })
})
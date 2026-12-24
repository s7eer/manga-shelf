/**
 * Unit tests for the Weeb Central connector, using a fake fetch that serves
 * the site's htmx-fragment-shaped fixtures. Mirrors the 3asq tests: no network.
 */
import { describe, expect, it } from 'vitest'
import { WeebCentralConnector } from '../src/main/sources/weeb-central'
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

/** One catalog/search card as the site renders it in Minimal Display mode. */
const card = (id: string, slug: string, title: string) => `
<article class="bg-base-300 flex flex-col gap-2 p-4">
    <a href="https://weebcentral.com/series/${id}/${slug}" class="link link-hover tooltip tooltip-bottom" data-tip="${title}">
        <h2 class="text-lg md:text-xl font-semibold line-clamp-1">${title}</h2>
    </a>
    <section class="flex gap-2">
        <div>Manga</div>
        &middot;
        <div>2005</div>
        &middot;
        <div>Complete</div>
    </section>
    <section>
        <strong>Tag(s): </strong>
        <span>Comedy,</span>
        <span>Drama</span>
    </section>
</article>`

const CARDS_HTML = [
  card('01J76XY7E2VCSR0ZCC21KGXS1K', 'Kobato', 'Kobato.'),
  card('01J76XY7E3JVY2XJGG8VGP46NN', 'Beck', 'Beck - Mongolian Chop Squad')
].join('\n')

/** The alert fragment the site answers past the end of the catalog. */
const EMPTY_CATALOG = `
<div role="alert" class="col-span-1 lg:col-span-2 alert alert-warning">
    <span>No manga found.</span>
</div>`

const SERIES_HTML = `
<html><head>
<meta property="og:title" content="Bleach | Weeb Central" />
<meta property="og:image" content="https://temp.compsci88.com/cover/fallback/01J76XY7E4JCPK14V53BVQWD9Y.jpg" />
</head><body>
<h1>Bleach</h1>
<ul class="flex flex-col gap-4">
    <li>
        <strong>Description</strong>
        <p class="whitespace-pre-wrap break-words">Ichigo Kurosaki has always been able to see ghosts, but this ability doesn&#039;t change his life nearly as much as his close encounter with Rukia Kuchiki.</p>
    </li>
    <li>
        <strong>Author(s): </strong>
        <span><a href="https://weebcentral.com/search?author=KUBO+Tite" class="link link-info link-hover">KUBO Tite</a></span>
    </li>
    <li>
        <strong>Tags(s): </strong>
        <span><a href="https://weebcentral.com/search?included_tag=Action" class="link link-info link-hover">Action</a>,</span>
        <span><a href="https://weebcentral.com/search?included_tag=Adventure" class="link link-info link-hover">Adventure</a></span>
    </li>
    <li>
        <strong>Status: </strong>
        <a href="https://weebcentral.com/search?included_status=Ongoing" class="link link-info link-hover">Ongoing</a>
    </li>
    <li>
        <strong>Released: </strong>
        <span>2001</span>
    </li>
</ul>
</body></html>`

/** One chapter row of the full-chapter-list fragment (newest-first). */
const chapterRow = (id: string, title: string, datetime: string) => `
<a href="/chapters/${id}" class="hover:bg-base-300 flex-1 flex items-center p-2">
    <span class="me-2">
        <img src="/static/images/chapter-badge.svg" alt="" width="16" height="16" decoding="async">
    </span>
    <span class="grow flex items-center gap-2">
        <span class="">${title}</span>
        <span class="flex gap-1 items-center link-info">
            <svg class="w-4 h-4" viewBox="0 0 384 512" aria-hidden="true"></svg>
            <span class="hidden md:inline">Last Read</span>
        </span>
    </span>
    <time class="text-datetime opacity-50" datetime="${datetime}">${datetime}</time>
</a>`

const CHAPTERS_HTML = `
<div class="flex items-center">
${chapterRow('01J76XZ366QXTEAAVPSGP10FMK', 'Chapter 686.5', '2024-09-07T17:04:15.717Z')}
${chapterRow('01J76XYY6K7J6HQGG3VAPJZCRN', 'Chapter 686', '2024-09-01T00:00:00.000Z')}
</div>`

const pageImg = (url: string, n: number) =>
  `<img\n\tsrc="${url}"\n\tclass="max-w-full h-auto mx-auto"\n\talt="Page ${n}"\n\tdecoding="async" />`

/** The /images fragment: two page images, a non-page image, and a duplicate. */
const IMAGES_HTML = `
<section id="chapter-images">
${pageImg('https://scans-hot.planeptune.us/manga/Bleach/0686.5-001.png', 1)}
${pageImg('https://scans-hot.planeptune.us/manga/Bleach/0686.5-002.png', 2)}
<img src="/static/images/broken_image.jpg" alt="broken" />
${pageImg('https://scans-hot.planeptune.us/manga/Bleach/0686.5-001.png', 1)}
</section>`

/** One entry of the newest list: the work, its last chapter and the time. */
const newestCard = (id: string, slug: string, title: string, chapter: string, time: string) => `
<article class="bg-base-100 hover:bg-base-300 flex items-center gap-4 tooltip tooltip-bottom" data-tip="${title}">
  <a class="aspect-square overflow-hidden" href="/series/${id}/${slug}"><picture><img src="https://temp.compsci88.com/cover/fallback/${id}.jpg" alt="${title} cover"></picture></a>
  <a class="min-w-0 flex flex-col" href="/chapters/${id}-${chapter.replace(/\D/g, '')}">
    <div class="flex"><div class="flex-1 truncate font-semibold text-lg">${title}</div></div>
    <div class="flex"><img src="/static/images/icon-ongoing.svg" alt=""><span>${chapter}</span></div>
    <div class="flex"><img src="/static/images/icon-clock.svg" alt=""><time class="text-datetime" datetime="${time}">${time}</time></div>
  </a>
</article>`

describe('Weeb Central newest', () => {
  it('shows what changed last, each work once, with its chapter and time', async () => {
    const seen: SeenRequest[] = []
    const body = [newestCard('ID1', 'Silver', 'Silver &amp; Sons', 'Chapter 36.1', '2026-12-23T22:55:46.757Z'), newestCard('ID2', 'Copper', 'Copper Road', 'Mission 9', '2026-12-23T22:51:13.417Z'), newestCard('ID1', 'Silver', 'Silver &amp; Sons', 'Chapter 36', '2026-12-23T22:50:00.000Z')].join('')
    const connector = new WeebCentralConnector({ ...connectorOptions(fakeFetch([{ match: /\/latest-updates\/1$/, body }], seen)), now: () => Date.parse('2026-12-24T00:00:00Z') })
    const listing = await connector.browse(1)
    expect(seen).toHaveLength(1)
    expect(listing.items).toEqual([
      { sourceId: 'weeb-central', url: 'https://weebcentral.com/series/ID1/Silver', title: 'Silver & Sons', thumbnail: 'https://temp.compsci88.com/cover/fallback/ID1.jpg', latestChapter: 'Chapter 36.1', latestAt: Date.parse('2026-12-23T22:55:46.757Z') },
      { sourceId: 'weeb-central', url: 'https://weebcentral.com/series/ID2/Copper', title: 'Copper Road', thumbnail: 'https://temp.compsci88.com/cover/fallback/ID2.jpg', latestChapter: 'Mission 9', latestAt: Date.parse('2026-12-23T22:51:13.417Z') }
    ])
  })
})

describe('Weeb Central chapters that count in their own way', () => {
  const details = async (titles: string[]) => {
    const rows = titles.map((title, index) => chapterRow(`ID${titles.length - index}`, title, '2024-09-07T17:04:15.717Z')).join('')
    return new WeebCentralConnector(connectorOptions(fakeFetch([{ match: /full-chapter-list/, body: rows }, { match: /\/series\//, body: SERIES_HTML }]))).details('https://weebcentral.com/series/ABC/Work')
  }
  const down = (word: string, from: number) => Array.from({ length: from }, (_, index) => `${word}${from - index}`)
  for (const word of ['# ', 'Mission ', 'Battle ', 'Volume ']) {
    it(`reads "${word}12" as number 12`, async () => {
      const { chapters } = await details(down(word, 12))
      expect(chapters.map((chapter) => chapter.number)).toEqual(Array.from({ length: 12 }, (_, index) => 12 - index))
    })
  }
  it('leaves specials beside numbered chapters alone', async () => {
    const { chapters } = await details(['Chapter 2', 'Chapter 1', 'Prologue 2', 'Prologue 1', 'Volume 6'])
    expect(chapters.map((chapter) => chapter.number)).toEqual([2, 1, null, null, null])
  })
})

describe('Weeb Central catalog, when the newest list is empty', () => {
  it('parses catalog cards with titles, urls and derived covers', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /\/search\/data\?/, body: CARDS_HTML }], seen))
    )
    const listing = await connector.browse(1)
    expect(seen.at(-1)!.url).toBe('https://weebcentral.com/search/data?display_mode=Minimal+Display&limit=32&offset=0')
    expect(listing.page).toBe(1)
    expect(listing.hasMore).toBe(false)
    expect(listing.items).toHaveLength(2)
    expect(listing.items[0]).toMatchObject({
      sourceId: 'weeb-central',
      url: 'https://weebcentral.com/series/01J76XY7E2VCSR0ZCC21KGXS1K/Kobato',
      title: 'Kobato.',
      thumbnail: 'https://temp.compsci88.com/cover/fallback/01J76XY7E2VCSR0ZCC21KGXS1K.jpg',
      latestChapter: null
    })
    expect(listing.items[1].title).toBe('Beck - Mongolian Chop Squad')
  })

  it('requests page N with the matching offset', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /offset=20/, body: CARDS_HTML }], seen))
    )
    const listing = await connector.browse(2)
    expect(seen.at(-1)!.url).toContain('offset=20')
    expect(listing.items).toHaveLength(2)
  })

  it('shows a 20-item window of the endpoint answer and reports hasMore', async () => {
    const full = Array.from({ length: 32 }, (_, i) =>
      card(`01J76XY7E${String(i).padStart(17, '0')}`, `Title-${i}`, `Title ${i}`)
    ).join('\n')
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /\/search\/data\?/, body: full }]))
    )
    const listing = await connector.browse(1)
    expect(listing.items).toHaveLength(20)
    expect(listing.items[0].title).toBe('Title 0')
    expect(listing.items[19].title).toBe('Title 19')
    expect(listing.hasMore).toBe(true)
  })

  it('an empty catalog page yields no items and no next page', async () => {
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /offset=62500/, body: EMPTY_CATALOG }]))
    )
    const listing = await connector.browse(3126)
    expect(listing.items).toHaveLength(0)
    expect(listing.hasMore).toBe(false)
  })
})

describe('Weeb Central search', () => {
  it('searches with the text parameter and parses the same card markup', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /text=bleach/, body: CARDS_HTML }], seen))
    )
    const listing = await connector.search('bleach')
    expect(seen[0].url).toContain('text=bleach')
    expect(seen[0].url).toContain('display_mode=Minimal+Display')
    expect(listing.items.map((item) => item.title)).toEqual(['Kobato.', 'Beck - Mongolian Chop Squad'])
  })

  it('an empty query returns an empty listing without touching the network', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(connectorOptions(fakeFetch([], seen)))
    const listing = await connector.search('   ')
    expect(listing.items).toHaveLength(0)
    expect(seen).toHaveLength(0)
  })
})

describe('Weeb Central details', () => {
  const seriesUrl = 'https://weebcentral.com/series/01J76XY7E4JCPK14V53BVQWD9Y/Bleach'

  it('reads title, cover, description, genres, author and status, then the complete chapter list', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(
      connectorOptions(
        fakeFetch(
          [
            { match: /\/series\/01J76XY7E4JCPK14V53BVQWD9Y\/Bleach$/, body: SERIES_HTML },
            { match: /\/series\/01J76XY7E4JCPK14V53BVQWD9Y\/full-chapter-list$/, body: CHAPTERS_HTML }
          ],
          seen
        )
      )
    )
    const details = await connector.details(seriesUrl)
    expect(details.sourceId).toBe('weeb-central')
    expect(details.title).toBe('Bleach')
    expect(details.thumbnail).toBe('https://temp.compsci88.com/cover/fallback/01J76XY7E4JCPK14V53BVQWD9Y.jpg')
    expect(details.description).toBe(
      "Ichigo Kurosaki has always been able to see ghosts, but this ability doesn't change his life nearly as much as his close encounter with Rukia Kuchiki."
    )
    expect(details.genres).toEqual(['Action', 'Adventure'])
    expect(details.author).toBe('KUBO Tite')
    expect(details.artist).toBeNull()
    expect(details.status).toBe('ongoing')
    // The whole chapter list comes from one full-chapter-list request, newest first.
    const chapterRequests = seen.filter((request) => request.url.includes('full-chapter-list'))
    expect(chapterRequests).toHaveLength(1)
    expect(chapterRequests[0].url).toBe('https://weebcentral.com/series/01J76XY7E4JCPK14V53BVQWD9Y/full-chapter-list')
    expect(details.latestChapter).toBe('Chapter 686.5')
    expect(details.chapters).toHaveLength(2)
    expect(details.chapters[0]).toMatchObject({
      url: 'https://weebcentral.com/chapters/01J76XZ366QXTEAAVPSGP10FMK',
      title: 'Chapter 686.5',
      number: 686.5,
      dateText: '2024-09-07T17:04:15.717Z'
    })
    expect(details.chapters[1]).toMatchObject({
      url: 'https://weebcentral.com/chapters/01J76XYY6K7J6HQGG3VAPJZCRN',
      title: 'Chapter 686',
      number: 686
    })
  })

  it('a page without a title fails with not-found', async () => {
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /\/series\/broken/, body: '<html><body><div>gone</div></body></html>' }]))
    )
    await expect(connector.details('https://weebcentral.com/series/broken/Broken')).rejects.toMatchObject({
      code: 'not-found'
    })
  })
})

describe('Weeb Central chapter pages', () => {
  it('requests the images fragment and takes page images in order, deduplicated', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(
      connectorOptions(
        fakeFetch([{ match: /\/chapters\/01J76XZ366QXTEAAVPSGP10FMK\/images/, body: IMAGES_HTML }], seen)
      )
    )
    const pages = await connector.chapterPages('https://weebcentral.com/chapters/01J76XZ366QXTEAAVPSGP10FMK')
    expect(seen[0].url).toBe('https://weebcentral.com/chapters/01J76XZ366QXTEAAVPSGP10FMK/images')
    expect(pages.chapterUrl).toBe('https://weebcentral.com/chapters/01J76XZ366QXTEAAVPSGP10FMK')
    expect(pages.images).toEqual([
      'https://scans-hot.planeptune.us/manga/Bleach/0686.5-001.png',
      'https://scans-hot.planeptune.us/manga/Bleach/0686.5-002.png'
    ])
  })

  it('resolves a root-relative chapter url against the site origin', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /\/chapters\/01J76XZ366QXTEAAVPSGP10FMK\/images/, body: IMAGES_HTML }], seen))
    )
    const pages = await connector.chapterPages('/chapters/01J76XZ366QXTEAAVPSGP10FMK')
    expect(seen[0].url).toBe('https://weebcentral.com/chapters/01J76XZ366QXTEAAVPSGP10FMK/images')
    expect(pages.images).toHaveLength(2)
  })
})

describe('Weeb Central resilience', () => {
  it('retries a 429 and then succeeds', async () => {
    const seen: SeenRequest[] = []
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /\/search\/data\?/, body: CARDS_HTML, rateLimitTimes: 1 }], seen))
    )
    const listing = await connector.browse(1)
    expect(listing.items).toHaveLength(2)
    expect(seen.filter((request) => request.url.includes('/search/data'))).toHaveLength(2)
  })

  it('a 404 fails fast with not-found', async () => {
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /\/search\/data\?/, status: 404 }]))
    )
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'not-found' })
  })

  it('an unreachable site fails with offline', async () => {
    const connector = new WeebCentralConnector(
      connectorOptions(fakeFetch([{ match: /\/search\/data\?/, failTimes: 5 }]))
    )
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'offline' })
  })
})
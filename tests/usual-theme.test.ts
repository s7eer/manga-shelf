/** A site with the theme most sites of comics have (Madara): the list that says more, its catalog, its works and chapters. No network. */
import { describe, expect, it, vi } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { SourceFetcher } from '../src/main/sources/base'

/* The site and the works in here are made up. */

const HOME = 'https://hazelwood.example', ID = 'custom:hazelwood.example'
const NOW = Date.parse('2026-12-25T19:54:00Z')
interface Route { match: RegExp; body?: string; status?: number }

const site = (fetch: SourceFetcher, now = () => NOW) => new AddedSiteConnector({
  id: ID, name: 'Hazelwood — البندق', baseUrl: HOME, language: 'ar', recipe: { render: [], works: 'manga/*', list: '/manga/page/{n}/', search: '/?s={q}&post_type=wp-manga', zone: '+03:00' }
}, { fetch, minIntervalMs: 0, backoffMs: 0, maxRetries: 0, now })
const answering = (routes: Route[], asked: string[] = []): SourceFetcher => async (url, { method = 'GET' }) => {
  asked.push(`${method === 'GET' ? '' : `${method} `}${url.replace(HOME, '')}`)
  const route = routes.find(({ match }) => match.test(url))
  return new Response(route?.body ?? '', { status: route ? route.status ?? 200 : 404 })
}

/** A row of a search for nothing. */
const row = (slug: string, title: string, more: { names?: string; genres?: string[]; at?: string; chapter?: string } = {}): string => {
  const line = (name: string, label: string, words: string) => `<div class="post-content_item ${name} ">\n<div class="summary-heading">\n<h5>\n\t${label}\t</h5>\n</div>\n<div class="summary-content">\n\t${words}\t</div>\n</div>\n`
  return `<div class="row c-tabs-item__content"><div class="col-4 col-md-2"><div class="tab-thumb c-image-hover"><a href="${HOME}/manga/${slug}/" title="${title}"><picture><img src="${HOME}/wp-content/themes/madara/images/dflazy.jpg" data-src="${HOME}/wp-content/uploads/${slug}-193x278.png" data-srcset="${HOME}/wp-content/uploads/${slug}-193x278.png 193w, ${HOME}/wp-content/uploads/${slug}-480x691.webp 480w" alt="${title}"/></picture></a></div></div>
<div class="col-8 col-md-10"><div class="tab-summary"><div class="post-title"><h3 class="h4"><a href="${HOME}/manga/${slug}/">${title}</a></h3></div><div class="post-content">
${more.names ? line('mg_alternative', 'أسماء أخرى', more.names) : ''}${line('mg_author', 'الكتاب', `<a href="${HOME}/manga-author/${'%d9%88'.repeat(40)}/">كاتب</a>`)}${more.genres ? line('mg_genres', 'التصنيفات', more.genres.map((genre) => `<a href="${HOME}/manga-genre/${encodeURIComponent(genre)}/">${genre}</a>`).join(', ')) : ''}${line('mg_status', 'الحالة', 'مستمرة')}${line('mg_release', 'سنة الإصدار', `<a href="${HOME}/manga-release/2012-6-14/">2012/6/14</a>`)}
</div></div><div class="tab-meta"><div class="meta-item latest-chap"><span class="font-meta">أحدث فصل </span><span class="font-meta chapter"><a href="${HOME}/manga/${slug}/${more.chapter ?? '12'}/">${more.chapter ?? '12'}</a></span></div>
<div class="meta-item post-on"><span class="font-meta"><span class="timediff">${more.at ?? '2026-12-25 20:26:56'}</span><span class="views"><i class="fa fa-eye"></i> 3,069</span></span></div></div></div></div>`
}
const rest = ['b', 'c', 'd', 'e'].map((slug) => row(slug, `Work ${slug}`)).join('')
const next = `<div class="nav-previous float-left"><a href="${HOME}/page/2/?s&#038;post_type=wp-manga&#038;m_orderby=latest">أقدم</a></div>`
/** A card of the catalog: the mark of a team stands before the link of the work. */
const card = (slug: string, title: string, mark = '', chapters = ''): string => `<div class="page-item-detail manga"><div class="item-thumb"><a href="${HOME}/manga/${slug}/" title="${title}"><img data-src="${HOME}/wp-content/uploads/${slug}-175x238.jpg"></a></div>
  <div class="item-summary"><div class="post-title font-title"><h3 class="h5">${mark}<a href="${HOME}/manga/${slug}/">${title}</a></h3></div>${chapters}</div></div>`
const CATALOG = ['Paper Kites', 'Lamp', 'Harbour', 'Old Bridge', 'The Mill', 'North Wind'].map((title) => card(title.toLowerCase().replaceAll(' ', '-'), title)).join('')
const FIRST = /\/manga\/(?:page\/1\/)?$/
const isFull = (url: string): boolean => url.includes('m_orderby')

describe('the list that says more', () => {
  it('is asked first, and says genres, other names, the kind and the moment', async () => {
    const asked: string[] = []
    const { items, hasMore } = await site(answering([{ match: /\/\?s=&post_type=wp-manga&m_orderby=latest$/, body: row('silver-road', 'Silver Road', { names: 'الطريق الفضي, 銀の道', genres: ['100%', 'Hazelwood', 'أكشن', 'خيال علمي', 'ويب-تون'], chapter: '245' }) + rest + next }], asked)).browse(1)
    expect([asked, hasMore, items.length]).toEqual([['/?s=&post_type=wp-manga&m_orderby=latest'], true, 5])
    expect(items[0]).toEqual({
      sourceId: ID, url: `${HOME}/manga/silver-road/`, title: 'Silver Road', thumbnail: `${HOME}/wp-content/uploads/silver-road-480x691.webp`,
      // Half past eight by the clock of the site. The year the work came out in stands above it.
      latestChapter: 'Chapter 245', latestAt: Date.parse('2026-12-25T17:26:56Z'), kind: 'manhwa', genres: ['أكشن', 'خيال علمي', 'ويب-تون'], names: ['الطريق الفضي', '銀の道']
    })
  })
  it('has a second page of its own', async () => {
    const asked: string[] = []
    const { items, page } = await site(answering([{ match: /\/page\/2\/\?s=&post_type=wp-manga&m_orderby=latest$/, body: rest }], asked)).browse(2)
    expect([items.length, page, asked.length]).toEqual([4, 2, 1])
  })
  it.each([
    ['is gone', { status: 404 }], ['was built anew', { body: '<div class="new-look"><h2>Works</h2></div>' }], ['is turned off', { status: 403 }], ['breaks down', { status: 500 }]
  ])('gives way to the catalog when it %s, and is left alone for a while', async (_name, answer) => {
    const asked: string[] = []
    let now = NOW
    const connector = site(answering([{ match: /m_orderby=latest/, ...answer }, { match: FIRST, body: CATALOG }], asked), () => now)
    expect((await connector.browse(1)).items.map(({ title }) => title).slice(0, 2)).toEqual(['Paper Kites', 'Lamp'])
    // One request more, once.
    expect(asked).toHaveLength(2)
    await connector.browse(1)
    expect(asked.map(isFull)).toEqual([true, false, false])
    now += 61 * 60_000
    await connector.browse(1)
    expect(asked.map(isFull)).toEqual([true, false, false, true, false])
  })
})

describe('an evening when everybody is there', () => {
  /** Each list answers after so many seconds, or fails then. */
  const busy = async (seconds: { full: number; catalog: number; fails?: true }) => {
    vi.useFakeTimers()
    try {
      const asked: string[] = []
      const connector = site((url, { signal }) => {
        asked.push(isFull(url) ? 'full' : 'catalog')
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          setTimeout(() => (isFull(url) ? resolve(new Response(row('silver-road', 'Silver Road') + rest)) : seconds.fails ? reject(new TypeError('fetch failed')) : resolve(new Response(CATALOG))), (isFull(url) ? seconds.full : seconds.catalog) * 1000)
        })
      })
      const listing = connector.browse(1).then(({ items }) => items[0].title, (error: { code: string }) => error.code)
      await vi.advanceTimersByTimeAsync(60_000)
      return { first: await listing, asked }
    } finally { vi.useRealTimers() }
  }
  it('the catalog is asked for beside it after eight seconds, and what comes first is taken', async () => {
    expect(await busy({ full: 5, catalog: 1 })).toEqual({ first: 'Silver Road', asked: ['full'] })
    expect((await busy({ full: 19, catalog: 1 })).first).toBe('Paper Kites')
    expect((await busy({ full: 12, catalog: 5 })).first).toBe('Silver Road')
  })
  it('one of the two is enough', async () => {
    expect((await busy({ full: 15, catalog: 1, fails: true })).first).toBe('Silver Road')
    expect((await busy({ full: 90, catalog: 5 })).first).toBe('Paper Kites')
    expect((await busy({ full: 90, catalog: 90 })).first).toBe('timeout')
  })
})

describe('its catalog', () => {
  it('names the newest chapter with its time, and the mark of a team is no name of a work', async () => {
    const chapters = `<div class="list-chapter"><div class="chapter-item "><span class="chapter font-meta"><a href="${HOME}/manga/silver-road/15/" class="btn-link"> 15 </a></span><span class="post-on font-meta"><span class="timediff"><i>منذ 5 ساعات</i></span><span class="views"><i></i> 18</span></span></div>
      <div class="chapter-item "><span class="chapter font-meta"><a href="${HOME}/manga/silver-road/14/" class="btn-link"> 14 </a></span><span class="post-on font-meta"><span class="timediff"><i>18 ديسمبر، 2026</i></span></span></div></div>`
    const mark = '<a href="https://team.example/" target="_self"><span class="manga-title-badges custom"><span class="text">A TEAM</span></span></a>'
    const { items } = await site(answering([{ match: FIRST, body: card('silver-road', 'Silver Road', mark, chapters) + CATALOG }])).browse(1)
    expect(items[0]).toMatchObject({ url: `${HOME}/manga/silver-road/`, title: 'Silver Road', latestChapter: 'Chapter 15', latestAt: NOW - 5 * 3_600_000 })
  })
  it('has an order by readers', async () => {
    const asked: string[] = []
    const { items } = await site(answering([{ match: FIRST, body: rest + CATALOG }, { match: /\/manga\/\?m_orderby=trending$/, body: CATALOG }], asked)).mostRead()
    expect([items.length, asked.at(-1)]).toEqual([6, '/manga/?m_orderby=trending'])
  })
})

describe('a work', () => {
  const page = (kind = '') => `<html><head><meta property="og:title" content="Silver Road - البندق" /><meta property="og:image" content="${HOME}/wp-content/uploads/v1-652x1024.jpg" /></head><body class="wp-manga"><h1 class="entry-title">Silver Road</h1>
    <div class="genres-content"><a href="${HOME}/manga-genre/100/" rel="tag">100%</a>, <a href="${HOME}/manga-genre/hazelwood/" rel="tag">Hazelwood</a>, <a href="${HOME}/manga-genre/action/" rel="tag">أكشن</a></div>
    <div class="summary__content show-more"> <p>تتمحور القصة حول طريق طويل بين مدينتين لا تعرف إحداهما الأخرى.</p> </div>${kind}<div class="post-status">
    <div class="post-content_item"><div class="summary-heading"><h5> الحالة </h5></div><div class="summary-content"> مستمرة </div></div></div><div id="manga-chapters-holder" data-id="123"></div></body></html>`
  const line = (kind: string) => `<div class="post-content_item">\n\t<div class="summary-heading">\n\t\t<h5>\n\t\t\tالنوع\t\t</h5>\n\t</div>\n\t<div class="summary-content">\n\t\t${kind}\t</div>\n</div>`
  const LIST = `<ul class="main version-chap no-volumn">${[1100, 1099].map((number) => `<li class="wp-manga-chapter"><a href="${HOME}/manga/silver-road/${number}/">${number} - Name ${number}</a><span class="chapter-release-date"><span class="timediff"><i>منذ يوم واحد</i></span><span class="views"><i class="fa fa-eye"></i> 160</span></span></li>`).join('')}</ul>`

  it('says what it is, and asks for its chapters until nothing new comes', async () => {
    const asked: string[] = []
    const work = await site(answering([{ match: /\/silver-road\/$/, body: page() }, { match: /ajax\/chapters\//, body: LIST }], asked)).details(`${HOME}/manga/silver-road/`)
    expect(work).toMatchObject({ title: 'Silver Road', thumbnail: `${HOME}/wp-content/uploads/v1-652x1024.jpg`, description: 'تتمحور القصة حول طريق طويل بين مدينتين لا تعرف إحداهما الأخرى.', genres: ['أكشن'], status: 'ongoing' })
    expect(work.chapters.map(({ url, number }) => [url, number])).toEqual([[`${HOME}/manga/silver-road/1100/`, 1100], [`${HOME}/manga/silver-road/1099/`, 1099]])
    expect(asked).toEqual(['/manga/silver-road/', 'POST /manga/silver-road/ajax/chapters/', 'POST /manga/silver-road/ajax/chapters/?t=2'])
  })
  it('is a manhwa where its page says so', async () => {
    const kindOf = async (kind?: string) => (await site(answering([{ match: /\/silver-road\/$/, body: page(kind && line(kind)) }, { match: /ajax/, body: LIST }])).details(`${HOME}/manga/silver-road/`)).kind
    expect([await kindOf('مانهوا'), await kindOf('مانها'), await kindOf()]).toEqual(['manhwa', 'manhua', undefined])
  })
  it('that is gone is not found', async () => {
    await expect(site(answering([{ match: /\/gone\/$/, body: '<html><body><div>gone</div></body></html>' }])).details(`${HOME}/manga/gone/`)).rejects.toMatchObject({ code: 'not-found' })
  })
  it('has the pictures of a chapter in their order, each once, and no place that is only kept for one', async () => {
    const at = (name: string) => `${HOME}/wp-content/uploads/WP-manga/data/manga_1/aaa/${name}.png`
    const body = `<body><div class="reading-content"><img src="${at('p-01')}" id="image-0" class="wp-manga-chapter-img" alt="page 1"><img id="image-1" data-src=" ${at('p-02')}" class="wp-manga-chapter-img lazyload-ordered" alt="page 2"><img data-src=" ${at('p-03')}" class="wp-manga-chapter-img" alt="page 3">
      <img src="${HOME}/wp-content/themes/madara/images/dflazy.jpg" class="wp-manga-chapter-img" alt="placeholder"><img src="${at('p-01')}" class="wp-manga-chapter-img" alt="twice"></div></body>`
    expect((await site(answering([{ match: /\/1100\/$/, body }])).chapterPages(`${HOME}/manga/silver-road/1100/`)).images).toEqual([at('p-01'), at('p-02'), at('p-03')])
  })
})

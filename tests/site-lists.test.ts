/** What the lists of a site say of its works, in the ways sites write them. No network. */
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { mostReadOn, pageAddress, partUnder } from '../src/main/sources/list-pages'
import { readPageData } from '../src/main/sources/page-data'
import type { SiteDefinition, SiteRecipe } from '../src/shared/sites'

/* Every site and every name in here is made up. */

const NOW = Date.parse('2026-12-25T20:00:00Z')
const HOUR = 3_600_000
const letters = ['a', 'b', 'c', 'd', 'e', 'f']
const many = (card: (slug: string) => string): string => letters.map(card).join('')
const ago = (hours: number): number => NOW - hours * HOUR

/** A site that answers with these pages, by their address without the host. What is not there is a 404. */
function reader(site: SiteDefinition, pages: Record<string, string>, asked: string[] = []): AddedSiteConnector {
  return new AddedSiteConnector(site, { minIntervalMs: 0, maxRetries: 0, backoffMs: 0, now: () => NOW, fetch: async (url) => {
    const at = url.replace(site.baseUrl, '')
    asked.push(at)
    return pages[at] === undefined ? new Response('', { status: 404 }) : new Response(pages[at])
  } })
}
const UPDATES = '/manga/?page={n}&order=update'
const RECIPES: Record<string, Partial<SiteRecipe> & { works: string }> = {
  poplar: { works: 'manga/*', list: UPDATES, search: '/?s={q}&post_type=wp-manga', zone: '-04:00', more: { at: '/page/{n}/?s=&post_type=wp-manga&adult=0&m_orderby=latest' }, popular: { at: '/page/{n}/?s=&post_type=wp-manga&adult=0&m_orderby=views' } },
  copperline: { works: 'series/*', list: '/series/?page={n}&order=update', search: '/search?keyword={q}', newest: 'اخر الفصول', popular: { at: '/', under: 'الاكثر مشاهدة' }, tiny: 'thumbnail_' },
  'heather-scans': { works: 'manga/*', list: UPDATES, search: '/?s={q}', more: { at: '/', under: 'آخر التحديثات' }, popular: { at: '/manga/?page=1&order=popular' } },
  thistle: { works: 'manga/*', list: UPDATES, search: '/manga?q={q}', more: { at: '/latest?page={n}' }, popular: { at: '/manga/?page=1&sort=popular' } },
  marble: { works: 'manga/#/*', search: '/search?q={q}', home: '/chapters', kind: 'manga' },
  saffron: { works: 'comics/*', list: '/comics/?page={n}&order=update', search: '/?s={q}', more: { at: '/', under: 'Latest Comics' }, popular: { at: '/comics/?order=popular' }, comicsOnly: true },
  alder: { works: 'manga/*', list: '/manga-list?page={n}', index: '/all-names', coverAt: '/uploads/manga/{slug}/cover/cover_250x350.jpg', dated: false, popular: { at: '/manga-list?page={n}', byViews: true } },
  granite: { works: 'manga/*', list: '/browse?page={n}', search: '/browse?search={q}', popular: { at: '/browse?sort=most_viewed' }, kind: 'manga' },
  'quiet-grove': { works: 'story/*', index: '/novels/', novels: true },
  breeze: { works: 'series/*', index: '/browse', home: '/latest', popular: { at: '/browse' } }
}
const ARABIC = /^(?:copperline|heather-scans|thistle|alder|granite)$/
/** Some of them have a "www." in front. */
const ready = (name: string): SiteDefinition => ({
  id: `custom:${name}.example`, name, baseUrl: `https://${/^(?:poplar|alder|quiet-grove)$/.test(name) ? 'www.' : ''}${name}.example`, language: ARABIC.test(name) ? 'ar' : 'en', recipe: { render: [], list: null, search: null, ...RECIPES[name] }
})
const added = (recipe: Partial<SiteRecipe>): SiteDefinition => ({ id: 'custom:some-site.com', name: 'Some', baseUrl: 'https://some-site.com', language: 'en', recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}&order=update', search: null, ...recipe } })

/* ---------- Madara ---------- */

/** A row of its search, which lists every work when it is asked for nothing. */
const found = (host: string) => (slug: string): string => `<div class="row c-tabs-item__content"><div class="col-4 col-md-2"><div class="tab-thumb c-image-hover"><a href="https://${host}/manga/${slug}/" title="Work ${slug}"><img src="https://${host}/wp-content/uploads/${slug}-193x278.jpg" alt="Read Manga Work ${slug}"></a></div></div>
<div class="col-8 col-md-10"><div class="tab-summary"><div class="post-title"><h3 class="h4"><a href="https://${host}/manga/${slug}/">Work ${slug}</a></h3></div><div class="post-content">
<div class="post-content_item mg_alternative "><div class="summary-heading"><h5>Alternative</h5></div><div class="summary-content"> Other ${slug}, 銀${slug} </div></div>
<div class="post-content_item mg_author "><div class="summary-heading"><h5>Authors</h5></div><div class="summary-content"><a href="https://${host}/m-author/x/">Somebody</a></div></div>
<div class="post-content_item mg_genres "><div class="summary-heading"><h5>Genres</h5></div><div class="summary-content"><a href="https://${host}/genres/action/">Action</a>, <a href="https://${host}/genres/completed/">Completed</a>, <a href="https://${host}/genres/${slug === 'b' ? 'manga' : 'manhwa'}/">${slug === 'b' ? 'Manga' : 'Manhwa'}</a></div></div>
<div class="post-content_item mg_status "><div class="summary-heading"><h5>Status</h5></div><div class="summary-content"> OnGoing </div></div>
<div class="post-content_item mg_release "><div class="summary-heading"><h5>Release</h5></div><div class="summary-content release-year"><a href="https://${host}/release/2023/">2023</a></div></div></div></div>
<div class="tab-meta"><div class="meta-item latest-chap"><span class="font-meta">Latest chapter </span><span class="font-meta chapter"><a href="https://${host}/manga/${slug}/chapter-54-1/">Chapter 54.1</a></span></div><div class="meta-item post-on"><span class="font-meta">2026-12-25 15:22:43</span></div>
<div class="meta-item rating"><span class="score font-meta total_votes">4.5</span></div></div></div></div>`

/** A card of its catalog. `mark` stands on the cover. */
const catalogued = (host: string, mark = '') => (slug: string): string => `<div class="col-12 col-md-6 badge-pos-1"><div class="page-item-detail manga"><div class="item-thumb c-image-hover"><a href="https://${host}/manga/${slug}/" title="Work ${slug}"><img src="https://${host}/wp-content/uploads/${slug}-175x238.jpg" alt="Read Manga Work ${slug}">${mark}</a></div>
<div class="item-summary"><div class="post-title font-title"><h3 class="h5"><a href="https://${host}/manga/${slug}/">Work ${slug}</a></h3></div><div class="meta-item rating"><span class="score font-meta total_votes">4</span></div>
<div class="list-chapter"><div class="chapter-item "><span class="chapter font-meta"><a href="https://${host}/manga/${slug}/chapter-9/" class="btn-link"> Chapter 9 </a></span><span class="post-on font-meta"> 47 mins ago </span></div>
<div class="chapter-item "><span class="chapter font-meta"><a href="https://${host}/manga/${slug}/chapter-8/" class="btn-link"> Chapter 8 </a></span><span class="post-on font-meta"> 21.12.2026 </span></div></div></div></div></div>`

/** Behind this button is the next page. */
const MORE = '<nav class="navigation-ajax"><a href="javascript:void(0)" id="navigation-ajax" class="btn btn-default load-ajax">LOAD MORE</a></nav>'

describe('a site with the usual theme that marks works for adults', () => {
  const site = ready('poplar')
  const host = 'www.poplar.example'
  const full = (page: number, order: string): string => `${page > 1 ? `/page/${page}` : ''}/?s=&post_type=wp-manga&adult=0&m_orderby=${order}`

  it('lists its newest works with everything it says of them, and without the ones it marks as adult', async () => {
    const asked: string[] = []
    const { items, hasMore } = await reader(site, { [full(1, 'latest')]: many(found(host)) + MORE }, asked).browse(1)
    expect(asked).toEqual([full(1, 'latest')])
    expect(items[0]).toEqual({
      sourceId: 'custom:poplar.example', url: `https://${host}/manga/a/`, title: 'Work a', thumbnail: `https://${host}/wp-content/uploads/a.jpg`,
      // Its clock stands four hours behind the world's.
      latestChapter: 'Chapter 54.1', latestAt: Date.parse('2026-12-25T19:22:43Z'), kind: 'manhwa', genres: ['Action', 'Manhwa'], names: ['Other a', '銀a']
    })
    expect([items[1].kind, items.length, hasMore]).toEqual(['manga', 6, true])
  })
  it('leaves nothing out of the look for new chapters: a work that is followed and marked as adult would never have any', async () => {
    const asked: string[] = []
    await reader(site, { [full(1, 'latest').replace('&adult=0', '')]: many(found(host)) }, asked).newest()
    expect(asked).toEqual(['/?s=&post_type=wp-manga&m_orderby=latest'])
  })
  it('still has its catalog when that page changes, with the chapters and times that stand there', async () => {
    const asked: string[] = []
    const connector = reader(site, { [full(1, 'latest')]: '<h1>All new</h1>', '/manga/?page=1&order=update': many(catalogued(host)), '/manga/?page=2&order=update': many(catalogued(host)) }, asked)
    const [item] = (await connector.browse(1)).items
    expect(item).toMatchObject({ title: 'Work a', latestChapter: 'Chapter 9', latestAt: NOW - 47 * 60_000 })
    expect([item.kind, item.genres, item.names]).toEqual([undefined, undefined, undefined])
    await connector.browse(2)
    expect(asked).toEqual([full(1, 'latest'), '/manga/?page=1&order=update', '/manga/?page=2&order=update'])
  })
  it('names what is read most out of two pages, or out of one when the other does not come', async () => {
    const asked: string[] = []
    const { items } = await reader(site, { [full(1, 'views')]: many(found(host)) }, asked).mostRead()
    expect([items.length, items[0].genres, asked]).toEqual([6, ['Action', 'Manhwa'], [full(1, 'views'), full(2, 'views')]])
    await expect(reader(site, {}).mostRead()).rejects.toMatchObject({ code: 'not-found' })
  })
})

describe('a site with the theme Madara, of which nothing more is known', () => {
  const site = added({ search: '/?s={q}&post_type=wp-manga' })
  const host = 'some-site.com'
  const list = '/?s=&post_type=wp-manga&m_orderby=latest'

  it('is read by that theme', async () => {
    const asked: string[] = []
    const { items } = await reader(site, { [list]: many(found(host)) }, asked).browse(1)
    expect(asked).toEqual([list])
    expect(items[0]).toMatchObject({ kind: 'manhwa', genres: ['Action', 'Manhwa'], names: ['Other a', '銀a'], latestChapter: 'Chapter 54.1' })
    // How its clock stands is not known: the moment can be up to fourteen hours later than it is read here.
    expect(items[0].latestBy).toBe(Math.min(NOW, items[0].latestAt! + 14 * HOUR))
  })
  it('goes on as long as the list says so, by a button or a link', async () => {
    const link = '<div class="nav-previous"><a href="https://some-site.com/page/3/?s&#038;post_type=wp-manga&#038;m_orderby=latest">Older</a></div>'
    const connector = reader(site, { [list]: many(found(host)) + MORE, [`/page/2${list}`]: many(found(host)) + link, [`/page/3${list}`]: many(found(host)) })
    expect([(await connector.browse(1)).hasMore, (await connector.browse(2)).hasMore, (await connector.browse(3)).hasMore]).toEqual([true, true, false])
  })
  it('is not read out of a page that only takes the same address: a start page is no list of the newest', async () => {
    const asked: string[] = []
    const { items } = await reader(site, { [list]: many(flagged), '/manga/?page=1&order=update': [...letters].reverse().map(flagged).join('') }, asked).browse(1)
    expect([items[0].title, asked]).toEqual(['Work f', [list, '/manga/?page=1&order=update']])
  })
  it('names what is read most: of late, else of all times', async () => {
    const asked: string[] = []
    const pages = { [list]: many(found(host)), '/manga/?m_orderby=trending': '<p>No manga found.</p>', '/manga/?m_orderby=views': [...letters].reverse().map(catalogued(host, '<span class="manga-title-badges custom ss">SS</span>')).join('') }
    const { items } = await reader(site, pages, asked).mostRead()
    expect(items.map((item) => item.title)).toEqual([...letters].reverse().map((slug) => `Work ${slug}`))
    expect(asked).toEqual([list, '/manga/?m_orderby=trending', '/manga/?m_orderby=views'])
  })
  it('asks the search for it where the catalog lies somewhere else', async () => {
    const asked: string[] = []
    const novels = added({ list: '/page/{n}/', search: '/?s={q}&post_type=wp-manga', novels: true })
    const pages = { [list]: many(found(host)), [list.replace('latest', 'views')]: [...letters].reverse().map(found(host)).join('') }
    const { items } = await reader(novels, pages, asked).mostRead()
    expect([items[0].title, items[0].kind, asked.slice(1)]).toEqual(['Work f', 'novel', ['/manga/?m_orderby=trending', '/manga/?m_orderby=views', '/?s=&post_type=wp-manga&m_orderby=views']])
  })
  it('that does not know the order names nothing: its answer is the newest list once more', async () => {
    const pages = { [list]: many(found(host)), '/manga/?m_orderby=trending': many(catalogued(host)), '/manga/?m_orderby=views': many(catalogued(host)), [list.replace('latest', 'views')]: many(found(host)) }
    expect((await reader(site, pages).mostRead()).items).toEqual([])
  })
})

/* ---------- MangaThemesia ---------- */

function flagged(slug: string): string { return `<div class="bs"><div class="bsx"><a href="https://some-site.com/manga/${slug}/" title="Work ${slug}"><div class="limit"><div class="ply"></div><span class="type ${slug === 'a' ? 'Manhwa' : slug === 'b' ? 'Manga' : 'Manhua'}"></span><span class="colored"><i class="fas fa-palette"></i> Color</span><img src="https://some-site.com/wp-content/uploads/${slug}-210x300.jpeg" class="ts-post-image" alt=""></div>
<div class="bigor"><div class="tt"> Work ${slug} </div><div class="adds"><div class="epxs">Chapter 31</div><div class="rt"><div class="numscore">9.0</div></div></div></div></a></div></div>` }
const FILTER = '<form class="filters" method="GET"><input type="radio" id="sort_by-update" name="order" value="update" checked=""><input type="radio" id="sort_by-popular" name="order" value="popular"></form>'

describe('a site with the theme MangaThemesia', () => {
  it('says the kind by a flag, and the newest chapter', async () => {
    const { items } = await reader(added({}), { '/manga/?page=1&order=update': FILTER + many(flagged) }).browse(1)
    // "Manga" is what is written on everything where nobody chose.
    expect(items.slice(0, 3).map((item) => [item.title, item.kind, item.latestChapter, item.latestAt])).toEqual([['Work a', 'manhwa', 'Chapter 31', undefined], ['Work b', undefined, 'Chapter 31', undefined], ['Work c', 'manhua', 'Chapter 31', undefined]])
  })
  it('words among the genres are no badges: a manga can be made of a light novel', async () => {
    const card = (slug: string): string => `<div class="card"><a href="/manga/${slug}/"><img src="/c/${slug}.jpg" alt="Work ${slug}"></a><h3><a href="/manga/${slug}/">Work ${slug}</a></h3><span class="kind">${slug === 'b' ? 'Light Novel' : 'Manhwa'}</span><span class="age">${slug === 'c' ? '+18' : '9.1'}</span><p class="genres"><span>Drama</span> · <span>Light Novel</span> · <span>Adult</span></p></div>`
    const { items } = await reader(added({}), { '/manga/?page=1&order=update': many(card) }).browse(1)
    expect(items.slice(0, 3).map((item) => [item.kind, item.adult, item.genres])).toEqual([['manhwa', undefined, ['Drama', 'Light Novel', 'Adult']], ['novel', undefined, ['Drama', 'Light Novel', 'Adult']], ['manhwa', true, ['Drama', 'Light Novel', 'Adult']]])
  })
  it('has the order by readers in its filter', async () => {
    const asked: string[] = []
    const pages = { '/manga/?page=1&order=update': FILTER + many(flagged), '/manga/?page=1&order=popular': [...letters].reverse().map(flagged).join('') }
    const { items } = await reader(added({}), pages, asked).mostRead()
    expect([items[0].title, items[0].kind, asked]).toEqual(['Work f', 'manhua', ['/manga/?page=1&order=update', '/manga/?page=1&order=popular']])
  })
  it('without such an order nothing more is asked', async () => {
    const asked: string[] = []
    expect((await reader(added({}), { '/manga/?page=1&order=update': many(flagged) }, asked).mostRead()).items).toEqual([])
    expect(asked).toHaveLength(1)
  })
})

/* ---------- sites with a list of their own kind ---------- */

describe('a site with its newest works under a heading, and a side column beside them', () => {
  const site = ready('copperline')
  const slide = (slug: string): string => `<div class="swiper-slide"><div class="entry-image"><a href="https://copperline.example/series/${slug}" class="box"><img class="best-img" src="https://cdn.copperline.example/images/${slug}.jpg" alt="Work ${slug}"></a></div><div class="entry-body"><h3 class="entry-title"><a href="https://copperline.example/series/${slug}">Work ${slug}</a></h3></div></div>`
  const row = (number: number, sold: boolean): string => `<li>${sold ? '<i class="fa fa-lock" style="color: #e4334c;"></i>' : ''}<a class="new" ${sold ? 'data-bs-toggle="modal" href="#"' : `href="https://copperline.example/series/x/${number}"`}>الفصل رقم\n ${number}\n</a></li>`
  const box = (slug: string): string => `<div class="box"><div class="uta"><div class="imgu"><a href="https://copperline.example/series/${slug}"><img src="https://cdn.copperline.example/images/thumbnail_${slug}.webp" alt="Work ${slug}"></a></div><div class="info"><a href="https://copperline.example/series/${slug}"><h3>Work ${slug}</h3></a><ul class="">${row(14, true)}${row(13, true)}${row(12, false)}</ul></div></div></div>`
  const start = `<section><div class="popular-manga"><div class="head"><h3><span>الاكثر مشاهدة</span></h3></div>${['famous-one', 'famous-two'].map(slide).join('')}</div>
    <div class="last-chapter"><div class="head"><h1><span>اخر الفصول</span></h1></div>${many(box)}</div>
    <div class="col-md-3 col-12 sideBar"><div class="card-header">ترشيحات عشوائية</div>${['chance-one', 'chance-two', 'chance-three'].map(slide).join('')}</div></section>`

  it('shows what came out last without the works its side column draws by lot', async () => {
    const { items } = await reader(site, { '/': start }).browse(1)
    expect(items.map((item) => item.title)).toEqual(letters.map((slug) => `Work ${slug}`))
    // 14 and 13 are still sold.
    expect(items[0]).toMatchObject({ latestChapter: 'Chapter 12', thumbnail: 'https://cdn.copperline.example/images/a.webp' })
  })
  it('has what is viewed most on the same page: it is not asked for again', async () => {
    const asked: string[] = []
    const connector = reader(site, { '/': start }, asked)
    await connector.browse(1)
    expect((await connector.mostRead()).items.map((item) => item.title)).toEqual(['Work famous-one', 'Work famous-two'])
    expect(asked).toEqual(['/'])
    expect((await reader(site, { '/': start }).mostRead()).items).toHaveLength(2)
  })
  it('its catalog says what a work is', async () => {
    const card = (slug: string): string => `<div class="bs"><div class="bsx"><a href="https://copperline.example/series/${slug}" title="Work ${slug}"><div class="limit"><div class="ply"></div><span class="status">مستمر</span><span class="type">${{ a: 'مانها صيني', b: 'مانهوا كورية', c: 'مانجا ياباني', d: 'ويب تون انجليزية' }[slug] ?? 'عربي'}</span><img src="https://cdn.copperline.example/images/${slug}.png" alt="Work ${slug}"></div><div class="bigor"><div class="tt"> Work ${slug} </div></div></a></div></div>`
    const { items } = await reader(site, { '/series/?page=1&order=update': many(card) }).browse(2)
    expect(items.map((item) => item.kind)).toEqual(['manhua', 'manhwa', 'manga', 'manhwa', undefined, undefined])
  })
})

describe('a site that names chapters only on its start page', () => {
  const site = ready('heather-scans')
  const chapter = (slug: string, number: number, time: string, sold = false): string => `<a href="https://heather-scans.example/${slug}-chapter-${number}/" class="legend-ch-link ${sold ? 'locked-chapter' : ''}"><span class="ch-txt">${sold ? '<i class="fas fa-lock"></i>' : ''} فصل ${number} </span><span class="ch-time">${time}</span></a>`
  const card = (slug: string): string => `<article class="legend-card"><a href="https://heather-scans.example/manga/${slug}/" class="legend-poster"><img src="https://heather-scans.example/wp-content/uploads/${slug}-771x1024.webp" alt="Work ${slug}"><div class="legend-rating"><i class="fas fa-star"></i> 9.0 </div><div class="legend-ribbon ongoing"><span>مستمر</span></div></a>
    <div class="legend-content"><h3 class="legend-title"><a href="https://heather-scans.example/manga/${slug}/">Work ${slug}</a></h3><div class="legend-chapters">${slug === 'a' ? chapter(slug, 360, '33 دقيقة', true) + chapter(slug, 359, '2 ساعة', true) : ''}${chapter(slug, 358, '1 يوم')}</div></div></article>`
  const hot = '<div class="hot-card" data-rank="1"><a href="https://heather-scans.example/manga/hot/" class="hot-poster"><div style="background-image: url(\'https://heather-scans.example/wp-content/uploads/hot.webp\');"></div></a><h3 class="hot-title"><a href="https://heather-scans.example/manga/hot/">Hot</a></h3></div>'
  const start = `<h2 class="hot-heading">الأكثر شيوعاً اليوم</h2>${hot}<div class="postbody"><h2 class="sec-title"><span><i class="fas fa-clock"></i></span> آخر التحديثات </h2><div class="magma-grid">${many(card)}</div></div>`

  it('has chapters and times on its start page, and the further pages of the same works in its list', async () => {
    const asked: string[] = []
    const plain = (slug: string): string => `<div class="manga-card-v"><a href="https://heather-scans.example/manga/${slug}/"><img src="https://heather-scans.example/wp-content/uploads/${slug}.webp" alt=""></a><h3 class="card-v-title"><a href="https://heather-scans.example/manga/${slug}/">Work ${slug}</a></h3></div>`
    const connector = reader(site, { '/': start, '/manga/?page=2&order=update': many(plain), '/manga/?page=1&order=update': many(plain) }, asked)
    const { items, hasMore } = await connector.browse(1)
    expect(items.map((item) => item.title)).toEqual(letters.map((slug) => `Work ${slug}`))
    // 360 came half an hour ago and is still sold: the newest one to read is 358. The others can open at any time.
    expect(items[0]).toMatchObject({ latestChapter: 'Chapter 358', latestAt: ago(24) })
    expect([items[0].latestBy, items[1].latestAt, items[1].latestBy]).toEqual([NOW, ago(24), ago(12)])
    expect(hasMore).toBe(true)
    await connector.browse(2)
    expect(asked).toEqual(['/', '/manga/?page=2&order=update'])
    // The words over the list are gone one day.
    expect((await reader(site, { '/': start.replace('آخر التحديثات', 'جديد'), '/manga/?page=1&order=update': many(plain) }).browse(1)).items).toHaveLength(6)
  })
})

describe('a site with a page of its own for the newest', () => {
  const newest = (slug: string, index = letters.indexOf(slug)): string => `<article class="manga-card"><div class="manga-poster-wrap"><a href="/manga/${slug}" style="display: block;"><img src="/storage/covers/${slug}.webp" alt="Work ${slug}" title="Work ${slug}" class="manga-poster"></a><span class="manga-rating-badge">★ 6.4</span><span class="badge badge-type-manga manga-type-badge">مانجا</span></div>
    <div class="manga-card-body"><h3 class="manga-title"><a href="/manga/${slug}">Work ${slug}</a></h3><div class="manga-card-separator"></div><div class="manga-card-footer"><span style="font-weight: bold;">📖 ${420 + index}</span><span style="font-size: 0.75rem;">${94 + index} يوم</span></div></div></article>`

  it('says on its page of the newest which chapter came last, and how many days ago', async () => {
    const asked: string[] = []
    const { items, hasMore } = await reader(ready('thistle'), { '/latest?page=1': `<h1>آخر التحديثات</h1>${many(newest)}<a href="?page=1">1</a><a href="?page=2">2</a>` }, asked).browse(1)
    expect(items.slice(0, 2).map((item) => [item.title, item.latestChapter, item.latestAt])).toEqual([['Work a', 'Chapter 420', ago(94 * 24)], ['Work b', 'Chapter 421', ago(95 * 24)]])
    expect([hasMore, asked]).toEqual([true, ['/latest?page=1']])
  })
  it('writes "manga" on everything: only its other words count', async () => {
    const card = (slug: string): string => `<article class="manga-card"><div class="manga-poster-wrap"><a href="/manga/${slug}"><img src="/storage/covers/${slug}.webp" alt="Work ${slug}" title="Work ${slug}" class="manga-poster"></a><span class="badge badge-type-manga manga-type-badge">${{ a: 'مانهوا', b: 'مانها' }[slug] ?? 'مانجا'}</span><span class="manga-rating-badge">★ 8.7</span></div>
      <div class="manga-card-body"><h2 class="manga-title"><a href="/manga/${slug}">Work ${slug}</a></h2><span class="latest-chapter-pill"><span>فصول: 374</span><span class="chapter-time">مانجا</span></span></div></article>`
    const { items } = await reader(ready('thistle'), { '/manga/?page=1&sort=popular': many(card) }).mostRead()
    // It says how many chapters there are, and not which is the last.
    expect(items.map((item) => [item.kind, item.latestChapter]).slice(0, 3)).toEqual([['manhwa', null], ['manhua', null], [undefined, null]])
  })
})

describe('a site with one kind of works', () => {
  it('has nothing but manga, with the exact time of every chapter', async () => {
    const card = (slug: string, index = letters.indexOf(slug)): string => `<div><a href="/chapters/${index}-10003000/work-${slug}-chapter-3" class="relative block"><figure><img data-src="https://cdn.test/i/${index}.jpeg" alt="Work ${slug} Chapter 3"></figure></a><div class="px-1"><a href="/chapters/${index}-10003000/work-${slug}-chapter-3"><div class="mt-3 text-lg">#3</div></a><a href="/manga/${index}/work-${slug}" class="mt-1.5"><div class="line-clamp-2 text-sm">Work ${slug}</div><div class="line-clamp-2 text-xs mt-1">Other ${slug}</div></a><div class="mt-1.5 text-xs"><time-ago datetime="2026-12-25T16:33:40Z" >2026-12-25</time-ago></div></div></div>`
    const { items } = await reader(ready('marble'), { '/chapters': `<div class="grid">${many(card)}</div>` }).browse(1)
    expect(items[1]).toEqual({ sourceId: 'custom:marble.example', url: 'https://marble.example/manga/1/work-b', title: 'Work b', thumbnail: 'https://cdn.test/i/1.jpeg', latestChapter: 'Chapter 3', latestAt: Date.parse('2026-12-25T16:33:40Z'), kind: 'manga', names: ['Other b'] })
  })
})

describe('a site that shows sold chapters with coins', () => {
  const site = ready('saffron')
  const row = (slug: string, number: number, time: string, sold: boolean): string => `<a href="https://saffron.example/${slug}-chapter-${number}/"><div class="adds"><div class="epxs">Chapter ${number}</div>${sold ? '<i class="fas fa-coins" style="color: gold;"></i>' : ''}<div class="epxdate">${time}</div></div></a>`
  const card = (slug: string, chapters: string, kind = 'MANHWA'): string => `<div class="saffron-card-shell"><div class="bs styletere"><div class="bsx"><a href="https://saffron.example/comics/${slug}/" title="Work ${slug}"><div class="limit"><span class="colored saffron-format">${kind}</span><img src="https://saffron.example/wp-content/uploads/${slug}-768x1152.webp" alt="Work ${slug}"></div>
    <div class="bigor"><div class="info"><a href="https://saffron.example/comics/${slug}/" title="Work ${slug}"><div class="tt">Work ${slug}</div></a><div class="status"><i>Ongoing</i></div></div><div class="chapter-list">${chapters}<a href="https://saffron.example/comics/${slug}/"><div class="adds all">All Chapters</div></a></div></div></a></div></div></div>`
  const newest = `<h2>Popular Today</h2><h2>Latest Comics</h2><div id="manga-posts">${card('a', row('a', 43, 'NEW', true) + row('a', 42, '1 week', true) + row('a', 41, '2 weeks', false))}${card('b', row('b', 64, 'NEW', true) + row('b', 63, '1 week', true))}${card('c', row('c', 9, '3 days', false))}${card('d', '')}${card('e', '')}${card('n', row('n', 5, '1 day', false), 'NOVEL')}</div><h2>Latest Novels</h2>${card('x', '')}`

  it('names the newest chapter that is open: the ones with coins beside them are sold', async () => {
    // Of "Work b" it only names sold ones: what can be read there is older than the week-old one.
    const { items } = await reader(site, { '/': newest }).browse(1)
    expect(items.map((item) => [item.title, item.latestChapter, item.latestAt, item.latestBy])).toEqual([
      ['Work a', 'Chapter 41', ago(14 * 24), NOW], ['Work b', null, ago(7 * 24), NOW], ['Work c', 'Chapter 9', ago(3 * 24), ago(2.5 * 24)], ['Work d', null, undefined, undefined], ['Work e', null, undefined, undefined]
    ])
  })
})

describe('a site that lists its works by name', () => {
  it('writes genres in a line that is called nothing', async () => {
    const card = (slug: string): string => `<div class="col-sm-4"><div class="chapter-container"><div class="chapter-image"><a href="https://www.alder.example/manga/${slug}" class="thumbnail"><img src='https://www.alder.example/uploads/manga/${slug}/cover/cover_250x350.jpg' alt='Work ${slug}'></a></div>
      <div class="chapter-content"><h5 class="media-heading"><a href="https://www.alder.example/manga/${slug}" class="chart-title"><strong>Work ${slug}</strong></a></h5><span>3.92</span><div><i class="fa fa-eye"></i> 301,334</div>
      <div style="overflow: hidden;"> ${slug === 'b' ? 'سلاح, سفينة' : 'أكشن, وان شوت, حياة مدرسية'} </div><div><a href="https://www.alder.example/manga/${slug}/44">#44 باب, نافذة</a></div></div></div></div>`
    const { items } = await reader(ready('alder'), { '/manga-list?page=1': many(card) }).browse(1)
    expect(items.slice(0, 2).map((item) => [item.latestChapter, item.genres, item.latestAt])).toEqual([['Chapter 44', ['أكشن', 'وان شوت', 'حياة مدرسية'], undefined], ['Chapter 44', undefined, undefined]])
  })
})

describe('a site with a badge for the kind on every card', () => {
  it('says on every card what a work is, and has the time of three chapters', async () => {
    const kinds: Record<string, string> = { a: 'مانجا', b: 'مانهوا', c: 'مانها', d: 'كوميك' }
    const row = (slug: string, number: number, time: string): string => `<li><a href="/manga/${slug}/chapter/${number}"><span>الفصل<!-- --> <!-- -->${number}</span><span><span>${time}</span></span></a></li>`
    const card = (slug: string): string => `<div class="unit"><div class="inner"><a class="poster" href="/manga/${slug}"><img src="https://cdn.granite.example/manga/${slug}/cover.webp?ver=1" alt="Work ${slug}"></a><div class="info"><div><span class="type">${kinds[slug] ?? 'مانجا'}</span></div><a href="/manga/${slug}">Work ${slug}</a><ul class="content">${row(slug, 12, 'منذ يومان')}${row(slug, 11, 'منذ شهران')}</ul></div></div></div>`
    const { items } = await reader(ready('granite'), { '/browse?page=1': many(card) }).browse(1)
    expect(items.slice(0, 4).map((item) => [item.kind, item.latestChapter, item.latestAt])).toEqual(['manga', 'manhwa', 'manhua', 'comic'].map((kind) => [kind, 'Chapter 12', ago(48)]))
  })
})

describe('a site whose page with all works has no pictures', () => {
  const names = letters.map((slug) => `<li><a href="https://www.alder.example/manga/work-${slug}" class="alpha-link"><h6>Work ${slug}</h6></a></li>`).join('')
  it('is searched by that page, and the covers lie where the site keeps them', async () => {
    const { items } = await reader(ready('alder'), { '/all-names': `<ul>${names}</ul>` }).search('work b')
    expect(items).toEqual([{ sourceId: 'custom:alder.example', url: 'https://www.alder.example/manga/work-b', title: 'Work b', thumbnail: 'https://www.alder.example/uploads/manga/work-b/cover/cover_250x350.jpg', latestChapter: null }])
  })
  it('or as its lists have shown them', async () => {
    const card = (slug: string): string => `<div class="card"><a href="https://www.quiet-grove.example/story/work-${slug}/"><img src="/c/${slug}.jpg" alt=""></a><h3><a href="https://www.quiet-grove.example/story/work-${slug}/">Work ${slug}</a></h3></div>`
    const connector = reader(ready('quiet-grove'), { '/': ['a', 'b', 'c', 'd', 'e'].map(card).join(''), '/novels/': names.replace(/www.alder.example\/manga\/(work-\w)/g, 'www.quiet-grove.example/story/$1/') })
    await connector.browse(1)
    expect([(await connector.search('work a')).items[0].thumbnail, (await connector.search('work f')).items[0].thumbnail]).toEqual(['https://www.quiet-grove.example/c/a.jpg', null])
  })
})

describe('a site that prints how often a work was read, and has no order by it', () => {
  it('names what is read most out of all pages of its list', async () => {
    const card = (slug: string, views: string): string => `<div class="col-sm-4"><div class="chapter-image"><a href="https://www.alder.example/manga/${slug}"><img src="/uploads/manga/${slug}/cover/cover_250x350.jpg" alt="Work ${slug}"></a></div><div><h5><a href="https://www.alder.example/manga/${slug}"><strong>Work ${slug}</strong></a></h5><div><i class="fa fa-eye"></i> ${views} </div></div></div>`
    const asked: string[] = []
    const pages = { '/manga-list?page=1': card('a', '71,804') + card('b', '1.2M') + card('c', '903'), '/manga-list?page=2': card('d', '55K') + card('e', '2301334') + card('f', '-'), '/manga-list?page=3': '<p>لا يوجد</p>' }
    const { items } = await reader(ready('alder'), pages, asked).mostRead()
    expect(items.map((item) => item.title)).toEqual(['Work e', 'Work b', 'Work a', 'Work d', 'Work c'])
    expect(items[0]).not.toHaveProperty('views')
    expect(asked).toEqual(['/manga-list?page=1', '/manga-list?page=2', '/manga-list?page=3'])
  })
})

describe('a site of novels', () => {
  it('names the day of a chapter without its year: the last one there was', async () => {
    const card = (slug: string): string => `<li class="card"><div class="card__main"><a href='https://www.quiet-grove.example/story/work-${slug}/' class='card__image'><img src="https://www.quiet-grove.example/wp-content/uploads/${slug}-133x200.jpg" alt="Work ${slug} Cover"></a><h3><a href="https://www.quiet-grove.example/story/work-${slug}/">Work ${slug}</a></h3>
      <ol class="cell-list"><li><div><a href="https://www.quiet-grove.example/story/work-${slug}/work-${slug}-chapter-12-the-gate/">Chapter 12, The Gate</a></div><div class="card__right"><span class="date">${slug === 'b' ? 'Dec 31' : 'Dec 24'}</span></div></li></ol></div></li>`
    const { items } = await reader(ready('quiet-grove'), { '/': many(card) }).browse(1)
    expect(items[0]).toMatchObject({ latestChapter: 'Chapter 12', kind: 'novel', latestAt: new Date(2026, 11, 24, 12).getTime(), thumbnail: 'https://www.quiet-grove.example/wp-content/uploads/a.jpg' })
    expect(items[1].latestAt).toBe(new Date(2025, 11, 31, 12).getTime())
  })
})

describe('a site made with Next.js', () => {
  const card = (index: number): string => `<div class="card"><a title="Work ${index}" href="/series/${index}"><img alt="Work ${index}" src="/_next/image?url=%2Fseries%2F${index}.png&amp;w=640&amp;q=75"><span class="badge">Manga</span></a><h3><a href="/series/${index}">Work ${index}</a></h3><a href="/series/${index}/b912cf60a5bbafcf">Chapter 88</a><span>a few seconds ago</span></div>`
  const work = (index: number) => ({ series_id: index, title: `Work ${index}`, type: ['Manhwa', 'Manhua', 'Russian', 'Manga'][index - 1], country: ['KR', 'CN', 'XX', 'JP'][index - 1], categories: ['Action', 'Harem'], popularityRank: 5 - index, chapters: [{ chapter_id: 1, chapter: '88.50', release_date: 1798215839 }, { chapter_id: 2, chapter: '87.00', release_date: 1798215762 }] })
  const page = (list: object[], name: string): string => `${[1, 2, 3, 4].map(card).join('')}<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { [name]: list } }, page: '/x' })}</script>`
  const works = [1, 2, 3, 4].map(work)

  it('is read out of the data of its page: the cards say "a few seconds ago" for hours', async () => {
    // A novel can have the number of another work.
    const { items } = await reader(ready('breeze'), { '/latest': page([{ novel_id: 1, title: 'Work 1', type: 'Web Novel', categories: ['Drama'], chapters: [] }, ...works], 'allSeries') }).browse(1)
    expect(items.map((item) => item.kind)).toEqual(['manhwa', 'manhua', 'comic', 'manga'])
    expect(items[0]).toMatchObject({ latestChapter: 'Chapter 88.5', latestAt: 1798215839_000, genres: ['Action', 'Harem'] })
    expect(items[0].latestBy).toBeUndefined()
  })
  it('is asked once for a page that has all of its works', async () => {
    const asked: string[] = []
    const all = Array.from({ length: 90 }, (_, index) => card(index + 1)).join('')
    const connector = reader(ready('breeze'), { '/latest': all }, asked)
    const parts = [await connector.browse(1), await connector.browse(2), await connector.browse(3)]
    expect(parts.map((part) => [part.items.length, part.items[0].title, part.hasMore])).toEqual([[40, 'Work 1', true], [40, 'Work 41', true], [10, 'Work 81', false]])
    expect(asked).toEqual(['/latest'])
    await connector.browse(1)
    expect(asked).toHaveLength(2)
  })
  it('has the rank of every work on one page', async () => {
    const { items } = await reader(ready('breeze'), { '/browse': page(works.map(({ chapters: _, ...rest }) => rest), 'series') }).mostRead()
    expect(items.map((item) => item.title)).toEqual(['Work 4', 'Work 3', 'Work 2', 'Work 1'])
  })
  it('takes no word for a kind that is none', () => {
    const says = readPageData(page([{ id: 1, title: 'A', type: 'Series', genres: [{ name: 'Drama' }] }, { slug: 'b c', title: 'B', type: 'Comic' }, { id: 3, title: 'C', chapters: [] }], 'series'), NOW)!
    expect([says('https://a.com/w/1', 'A'), says('https://a.com/w/b%20c', 'B'), says('https://a.com/w/3', 'C'), says('https://a.com/w/2', 'A')]).toEqual([{ genres: ['Drama'] }, { kind: 'comic' }, {}, undefined])
  })
  it('is read from its cards when the data is gone or broken', async () => {
    for (const html of [page([], 'allSeries'), page(works, 'allSeries').replace('{"props"', '{props')]) {
      const { items } = await reader(ready('breeze'), { '/latest': html }).browse(1)
      expect([items.length, items[0].latestChapter, items[0].kind]).toEqual([4, 'Chapter 88', undefined])
    }
  })
})

describe('the addresses and parts of lists', () => {
  it('the first page of a WordPress list has no number', () => {
    expect([pageAddress('/page/{n}/?s=', 1), pageAddress('/page/{n}/?s=', 3), pageAddress('/manga/?page={n}', 1), pageAddress('/browse', 1)]).toEqual(['/?s=', '/page/3/?s=', '/manga/?page=1', '/browse'])
  })
  it('a part ends where the next one begins, and not at the names of its works', () => {
    const html = '<h2>Popular</h2><h2><a href="/w/1">One</a></h2><h3><a href="/w/2">Two</a></h3><h2>Latest</h2><h3>Three</h3>'
    expect([partUnder(html, 'Popular'), partUnder(html, 'Latest'), partUnder(html, 'Gone')]).toEqual(['Popular</h2><h2><a href="/w/1">One</a></h2><h3><a href="/w/2">Two</a></h3>', 'Latest</h2><h3>Three</h3>', ''])
  })
  it('an order by readers is found in links and in filters, and not in those of a search', () => {
    const at = 'https://a.com/manga/?page=1'
    expect(mostReadOn('<a href="/manga/?m_orderby=views">Most Views</a><a href="/manga/?m_orderby=trending">Trending</a><a href="/manga/?m_orderby=rating">Rating</a>', at)).toEqual(['https://a.com/manga/?m_orderby=trending', 'https://a.com/manga/?m_orderby=views'])
    expect(mostReadOn('<select name="sort"><option value="latest">New</option><option value="popular">Popular</option></select>', at)).toEqual(['https://a.com/manga/?page=1&sort=popular'])
    expect(mostReadOn('<a href="/?s=&m_orderby=trending">Trending</a><a href="https://b.com/?sort=popular">x</a><select name="type"><option value="popular">x</option></select>', at)).toEqual([])
  })
})

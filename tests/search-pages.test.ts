/** A search on one site goes on after its first page, however the site says that there is more. */
import { describe, expect, it } from 'vitest'
import type { SourceConnector, SourceFetcher } from '../src/main/sources/base'
import { furtherSearchPage, listGoesOn } from '../src/main/sources/search-pages'
import { SourceService } from '../src/main/sources/service'
import { madeUpSite, THEME } from './made-up-site'

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)

describe('the next page of a search', () => {
  const link = (href: string, text = '›'): string => `<a href="${href}">${text}</a>`
  it.each([
    ['a link of WordPress', 'https://a.com/?s=the&post_type=wp-manga', link('https://a.com/page/2/?s=the&#038;post_type=wp-manga', 'Older Posts'), 2, 'https://a.com/page/2/?s=the&post_type=wp-manga'],
    ['with links to pages far away', 'https://a.com/page/2/?s=the', link('https://a.com/?s=the', '1') + link('https://a.com/page/26/?s=the', '26') + link('https://a.com/page/3/?s=the', '3'), 3, 'https://a.com/page/3/?s=the'],
    ['a number in the address', 'https://a.com/search?keyword=the', link('https://a.com/search?keyword=the&amp;page=2'), 2, 'https://a.com/search?keyword=the&page=2'],
    ['with fields nobody asked for', 'https://a.com/search?q=love', link('/search?q=love&amp;status=&amp;type=&amp;page=2', 'Next'), 2, 'https://a.com/search?q=love&status=&type=&page=2'],
    ['in Arabic letters', 'https://a.com/?s=%D9%88%D9%86+%D8%A8%D9%8A%D8%B3', link('https://a.com/page/2/?s=%D9%88%D9%86%20%D8%A8%D9%8A%D8%B3'), 2, 'https://a.com/page/2/?s=%D9%88%D9%86%20%D8%A8%D9%8A%D8%B3'],
    ['words in the path', 'https://a.com/search/one%20piece', link('https://a.com/search/one%20piece/page/2/'), 2, 'https://a.com/search/one%20piece/page/2/'],
    ['a button of the theme, and no address', 'https://a.com/?s=love&post_type=wp-manga', '<nav class="navigation-ajax"><a href="javascript:void(0)" id="navigation-ajax" class="btn btn-default load-ajax">LOAD MORE</a></nav>', 2, 'https://a.com/page/2/?s=love&post_type=wp-manga'],
    ['and from there to the third', 'https://a.com/page/2/?s=love&post_type=wp-manga', '<nav class="navigation-ajax"><a href="javascript:void(0)" class="load-ajax">LOAD MORE</a></nav>', 3, 'https://a.com/page/3/?s=love&post_type=wp-manga'],
    ['a site that shows its best twenty-five and no more', 'https://a.com/manga?q=love', '<a href="/manga?genre=action">Action</a>', 2, null],
    ['pages of something else', 'https://a.com/?s=love', link('https://a.com/manga/page/2/') + link('https://a.com/?s=hate&paged=2') + link('https://b.com/page/2/?s=love'), 2, null],
    ['a stylesheet that knows the button', 'https://a.com/?s=love', '<style>.navigation-ajax .load-ajax{color:red}</style>', 2, null]
  ])('%s', (_site, here, html, page, next) => expect(furtherSearchPage(`<body>${html}</body>`, here, page)).toBe(next))
})

describe('a list goes on', () => {
  const HERE = 'https://paper-moon.example/latest/2'
  it.each<[string, string, number, boolean]>([
    ['where its pager says so', '<body><a href="/latest/page/3/">3</a></body>'.replace('/latest/', '/latest/2/'), 3, true],
    ['behind a button that loads the next works', '<body><button hx-get="/latest/2">More</button></body>', 3, true],
    ['when a piece of a page is full', '<article><a href="/works/a">A</a></article>', 12, true],
    ['not when such a piece has few works', '<article><a href="/works/a">A</a></article>', 3, false],
    ['not on a whole page without any of these', '<!doctype html><html><body><a href="/works/a">A</a></body></html>', 12, false]
  ])('%s', (_name, html, count, goesOn) => expect(listGoesOn(html, HERE, 2, count)).toBe(goesOn))
})

/** A site that answers with so many works in all; what it was asked for is written down. */
interface World { connector: SourceConnector; asked: string[] }
const world = (make: (fetch: SourceFetcher) => SourceConnector, answer: (url: URL) => string | null): World => {
  const asked: string[] = []
  return { asked, connector: make(async (url) => { asked.push(url); const body = answer(new URL(url)); return body === null ? new Response('gone', { status: 404 }) : new Response(body) }) }
}
const pageIn = (url: URL): number => Number(/\/page\/(\d+)\//.exec(url.pathname)?.[1] ?? url.searchParams.get('page') ?? 1)
const rows = (page: number, size: number, total: number): number[] => range((page - 1) * size + 1, Math.min(total, page * size))

describe('further pages of a search', () => {
  const TOTAL = 47
  const worlds: [string, () => World][] = [
    ['a site with the usual theme', () => world((fetch) => madeUpSite('hazelwood.example', THEME, fetch), (url) => {
      const page = pageIn(url)
      return rows(page, 20, TOTAL).map((n) => `<div class="post-title"><h3><a href="https://hazelwood.example/manga/road-${n}/">Road ${n}</a></h3></div>`).join('') + (page * 20 < TOTAL ? `<a href="https://hazelwood.example/page/${page + 1}/?s=road&#038;post_type=wp-manga">Older</a>` : '')
    })],
    ['one that counts its works', () => world((fetch) => madeUpSite('northwind.example', { works: 'series/#/*', search: '/find?text={q}&offset={0+32}' }, fetch), (url) => {
      const from = Number(url.searchParams.get('offset'))
      return range(from + 1, Math.min(TOTAL, from + 32)).map((n) => `<a href="/series/${n}/road-${n}">Road ${n}</a>`).join('')
    })],
    ['one that answers with data and says how many there are', () => world((fetch) => madeUpSite('lotus.example', { works: 'series/*', search: '/find?text={q}&page={n}' }, fetch), (url) =>
      JSON.stringify({ total: TOTAL, posts: rows(pageIn(url), 20, TOTAL).map((n) => ({ slug: `road-${n}`, title: `Road ${n}` })) }))],
    ['one that answers with data and says whether there is more', () => world((fetch) => madeUpSite('maple-club.example', { works: 'novel/*', search: '/find?text={q}&page={n}' }, fetch), (url) => {
      const page = pageIn(url)
      return JSON.stringify({ next: page * 24 < TOTAL ? 'https://maple-club.example/more' : null, results: rows(page, 24, TOTAL).map((n) => ({ slug: `road-${n}`, title: `Road ${n}` })) })
    })],
    ['one with links to its further pages', () => world((fetch) => madeUpSite('b.com', { search: '/search?q={q}' }, fetch), (url) => {
      const page = pageIn(url)
      return rows(page, 20, TOTAL).map((n) => `<a href="/manga/road-${n}/"><img src="/c/${n}.jpg" alt="Road ${n}"></a>`).join('') + (page * 20 < TOTAL ? `<a href="/search?q=road&amp;page=${page + 1}">Next</a>` : '')
    })],
    ['a site whose whole list is looked through', () => world((fetch) => madeUpSite('c.com', { index: '/browse' }, fetch), () =>
      range(1, 130).map((n) => `<a href="/manga/road-${n}/"><img src="/c/${n}.jpg" alt="Road ${n}"></a>`).join(''))]
  ]
  it.each(worlds)('%s', async (site, make) => {
    const { connector } = make()
    const total = site.startsWith('a site whose') ? 130 : TOTAL
    const found: string[] = []
    let more = true, page = 0
    while (more && page < 9) {
      const listing = await connector.search('road', undefined, ++page)
      expect(listing.page).toBe(page)
      found.push(...listing.items.map((item) => item.title))
      more = listing.hasMore
    }
    expect(found).toEqual(range(1, total).map((n) => `Road ${n}`))
    expect(page).toBeGreaterThan(1)
  })

  it('go on in the words the site knew', async () => {
    const { connector, asked } = world((fetch) => madeUpSite('maple-club.example', { works: 'novel/*', search: '/find?text={q}&page={n}' }, fetch), (url) =>
      JSON.stringify({ next: 'more', results: url.searchParams.get('text') === "Miller's Road" ? [] : [{ slug: `road-${pageIn(url)}`, title: 'The Miller’s Road' }] }))
    await connector.search('Miller’s Road')
    asked.length = 0
    expect((await connector.search('Miller’s Road', undefined, 2)).items[0].url).toMatch(/road-2$/)
    expect(asked.map((url) => new URL(url).searchParams.get('text'))).toEqual(['Miller Road'])
  })

  it('end without an error where the site has no such page', async () => {
    const site = world((fetch) => madeUpSite('b.com', { search: '/?s={q}' }, fetch), (url) =>
      (pageIn(url) > 1 ? null : `<a href="/manga/road-1/"><img src="/c.jpg" alt="Road 1"></a><nav><a class="load-ajax">LOAD MORE</a></nav>`))
    const service = new SourceService({ connectors: [site.connector] })
    expect(await service.search('custom:b.com', 'road')).toMatchObject({ ok: true, value: { hasMore: true } })
    expect(await service.search('custom:b.com', 'road', undefined, 2)).toEqual({ ok: true, value: { items: [], hasMore: false, page: 2 } })
    // A page nobody was told of is not asked for.
    site.asked.length = 0
    expect(await service.search('custom:b.com', 'other', undefined, 2)).toMatchObject({ ok: true, value: { items: [], hasMore: false } })
    expect(site.asked).toEqual([])
  })
})

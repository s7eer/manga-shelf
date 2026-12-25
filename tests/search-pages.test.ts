/** A search on one site goes on after its first page, on every site that has more: the marks are the ones the sites really use (December 2026). */
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { SourceConnector } from '../src/main/sources/base'
import { furtherSearchPage } from '../src/main/sources/search-pages'
import { SourceService } from '../src/main/sources/service'

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)

describe('the next page of a search', () => {
  const link = (href: string, text = '›'): string => `<a href="${href}">${text}</a>`
  it.each([
    ['with links to pages far away', 'https://a.com/page/2/?s=the', link('https://a.com/?s=the', '1') + link('https://a.com/page/26/?s=the', '26') + link('https://a.com/page/3/?s=the', '3'), 3, 'https://a.com/page/3/?s=the'],
    ['in Arabic letters', 'https://a.com/?s=%D9%88%D9%86+%D8%A8%D9%8A%D8%B3', link('https://a.com/page/2/?s=%D9%88%D9%86%20%D8%A8%D9%8A%D8%B3'), 2, 'https://a.com/page/2/?s=%D9%88%D9%86%20%D8%A8%D9%8A%D8%B3'],
    ['words in the path', 'https://a.com/search/one%20piece', link('https://a.com/search/one%20piece/page/2/'), 2, 'https://a.com/search/one%20piece/page/2/'],
    ['and from there to the third', 'https://a.com/page/2/?s=love&post_type=wp-manga', '<nav class="navigation-ajax"><a href="javascript:void(0)" class="load-ajax">LOAD MORE</a></nav>', 3, 'https://a.com/page/3/?s=love&post_type=wp-manga'],
    ['pages of something else', 'https://a.com/?s=love', link('https://a.com/manga/page/2/') + link('https://a.com/?s=hate&paged=2') + link('https://b.com/page/2/?s=love'), 2, null],
    ['a stylesheet that knows the button', 'https://a.com/?s=love', '<style>.navigation-ajax .load-ajax{color:red}</style>', 2, null]
  ])('%s', (_site, here, html, page, next) => expect(furtherSearchPage(`<body>${html}</body>`, here, page)).toBe(next))
})

/** A connector whose site answers with so many works in all; what it was asked for is written down. */
interface World { connector: SourceConnector; asked: string[] }
const world = (make: (fetch: (url: string) => Promise<Response>) => SourceConnector, answer: (url: URL) => string | null): World => {
  const asked: string[] = []
  return { asked, connector: make(async (url) => { asked.push(url); const body = answer(new URL(url)); return body === null ? new Response('gone', { status: 404 }) : new Response(body) }) }
}
const quick = { minIntervalMs: 0, maxRetries: 0, backoffMs: 0 }
const uuid = (number: number): string => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const pageIn = (url: URL): number => Number(/\/page\/(\d+)\//.exec(url.pathname)?.[1] ?? url.searchParams.get('page') ?? 1)
const rows = (page: number, size: number, total: number): number[] => range((page - 1) * size + 1, Math.min(total, page * size))

describe('further pages of a search on every site', () => {
  const TOTAL = 47
  const worlds: [string, () => World][] = [
      const page = pageIn(url)
    })],
      const from = Number(url.searchParams.get('offset'))
    })],
      const from = Number(url.searchParams.get('offset') ?? 0)
      return JSON.stringify({ result: 'ok', total: TOTAL, data: range(from + 1, Math.min(TOTAL, from + 20)).map((n) => ({ id: uuid(n), attributes: { title: { en: `Road ${n}` }, tags: [] }, relationships: [] })) })
    })],
      JSON.stringify({ totalCount: TOTAL, posts: rows(pageIn(url), 20, TOTAL).map((n) => ({ slug: `road-${n}`, postTitle: `Road ${n}` })) }))],
      const page = pageIn(url)
    })],
      const page = pageIn(url)
    })],
    ['an added site', () => world((fetch) => new AddedSiteConnector({ id: 'custom:b.com', name: 'B', baseUrl: 'https://b.com', language: 'en', recipe: { render: [], works: 'manga/*', list: null, search: '/search?q={q}' } }, { ...quick, fetch }), (url) => {
      const page = pageIn(url)
      return rows(page, 20, TOTAL).map((n) => `<a href="/manga/road-${n}/"><img src="/c/${n}.jpg" alt="Road ${n}"></a>`).join('') + (page * 20 < TOTAL ? `<a href="/search?q=road&amp;page=${page + 1}">Next</a>` : '')
    })],
    ['a site whose whole list is looked through', () => world((fetch) => new AddedSiteConnector({ id: 'custom:c.com', name: 'C', baseUrl: 'https://c.com', language: 'en', recipe: { render: [], works: 'manga/*', list: null, search: null, index: '/browse' } }, { ...quick, fetch }), () =>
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
      JSON.stringify({ next: 'more', results: url.searchParams.get('search') === "Miller's Road" ? [] : [{ slug: `road-${pageIn(url)}`, arabic: 'The Miller’s Road' }] }))
    await connector.search('Miller’s Road')
    asked.length = 0
    expect((await connector.search('Miller’s Road', undefined, 2)).items[0].url).toMatch(/road-2$/)
    expect(asked.map((url) => new URL(url).searchParams.get('search'))).toEqual(['Miller Road'])
  })

  it('end without an error where the site has no such page', async () => {
    const site = world((fetch) => new AddedSiteConnector({ id: 'custom:b.com', name: 'B', baseUrl: 'https://b.com', language: 'en', recipe: { render: [], works: 'manga/*', list: null, search: '/?s={q}' } }, { ...quick, fetch }), (url) =>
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

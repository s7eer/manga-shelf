/** A site is worked out from its address alone: also one that loads the parts of its pages, one with novels beside its comics, and one whose addresses change. No network. */
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { ClosedLists } from '../src/main/sources/closed-lists'
import { checkSite } from '../src/main/sources/detect-site'
import { clockOf, headingsOn, lastingAddress, namesMoments, popularOn, searchesOn, searchPageOn } from '../src/main/sources/learn-site'
import { jpeg } from './picture-bytes'

/* Every site and every name in here is made up. */

const HOME = 'https://paper-moon.example'
const NOW = Date.parse('2026-12-25T20:00:00Z')
const time = (hours: number): string => new Date(NOW - hours * 3_600_000).toISOString()
const upTo = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1)
const NAMES = ['Silver', 'Harbour', 'Lantern', 'Orchard', 'Granite', 'Whisper', 'Meadow', 'Thunder', 'Compass', 'Feather', 'Marble', 'Ribbon', 'Candle', 'Glacier', 'Timber', 'Velvet', 'Saffron', 'Beacon', 'Cobalt', 'Willow', 'Ember', 'Quartz', 'Pepper', 'Zephyr']
const nameOf = (n: number): string => `${NAMES[(n - 1) % NAMES.length]} Road ${'I'.repeat(Math.ceil(n / NAMES.length))}`

type Page = (url: URL) => string | null | undefined
async function check(page: Page, robots = '') {
  const asked: string[] = []
  const fetch = async (address: string): Promise<Response> => {
    const url = new URL(address)
    asked.push(url.pathname + url.search)
    if (/\.(?:jpg|png)$/.test(url.pathname)) return new Response(new Uint8Array(jpeg(900, 1300)), { headers: { 'content-type': 'image/jpeg' } })
    const body = url.pathname === '/robots.txt' ? robots : page(url)
    return typeof body === 'string' ? new Response(body, { headers: { 'content-type': 'text/html' } }) : new Response('<title>404</title>', { status: 404 })
  }
  const options = { fetch, minIntervalMs: 0, maxRetries: 0, backoffMs: 0, now: () => NOW }
  const found = await checkSite('paper-moon.example', { ...options, mayAsk: new ClosedLists(fetch).mayAsk })
  return { found, asked, recipe: found.site?.recipe, site: found.site && new AddedSiteConnector(found.site, options) }
}
const whole = (body: string, head = '', language = 'en'): string => `<!doctype html><html lang="${language}"><head><title>Paper Moon</title>${head}</head><body>${body}</body></html>`

describe('a site that loads the parts of its pages', () => {
  const id = (n: number): string => `01J76XYEV8D84PT66XXN4N${String(n).padStart(4, '0')}`
  const slug = (n: number): string => nameOf(n).replace(/ /g, '-')
  const card = (n: number, at = n): string => `<article><a href="/series/${id(n)}/${slug(n)}"><img src="/c/${n}.jpg" alt="${nameOf(n)} cover"></a><a href="/chapters/${id(1000 + n)}"><b>${nameOf(n)}</b><i></i><i></i><i></i><i></i><i></i><span>Chapter 12</span><time datetime="${time(at)}">x</time></a></article>`
  const row = (n: number): string => `<a href="/chapters/${id(n)}"><span>Chapter ${n}</span><time datetime="${time(300 - n)}">x</time></a>`
  const more = (page: number): string => `<button hx-get="${HOME}/latest/${page}" hx-swap="outerHTML">View more</button>`
  const page: Page = ({ pathname, searchParams }) => {
    const list = /^\/latest\/(\d)$/.exec(pathname)?.[1]
    if (list) return Number(list) > 3 ? '' : upTo(20).map((n) => card(n + (Number(list) - 1) * 20)).join('') + more(Number(list) + 1)
    if (pathname === '/') return whole(`<nav><a href="/search">Search</a><button hx-get="/hot?sort=monthly_views">Month</button></nav>${upTo(20).map((n) => card(n)).join('')}${more(2)}<form hx-post="/auth/login"><input type="email" name="email"></form>`)
    if (pathname === '/search') return whole('<form hx-get="/search/data"><input type="hidden" name="show" value="All of it"><input type="text" name="author" hidden><input type="search" name="text"></form>')
    if (pathname === '/search/data') { const words = searchParams.get('text')!.toLowerCase(); return searchParams.get('show') === 'All of it' ? upTo(60).filter((n) => nameOf(n).toLowerCase().includes(words)).map((n) => card(n)).join('') : null }
    if (pathname === '/hot') return upTo(12).reverse().map((n) => card(n)).join('')
    if (/^\/series\/[^/]+\/all$/.test(pathname)) return upTo(12).reverse().map(row).join('')
    if (pathname.startsWith('/series/')) return whole(`<h1>Work</h1><button hx-get="/comments/${pathname.split('/')[2]}?chapters=1">Comments</button>${row(12)}${row(11)}<button hx-get="/series/${pathname.split('/')[2]}/all" hx-target="#chapter-list">Show all chapters</button>`)
    if (/^\/chapters\/[^/]+\/images$/.test(pathname)) return searchParams.has('strip') ? upTo(8).map((n) => `<img src="https://cdn.elsewhere.example/${n}.jpg" alt="Page ${n}">`).join('') : null
    if (pathname.startsWith('/chapters/')) return whole(`<section id="pages"></section><script>htmx.ajax("GET", "${HOME}${pathname}/images?strip=True")</script>`)
    return null
  }

  it('is read with them', async () => {
    const { found, recipe, site } = await check(page)
    expect([found.ok, found.gaps, found.partly]).toEqual([true, false, undefined])
    expect(recipe).toEqual({
      render: [], works: 'series/#/*', list: '/latest/{n}', search: '/search/data?show=All+of+it&text={q}', popular: { at: '/hot?sort=monthly_views' }, chapters: { at: '/series/{2}/all' }, pages: '{url}/images?strip=True'
    })
    expect((await site!.details(`${HOME}/series/${id(3)}/${slug(3)}`)).chapters).toHaveLength(12)
    expect((await site!.mostRead()).items[0].title).toBe(nameOf(12))
    expect((await site!.browse(2)).items).toHaveLength(20)
  })
  it('is not asked where its robots.txt says no', async () => {
    const { found, asked, recipe } = await check(page, 'User-agent: *\nDisallow: /series/*/all\nDisallow: /hot\nDisallow: /search/data')
    expect([found.ok, recipe?.chapters, recipe?.popular, recipe?.search]).toEqual([true, undefined, undefined, null])
    expect(asked.filter((path) => /\/all$|^\/hot|^\/search\/data/.test(path))).toEqual([])
  })
})

describe('a site of novels whose addresses change', () => {
  const story = upTo(60).map((n) => `<p>كان الطريق طويلًا في تلك الليلة، ولم يكن أحد يعرف إلى أين ينتهي (${n}).</p>`).join('')
  const card = (n: number, rows = ''): string => `<article><a class="cover" href="/series/${n}-road/"><img src="/wp-content/c/${n}.jpg" alt="${nameOf(n)}"></a><h3><a href="/series/${n}-road/">${nameOf(n)}</a></h3>${rows}</article>`
  const code = 'x7q', other = 'z9k4'
  const row = (work: string, n: number): string => `<li data-id="${4000 + n}"><a href="/${code}${work}${other}-${4000 + n}/"><span class="row__number">${n}</span></a></li>`
  const page: Page = ({ pathname, searchParams }) => {
    const list = Number(/^\/series\/page\/(\d)\/$/.exec(pathname)?.[1] ?? 0)
    if (list) return list > 2 ? null : whole(upTo(20).map((n) => card(n + (list - 1) * 20)).join(''))
    if (searchParams.has('s')) return whole(upTo(40).filter((n) => nameOf(n).toLowerCase().includes(searchParams.get('s')!.toLowerCase())).map((n) => card(n)).join(''))
    if (/^\/\d{4}$/.test(searchParams.get('p') ?? '') || searchParams.has('p')) return whole(`<h1>الفصل</h1><div class="entry-content">${story}</div>`)
    if (pathname === '/') return whole(`<h2>روايات مختارة</h2>${upTo(6).map((n) => card(n)).join('')}<h2>التحديثات</h2>${upTo(12).map((n) => card(n, `<ul><li><a class="chapter-link" href="/${code}${n}-road${other}-${4000 + n}/">#${n}</a><time datetime="${time(n)}">x</time></li></ul>`)).join('')}<h2>الرائج هذا الأسبوع</h2>${[9, 8, 7, 6, 5, 4].map((n) => card(n)).join('')}`,
      `<script type="application/ld+json">{"@graph":[{"@type":"WebSite","potentialAction":{"@type":"SearchAction","target":{"@type":"EntryPoint","urlTemplate":"${HOME}/?s={search_term_string}"},"query-input":"required name=search_term_string"}}]}</script>`, 'ar')
    const work = /^\/series\/(\d+-road)\/$/.exec(pathname)?.[1]
    return work ? whole(`<h1>${work}</h1><ul>${upTo(9).reverse().map((n) => row(work, n)).join('')}</ul>`, '<link rel="stylesheet" href="/wp-content/themes/moon.css">') : null
  }
  it('is read at the addresses that stay, with its newest works and those that are read most', async () => {
    const { found, recipe, site } = await check(page)
    expect([found.problem, found.ok, found.novels, found.site?.language]).toEqual([undefined, true, true, 'ar'])
    expect(recipe).toEqual({
      render: [], works: 'series/*', list: '/series/page/{n}/?m_orderby=latest', search: '/?s={q}', novels: true, more: { at: '/', under: 'التحديثات', apart: true }, popular: { at: '/', under: 'الرائج هذا الأسبوع' }, chapters: { chapter: '/?p={@data-id}' }
    })
    expect((await site!.browse(1)).items.map(({ latestChapter }) => latestChapter)).toEqual(upTo(12).map((n) => `الفصل ${n}`))
    expect((await site!.browse(2)).items[0].title).toBe(nameOf(1))
    expect((await site!.details(`${HOME}/series/3-road/`)).chapters.slice(0, 2).map(({ url, title }) => [url, title])).toEqual([[`${HOME}/?p=4009`, 'الفصل 9'], [`${HOME}/?p=4008`, 'الفصل 8']])
  })
})

describe('a site of comics that has novels as well', () => {
  const isNovel = (n: number): boolean => n % 5 === 0
  const card = (n: number): string => `<div class="item"><a href="/works/w${n}"><img src="/c/${n}.jpg" alt="${nameOf(n)}"></a><span class="badge">${isNovel(n) ? 'Novel' : 'Manhwa'}</span><h3><a href="/works/w${n}">${nameOf(n)}</a></h3></div>`
  const make = (readable: boolean): Page => ({ pathname, searchParams }) => {
    if (pathname === '/') return whole(upTo(20).map(card).join(''))
    if (pathname === '/works' && searchParams.has('page')) return Number(searchParams.get('page')) > 2 ? null : whole(upTo(20).map((n) => card(n + (Number(searchParams.get('page')) - 1) * 20)).join(''))
    const [, work, chapter] = /^\/works\/w(\d+)(?:\/(\d+))?$/.exec(pathname) ?? []
    if (!work) return null
    if (!chapter) return whole(`<h1>${nameOf(Number(work))}</h1>${upTo(6).reverse().map((n) => `<a href="/works/w${work}/${n}">Chapter ${n}</a>`).join('')}`)
    if (!isNovel(Number(work))) return whole(`<h1>Chapter ${chapter}</h1>${upTo(9).map((n) => `<img src="/p/${work}/${chapter}/${n}.jpg">`).join('')}`)
    return whole(`<h1>Chapter ${chapter}</h1><article class="entry-content">${readable ? upTo(60).map((n) => `<p>The road was long that night, and nobody knew where it would end (${n}).</p>`).join('') : '<p>Read it in our app.</p>'}</article>`)
  }
  it('has both when its novels can be read here, and only its comics when not', async () => {
    const [both, comics] = [await check(make(true)), await check(make(false))]
    expect([both.recipe?.alsoNovels, both.recipe?.comicsOnly, comics.recipe?.alsoNovels, comics.recipe?.comicsOnly]).toEqual([true, undefined, undefined, true])
    expect((await both.site!.browse(1, 'novel')).items.map(({ title }) => title)).toEqual([5, 10, 15, 20].map(nameOf))
    expect((await comics.site!.browse(1)).items).toHaveLength(16)
  })
})

describe('what a page says of its site', () => {
  it('is where its search is: in the data for search engines, or in a form', () => {
    const data = (action: object): string => `<script type="application/ld+json">${JSON.stringify({ '@type': 'WebSite', potentialAction: action })}</script>`
    expect(searchesOn(data({ '@type': 'SearchAction', target: `${HOME}/find/?words={term}`, 'query-input': 'required name=term' }), HOME)).toEqual(['/find/?words={q}'])
    expect(searchesOn(`${data({ '@type': 'SearchAction', target: 'https://elsewhere.example/?s={q}' })}<script type="application/ld+json">{broken</script>`, HOME)).toEqual([])
    expect(searchesOn('<form method="post" action="/a"><input name="s"></form><form action="/b"><input type="email" name="mail"></form><form action="https://elsewhere.example/"><input name="q"></form><form action="/c?x=1"><input name="nick"><input type="hidden" name="type" value="work"><input name="q"></form>', HOME)).toEqual(['/c?x=1&type=work&q={q}'])
    expect(searchPageOn('<a href="/research">Research</a><a href="https://elsewhere.example/search">x</a><a href="/en/advanced-search">Search</a>', HOME)).toBe(`${HOME}/en/advanced-search`)
  })
  it('is what is read most, and what stands over its works', () => {
    expect(popularOn('<a href="/works?sort=total_views">All</a><a href="/works?sort=popular">Now</a><a href="/top-manga">Top</a><a href="/works/top">Top</a><a href="/works?sort=new">New</a><a href="https://elsewhere.example/popular">x</a>', HOME, 'works/*')).toEqual(['/works?sort=popular', '/works?sort=total_views', '/top-manga'])
    expect(headingsOn('<h2>Latest works</h2><h2>12 new today</h2><h3><a href="/works/a">Silver Road</a></h3><h3>Harbour</h3><img src="/h.jpg" alt="Harbour"><h2>Most read</h2><footer><h4>Links</h4></footer>', HOME, 'works/*')).toEqual({ all: ['Latest works'], popular: ['Most read'] })
  })
  it('is how its clock stands', () => {
    expect([clockOf('{"name":"x","gmt_offset":"3","timezone_string":""}'), clockOf('{"gmt_offset":-4}'), clockOf('{"gmt_offset":"5.5"}'), clockOf('{"gmt_offset":"99"}'), clockOf('<html>')]).toEqual(['+03:00', '-04:00', '+05:30', null, null])
    expect([namesMoments('<i>2026-12-25 20:26:56</i>'), namesMoments('<time datetime="2026-12-25T20:26:56+03:00">2026-12-25 20:26 +03:00</time>'), namesMoments('<i>2 hours ago</i>')]).toEqual([true, false, false])
  })
  it('is an address of a chapter that stays, only where the one it shows has signs of its own', () => {
    const rows = (address: (n: number) => string, attribute = 'data-id'): string => `<link href="/wp-content/x.css">${upTo(5).map((n) => `<li ${attribute}="${900 + n}"><a href="${address(n)}">Chapter ${n}</a></li>`).join('')}`
    const read = (address: (n: number) => string, html = rows(address)): string | null => lastingAddress(html, `${HOME}/series/silver-road/`, upTo(5).map((n) => HOME + address(n)))
    expect(read((n) => `/k4zsilver-roadq8-${900 + n}/`)).toBe('/?p={@data-id}')
    expect(read((n) => `/silver-road-chapter-${900 + n}/`)).toBeNull()
    expect(read((n) => `/k4zsilver-roadq8-${900 + n}/`, rows((n) => `/k4zsilver-roadq8-${900 + n}/`).replace('/wp-content/', '/files/'))).toBeNull()
  })
  it('is read in no time, however many headings it has, and only the first of them count', () => {
    const word = (n: number): string => [0, 1, 2, 3].map((i) => String.fromCharCode(97 + (Math.floor(n / 26 ** i) % 26))).join('')
    const html = 'x'.repeat(1_000_000) + Array.from({ length: 20_000 }, (_, i) => `<h2>${word(i)}</h2>`).join(''), start = process.cpuUsage(), { all, popular } = headingsOn(html, HOME, 'works/*')
    const { user, system } = process.cpuUsage(start)
    expect((user + system) / 1000).toBeLessThan(1500)
    expect([all.length > 0, all.length <= 40, all[0], popular]).toEqual([true, true, 'aaaa', []])
  })
})

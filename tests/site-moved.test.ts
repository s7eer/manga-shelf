/** A site that has left its address is no empty site: the app says where it leads now. */
import { describe, expect, it } from 'vitest'
import { downloadProblem } from '../src/main/source-downloads'
import { LookupError } from '../src/main/lookup'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { leadsTo } from '../src/main/sources/moved'
import { SourceService } from '../src/main/sources/service'

const menu = (host: string): string => ['', 'manga', 'news', 'team', 'rules', 'help'].map((name) => `<a href="${host}/${name}">x</a>`).join('')
const others = '<a href="https://discord.gg/x">Discord</a><a href="https://friends.com">a</a><a href="https://friends.com/2">b</a>'

describe('where the links of a page lead', () => {
  it.each([
    // Many links to the new address, more that lead nowhere, and one to a work at the old one.
    ['a site that has moved', `${menu('https://new.com')}<a href="https://new.com/manga/solo/">Solo</a>${menu('https://new.com')}${'<a href="#">menu</a>'.repeat(78)}<a href="https://old.com/manga/x">x</a>${others}`, 'https://new.com'],
    // Addresses run out and are sold: every link leads to a shop or a casino then, and nothing there is a work.
    ['an address that was sold', menu('https://casino.com').repeat(3), null],
    ['the same site under www.', menu('https://www.old.com'), null],
    ['a site that is where it was', menu('https://old.com') + others, null],
    ['with links that name no host', '<a href="/a">a</a>'.repeat(9) + others, null],
    ['a mirror that names its big sister in the menu', menu('https://new.com') + '<a href="/a">a</a>'.repeat(4), null],
    ['a page with hardly any links', '<a href="https://sedo.com/buy">This domain is for sale</a>', null],
    ['links to many places', [1, 2, 3, 4, 5, 6].map((n) => menu(`https://s${n}.com`)).join(''), null]
  ])('%s', (_name, html, place) => expect(leadsTo(html, 'https://old.com/', 'manga/*')).toBe(place))
  it('a work that only names its chapters is still known by its path', () => {
    const page = `${menu('https://new.com')}<a href="https://new.com/manga/solo/chapter-2/">2</a><a href="https://new.com/manga/solo/chapter-1/">1</a>`
    expect(leadsTo(page, 'https://old.com/manga/solo/', 'manga/*')).toBe('https://new.com')
    expect(leadsTo(page, 'https://old.com/', 'manga/*')).toBeNull()
  })
})

describe('a site that has moved', () => {
  const work = (host: string): string => `<a href="${host}/manga/solo/"><img src="/c.jpg" alt="Solo"></a>`
  const service = (answer: (path: string) => string) => new SourceService({ connectors: [new AddedSiteConnector(
    { id: 'custom:old.com', name: 'Old', baseUrl: 'https://old.com', language: 'en', recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}', search: '/?s={q}' } },
    { fetch: async (url) => new Response(answer(new URL(url).pathname)), minIntervalMs: 0, maxRetries: 0 }
  )] })

  it('says so for its list, its search, a work and a chapter', async () => {
    const site = service((path) => `${menu('https://new.com')}${path.includes('chapter') ? '<a href="https://new.com/manga/solo/">Solo</a><p>one moment</p>' : `<h1>Solo</h1>${work('https://new.com')}<a href="https://new.com/manga/solo/chapter-1/">Chapter 1</a>`}`)
    const moved = { ok: false, error: 'moved', movedTo: 'https://new.com', message: 'Its address leads to new.com now. Give it the new one in Sites: what you follow there stays.' }
    expect(await site.browse('custom:old.com', 1)).toEqual(moved)
    expect(await site.search('custom:old.com', 'solo')).toEqual(moved)
    expect(await site.details('custom:old.com', 'https://old.com/manga/solo/')).toEqual(moved)
    expect(await site.chapterPages('custom:old.com', 'https://old.com/manga/solo/chapter-1/')).toMatchObject({ ok: false, error: 'moved' })
  })
  it('goes on as before where the links name no host', async () => {
    const site = service(() => `<h1>Solo</h1>${work('')}<a href="/manga/solo/chapter-1/">Chapter 1</a>`)
    expect(await site.browse('custom:old.com', 1)).toMatchObject({ ok: true, value: { items: [{ title: 'Solo' }] } })
    expect(await site.details('custom:old.com', 'https://old.com/manga/solo/')).toMatchObject({ ok: true, value: { chapters: [{ number: 1 }] } })
  })
  it('is not one whose menu is at the address above it: what is there can be read, however little', async () => {
    // ar.old.com, and every other link on its pages leads to old.com.
    const page = (body: string): string => `<nav>${menu('https://old.com').repeat(8)}</nav>${body}`
    const site = new SourceService({ connectors: [new AddedSiteConnector(
      { id: 'custom:ar.old.com', name: 'Old', baseUrl: 'https://ar.old.com', language: 'ar', recipe: { render: [], works: 'manga/*', list: '/manga/?page={n}', search: '/?s={q}' } },
      { fetch: async (url) => new Response(page(/solo/.test(new URL(url).pathname) ? '<h1>Solo</h1><a href="/manga/solo/chapter-2/">Chapter 2</a><a href="/manga/solo/chapter-1/">Chapter 1</a>' : work(''))), minIntervalMs: 0, maxRetries: 0 }
    )] })
    expect(await site.search('custom:ar.old.com', 'solo')).toMatchObject({ ok: true, value: { items: [{ title: 'Solo' }] } })
    expect(await site.details('custom:ar.old.com', 'https://ar.old.com/manga/solo/')).toMatchObject({ ok: true, value: { chapters: [{ number: 2 }, { number: 1 }] } })
    // The last page of its catalog.
    expect(await site.browse('custom:ar.old.com', 7)).toMatchObject({ ok: true, value: { items: [{ title: 'Solo' }] } })
  })
  it('a search without a result is no move', async () => {
    expect(await service(() => `${menu('https://old.com')}<p>Nothing found</p>${others}`).search('custom:old.com', 'zzz')).toMatchObject({ ok: true, value: { items: [] } })
  })
  it('a download says it as well', () => expect(downloadProblem(new LookupError('moved', 'https://new.com'))).toBe('The site has another address now. Give it the new one in Sites.'))
})

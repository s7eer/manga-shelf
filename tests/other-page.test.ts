// An address that answers is not always the site any more: the domain ran out and is for sale, or the site was rebuilt.
// Its page was then a work without chapters called "This domain is for sale", and whoever followed it kept that name.
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { SourceService } from '../src/main/sources/service'
import type { SourceFetcher } from '../src/main/sources/base'
import type { SiteDefinition } from '../src/shared/sites'
import { madeUpSite, THEME } from './made-up-site'

const FOR_SALE = `<!doctype html><html><head><title>This domain is for sale</title><meta name="description" content="Buy it now."></head>
  <body><h1>This domain is for sale</h1><p>Buy it now.</p><a href="/offer">Make an offer</a><a href="/privacy">Privacy</a></body></html>`
/** A work that was announced: a cover and a name, and no chapter so far. */
const ANNOUNCED = '<html><head><title>Silver Road</title></head><body><div><img src="/covers/silver-road.png" alt="Silver Road"><h1>Silver Road</h1></div><ul></ul></body></html>'
const site: SiteDefinition = { id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: null, search: '/?s={q}' } }

function sites(html: string | ((url: string) => string)): SourceService {
  const fetch: SourceFetcher = async (url) => new Response(typeof html === 'string' ? html : html(url), { headers: { 'content-type': 'text/html; charset=utf-8' } })
  const options = { fetch, minIntervalMs: 0, backoffMs: 0, maxRetries: 0 }
  return new SourceService({ connectors: [madeUpSite('hazelwood.example', THEME, fetch, { id: 'hazelwood' }), new AddedSiteConnector(site, options)] })
}
const WORKS = [['hazelwood', 'https://hazelwood.example/manga/silver-road/'], [site.id, 'https://fake-site.com/comic/silver-road/']]

describe('another page at the address of a site', () => {
  it.each(WORKS)('is no work: %s', async (id, url) => {
    const answer = await sites(FOR_SALE).details(id, url)
    expect(answer).toMatchObject({ ok: false, error: 'other-page' })
    expect(answer.ok ? '' : answer.message).toMatch(/closed/)
  })
  it.each(WORKS)('and no empty list of works: %s', async (id) => {
    expect(await sites(FOR_SALE).browse(id, 1)).toMatchObject({ ok: false, error: 'other-page' })
    // A list that is longer than the site's own simply ends.
    expect(await sites(FOR_SALE).browse(id, 9)).toMatchObject({ ok: true })
    // Nothing found is an answer.
    expect(await sites(FOR_SALE).search(id, 'silver')).toMatchObject({ ok: true, value: { items: [] } })
  })
  it('is no work either when its cover is known from the list of the site', async () => {
    const [id, url] = WORKS[1]
    const list = ['silver', 'golden'].map((name) => `<div><a href="/comic/${name}-road/"><img src="/covers/${name}-road.png" alt="${name} road"></a><h3><a href="/comic/${name}-road/">${name} road</a></h3></div>`).join('')
    const service = sites((address) => (/\/comic\//.test(address) ? FOR_SALE : `<html><body>${list}</body></html>`))
    expect(await service.browse(id, 1)).toMatchObject({ ok: true, value: { items: [{ url, thumbnail: 'https://fake-site.com/covers/silver-road.png' }, {}] } })
    expect(await service.details(id, url)).toMatchObject({ ok: false, error: 'other-page' })
  })
  // A WordPress site without "…-chapter-7" sends its reader to the first page whose address begins like that.
  const chapter = (own: string | null, pages = 5) => `<html><head>${own ? `<link rel="canonical" href="${own}"><meta property="og:url" content="${own}">` : ''}</head><body><h1>Silver Road</h1><div id="readerarea">${Array.from({ length: pages }, (_, index) => `<img src="/scans/${index + 1}.jpg">`).join('')}</div></body></html>`
  const at = (path: string): string => `https://fake-site.com/${path}/`
  const pagesOf = async (html: string, path = 'silver-road-chapter-7') => { const answer = await sites(html).chapterPages(site.id, at(path)); return answer.ok ? answer.value.images.length : answer.error }
  it('another chapter at the address of one that is gone is not that chapter', async () => {
    expect(await pagesOf(chapter(at('silver-road-chapter-70')))).toBe('not-found')
    // Or the page of the work, with nothing but its cover.
    const work = ANNOUNCED.replace('<head>', `<head><link rel="canonical" href="${at('comic/silver-road')}">`)
    expect(await pagesOf(work, 'comic/silver-road/chapter-7')).toBe('not-found')
  })
  it.each([['no address', null], ['its own', at('silver-road-chapter-7')], ['its own, written otherwise', 'https://www.fake-site.com/Silver-Road-Chapter-7'], ['one that was uploaded once more', at('silver-road-chapter-7-2')], ['one with its name', at('silver-road-chapter-7-the-bridge')]])('a chapter whose page names %s is read', async (_which, own) => {
    expect(await pagesOf(chapter(own))).toBe(5)
  })
  it('so is one whose page names its work, also when it is one long picture', async () => {
    for (const pages of [5, 1]) expect(await pagesOf(chapter(at('comic/silver-road'), pages), 'comic/silver-road/chapter-7')).toBe(pages)
  })
  it('the same for the text of a novel', async () => {
    const novels = (own: string) => new SourceService({ connectors: [new AddedSiteConnector({ ...site, recipe: { ...site.recipe, novels: true } }, { fetch: async () => new Response(chapter(own, 0).replace('</h1>', `</h1><div class="text">${'<p>It was a quiet evening in the harbour, and nobody had seen the ferry come in.</p>'.repeat(12)}</div>`), { headers: { 'content-type': 'text/html' } }), minIntervalMs: 0, backoffMs: 0, maxRetries: 0 })] })
    expect(await novels(at('silver-road-chapter-7')).novelChapter(site.id, at('silver-road-chapter-7'))).toMatchObject({ ok: true })
    expect(await novels(at('silver-road-chapter-70')).novelChapter(site.id, at('silver-road-chapter-7'))).toMatchObject({ ok: false, error: 'not-found' })
  })
  it('a work without a chapter is still one', async () => {
    expect(await sites(ANNOUNCED).details(...(WORKS[1] as [string, string]))).toMatchObject({ ok: true, value: { title: 'Silver Road', chapters: [] } })
  })
})

// An address that answers is not always the site any more: the domain ran out and is for sale, or the site was rebuilt.
// Its page was then a work without chapters called "This domain is for sale", and whoever followed it kept that name.
import { describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { SourceService } from '../src/main/sources/service'
import type { SourceFetcher } from '../src/main/sources/base'
import type { SiteDefinition } from '../src/shared/sites'

const FOR_SALE = `<!doctype html><html><head><title>This domain is for sale</title><meta name="description" content="Buy it now."></head>
  <body><h1>This domain is for sale</h1><p>Buy it now.</p><a href="/offer">Make an offer</a><a href="/privacy">Privacy</a></body></html>`
/** A work that was announced: a cover and a name, and no chapter so far. */
const ANNOUNCED = '<html><head><title>Silver Road</title></head><body><div><img src="/covers/silver-road.png" alt="Silver Road"><h1>Silver Road</h1></div><ul></ul></body></html>'
const site: SiteDefinition = { id: 'custom:fake-site.com', name: 'Fake Site', baseUrl: 'https://fake-site.com', language: 'en', recipe: { render: [], works: 'comic/*', list: null, search: '/?s={q}' } }

function sites(html: string): SourceService {
  const fetch: SourceFetcher = async () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  const options = { fetch, minIntervalMs: 0, backoffMs: 0, maxRetries: 0 }
}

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
  it('a work without a chapter is still one', async () => {
    expect(await sites(ANNOUNCED).details(...(WORKS[1] as [string, string]))).toMatchObject({ ok: true, value: { title: 'Silver Road', chapters: [] } })
  })
})

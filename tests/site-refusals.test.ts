/** Why a site did not answer: every connector gives the true reason, and nobody who was turned away asks again. */
import { describe, expect, it } from 'vitest'
import { downloadProblem } from '../src/main/source-downloads'
import { LookupError } from '../src/main/lookup'
import { createSourceConnectors } from '../src/main/sources'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { SourceFetcher } from '../src/main/sources/base'
import { checkSite } from '../src/main/sources/detect-site'
import { SourceService } from '../src/main/sources/service'
import { fakeSiteFetch } from './fake-site'

const page = (title: string, body: string): string => `<!DOCTYPE html><html><head><title>${title}</title></head><body>${body}</body></html>`
const answer = (body: string, status: number, headers: Record<string, string> = {}): Response => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } })
const quick = { minIntervalMs: 0, maxRetries: 2, backoffMs: 0 }

const ANSWERS: [string, () => Response, string, number][] = [
  ['a human check, named in a header', () => answer(page('Just a moment...', ''), 403, { 'cf-mitigated': 'challenge' }), 'human-check', 1],
  ['a human check, known by its page', () => answer(page('Just a moment...', '<script>window._cf_chl_opt={}</script>'), 503), 'human-check', 1],
  ['a refusal', () => answer(page('403 Forbidden', 'no'), 403), 'refused', 1],
  // Cloudflare gives this page nearly the title its human check had for years.
  ['the refusal of a security service', () => answer(page('Attention Required! | Cloudflare', '<h1>Sorry, you have been blocked</h1>'), 403), 'refused', 1],
  ['too many requests', () => answer('slow down', 429), 'rate-limited', 3],
  ['a site under repair', () => answer(page('Maintenance', 'Back soon'), 503, { 'retry-after': '600' }), 'down', 3],
  ['a site that is broken', () => answer(page('Error', ''), 500), 'down', 3]
]
const all = (fetch: SourceFetcher) => [...createSourceConnectors({ ...quick, fetch }),
  new AddedSiteConnector({ id: 'custom:b.com', name: 'B', baseUrl: 'https://b.com', language: 'en', recipe: { render: [], works: 'manga/*', list: '/manga?page={n}', search: '/?s={q}' } }, { ...quick, fetch })]

describe.each(ANSWERS)('%s', (_name, make, code, times) => {
  it.each(all(async () => make()).map((connector) => connector.info.id))('%s says so', async (id) => {
    let asked = 0
    const connector = all(async () => { asked++; return make() }).find((entry) => entry.info.id === id)!
    expect(await new SourceService({ connectors: [connector] }).search(id, 'one piece')).toMatchObject({ ok: false, error: code })
    expect(asked).toBe(times)
  })
})

describe('in words', () => {
  it('for a chapter that was to be downloaded', () => {
    expect(['refused', 'down', 'rate-limited'].map((code) => downloadProblem(new LookupError(code as 'down')))).toEqual([
      'The site does not let Manga Shelf have this chapter.', 'The site is down or being repaired. Try again later.', 'The site asked for a pause. Try again in a few minutes.'
    ])
  })
  it('when a site is added that turns programs away', async () => {
    const site = fakeSiteFetch({ chapters: true })
    const check = (refuses: (path: string) => boolean) => checkSite('fake-site.com', { ...quick, fetch: async (url) => (refuses(new URL(url).pathname) ? answer(page('403', 'no'), 403) : site(url)) })
    // Galaxy Novels: its lists can be read, its chapters cannot. They are not "locked".
    expect(await check((path) => /chapter-/.test(path))).toMatchObject({ ok: false, problem: 'refused' })
    expect(await check(() => true)).toMatchObject({ ok: false, problem: 'refused' })
    // One closed door in an open house.
    expect(await check((path) => /genre|search|library/.test(path))).toMatchObject({ ok: true })
  })
})

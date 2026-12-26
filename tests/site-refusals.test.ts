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

describe('a box to tick', () => {
  const pages = (count: number): string => Array.from({ length: count }, (_, index) => `<img src="/scans/${index}.jpg">`).join('')
  const menu = Array.from({ length: 12 }, (_, index) => `<a href="/genre/${index}">Genre ${index}</a>`).join('')
  const report = '<form><input type="email" name="email"><textarea name="subject"></textarea><textarea id="g-recaptcha-response"></textarea><button>Send</button></form>'
  const chapter = 'https://b.com/manga/a-road/1'
  const site = (plain: string, rendered = '', novels = false) => new AddedSiteConnector({ id: 'custom:b.com', name: 'B', baseUrl: 'https://b.com', language: 'en', recipe: { render: [], works: 'manga/*', list: null, search: null, ...(novels ? { novels: true } : {}) } }, { ...quick, fetch: async () => answer(plain, 200), ...(rendered ? { render: async () => rendered } : {}) })

  it('in a form at the foot of a chapter is no check', async () => {
    expect((await site(page('A Road 1', menu + pages(4) + report)).chapterPages(chapter)).images).toHaveLength(4)
    // One long picture: the hidden browser looks whether there is more, and its page has the same form.
    expect((await site(page('A Road 1', menu + pages(1)), page('A Road 1', menu + pages(1) + report)).chapterPages(chapter)).images).toHaveLength(1)
    const widget = '<form><input type="text" name="log"><input type="password" name="pwd"><input type="hidden" id="cf-chl-widget-0azwx_response"></form>'
    expect((await site(page('A Road 1', menu + pages(2)), page('A Road 1', menu + pages(9) + widget)).chapterPages(chapter)).images).toHaveLength(9)
  })
  it('at the foot of the page, of a check that only looks on, is none', async () => {
    const badge = `<div class="grecaptcha-badge" style="position: fixed; bottom: 14px; right: -186px"><iframe src="https://www.google.com/recaptcha/api2/anchor?ar=1&amp;k=${'k'.repeat(900)}"></iframe><textarea id="g-recaptcha-response-100000" name="g-recaptcha-response" style="display: none"></textarea></div>`
    expect((await site(page('A Road 1', menu + pages(2)), page('A Road 1', menu + pages(9) + badge)).chapterPages(chapter)).images).toHaveLength(9)
  })
  it('that belongs to no form is one, whatever else the page has', async () => {
    await expect(site(page('B', '<h1>One moment</h1><form><textarea id="g-recaptcha-response"></textarea></form>')).chapterPages(chapter)).rejects.toMatchObject({ code: 'human-check' })
    await expect(site(page('B', `${menu}${pages(9)}<div style="position:fixed"><input type="hidden" id="cf-chl-widget-0azwx_response"></div>`)).chapterPages(chapter)).rejects.toMatchObject({ code: 'human-check' })
  })
  it('in the place of a chapter is one, with all the menus around it', async () => {
    const asks = page('A Road 60', `${menu}<p>للمتابعة أكد أنك لست روبوت</p>`)
    await expect(site(asks).chapterPages(chapter)).rejects.toMatchObject({ code: 'human-check' })
    await expect(site(asks, '', true).novelChapter(chapter)).rejects.toMatchObject({ code: 'human-check' })
  })
  it('in words beside a form for comments is none: the chapter comes with the hidden browser', async () => {
    const comments = '<form><textarea name="comment"></textarea><label><input type="checkbox"> I am not a robot</label></form>'
    expect((await site(page('A Road 1', menu + comments), page('A Road 1', menu + pages(9) + comments)).chapterPages(chapter)).images).toHaveLength(9)
  })
  it('is no matter for the people in a story', async () => {
    const story = Array.from({ length: 30 }, (_, index) => `<p>Line ${index} tells how the lamp went out, and nobody on the stairs said a word about it.</p>`).join('')
    expect((await site(page('A Road 60', `${menu}<article>${story}<p>“I am not a robot,” she said. “لست روبوت.”</p></article>`), '', true).novelChapter(chapter)).blocks.length).toBeGreaterThan(30)
  })
  it('a chapter of one picture stays when the hidden browser fails', async () => {
    expect((await site(page('A Road 1', menu + pages(1)), page('Just a moment...', '')).chapterPages(chapter)).images).toHaveLength(1)
  })
})

describe('a chapter that is one long picture', () => {
  const page = (named: number): string => `<html><head><title>A Road 1</title></head><body><div id="all"><img src="data:image/gif;base64,R0" data-src=" https://b.com/uploads/a-road/1/01.png "></div><script>var pages = [${Array.from({ length: named }, (_, index) => `{"page_image":"0${index + 1}.png","page_slug":${index + 1},"external":0}`).join(',')}];</script></body></html>`
  const looks = async (named: number): Promise<number> => {
    let count = 0
    const site = new AddedSiteConnector({ id: 'custom:b.com', name: 'B', baseUrl: 'https://b.com', language: 'en', recipe: { render: [], works: 'manga/*', list: null, search: null } }, { ...quick, fetch: async () => answer(page(named), 200), render: async () => { count++; return page(named) } })
    expect((await site.chapterPages('https://b.com/manga/a-road/1')).images).toEqual(['https://b.com/uploads/a-road/1/01.png'])
    return count
  }
  it('opens at once where its page counts one, and the hidden browser looks for more where it counts more', async () => {
    expect([await looks(1), await looks(5)]).toEqual([0, 1])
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

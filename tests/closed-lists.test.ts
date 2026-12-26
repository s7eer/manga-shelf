/** Lists and searches that the robots.txt of a site closes to programs are not used when the site is added. No network. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { normalizeRecipe } from '../src/main/site-recipe'
import { SiteManager } from '../src/main/sites'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { ClosedLists } from '../src/main/sources/closed-lists'
import { SourceService } from '../src/main/sources/service'
import type { SiteRecipe } from '../src/shared/sites'
import { manySites, RECIPE, type MadeUp } from './many-sites'

const dir = mkdtempSync(join(tmpdir(), 'manga-closed-lists-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const HOME = 'https://paper-moon.example'
const closed = (site: MadeUp | null) => { const world = manySites({ 'paper-moon.example': site }); return { world, lists: new ClosedLists(world.fetch) } }

describe('what a site closes to programs', () => {
  it('is asked for once, and counts for lists and searches, not for what somebody opens', async () => {
    const { world, lists } = closed({ robots: 'User-agent: *\nDisallow: /comic' })
    const answers = [await lists.mayAsk(`${HOME}/comic?page=1`, 'list'), await lists.mayAsk(`${HOME}/comic/a/`, 'search'), await lists.mayAsk(`${HOME}/`, 'list'), await lists.mayAsk(`${HOME}/comic/a/`, 'work'), await lists.mayAsk(`${HOME}/comic/a/1/`, 'chapter')]
    expect([answers, world.asked]).toEqual([[false, false, true, true, true], [`${HOME}/robots.txt`]])
  })
  it('is nothing where the site has no such file, does not give it, or is silent', async () => {
    for (const site of [{}, { status: 403 }, { status: 500 }, null, { robots: '<!doctype html><title>Welcome</title>' }]) expect(await closed(site).lists.mayAsk(`${HOME}/comic?page=1`, 'list')).toBe(true)
  })
  it('takes the closed ones out of a recipe, and leaves the rest', async () => {
    const recipe: SiteRecipe = { ...RECIPE, index: '/map.xml', home: '/latest', more: { at: '/new/{n}' }, popular: { at: `${HOME}/top?sort=views`, under: 'Popular' }, coverAt: '/closed/{slug}.jpg', newest: 'Out now' }
    const { lists } = closed({ robots: 'User-agent: *\nDisallow: /?s=\nDisallow: /top\nDisallow: /map.xml$\nDisallow: /closed/' })
    expect(await lists.openOf(recipe, HOME)).toEqual({ ...RECIPE, search: null, home: '/latest', more: { at: '/new/{n}' }, coverAt: '/closed/{slug}.jpg', newest: 'Out now' })
    expect(await closed({}).lists.openOf(recipe, HOME)).toEqual(recipe)
    // Lists that are joined need both of their addresses, and one that lies at another host has rules of its own.
    const joined: SiteRecipe = { ...RECIPE, more: { at: '/new', works: '/closed/works?ids[]={ids}' }, popular: { at: 'https://api.{host}/top?page={n}' }, novelList: '/top?kind=novel', about: '/comic?page={n}&full=1' }
    expect(await lists.openOf(joined, HOME)).toEqual({ ...RECIPE, search: null, popular: joined.popular, about: joined.about })
  })
  it('is not asked for as a list of chapters either, even when a recipe names it', async () => {
    const world = manySites({ 'paper-moon.example': { robots: 'User-agent: *\nDisallow: /secret' } })
    world.texts[`${HOME}/works/road`] = '<h1>Road</h1>'
    const recipe = normalizeRecipe({ render: [], works: 'works/*', list: null, search: null, chapters: { at: '/secret/{2}/all' } })!
    const site = new AddedSiteConnector({ id: 'custom:paper-moon.example', name: 'Paper Moon', baseUrl: HOME, language: 'en', recipe }, { fetch: world.fetch, minIntervalMs: 0, maxRetries: 0, backoffMs: 0, mayAsk: new ClosedLists(world.fetch).mayAsk })
    await expect(site.details(`${HOME}/works/road`)).rejects.toMatchObject({ code: 'refused' })
    expect(world.asked.filter((url) => url.includes('/secret'))).toEqual([])
  })
})

describe('adding a site by its address', () => {
  const check = (site: MadeUp) => {
    const world = manySites({ 'paper-moon.example': site })
    const sites = new SiteManager({ file: join(dir, 'sites.json'), service: new SourceService({ connectors: [] }), connector: { fetch: world.fetch, minIntervalMs: 0, maxRetries: 0, backoffMs: 0 }, isPublicHost: async () => true })
    return sites.check('paper-moon.example', () => {}).then((found) => ({ found, asked: world.asked }))
  }
  it('passes over the list and the search that are closed, and finds others', async () => {
    const open = await check({}), { found, asked } = await check({ robots: 'User-agent: *\nDisallow: /?s=\nDisallow: /comic?page=' })
    expect([open.found.site!.recipe.search, open.found.site!.recipe.list]).toEqual(['/?s={q}&post_type=wp-manga', '/comic?page={n}'])
    expect([found.ok, found.site!.recipe.search, found.site!.recipe.list]).toEqual([true, null, '/?page={n}'])
    expect(asked.filter((url) => url.startsWith(`${HOME}/?s=`) || url.startsWith(`${HOME}/comic?page=`))).toEqual([])
  })
  it('stops at one that keeps all programs out', async () => {
    const { found, asked } = await check({ robots: 'User-agent: *\nDisallow: /' })
    expect(found).toMatchObject({ ok: false, problem: 'refused' })
    expect(asked).toEqual([`${HOME}/robots.txt`])
  })
  it('stops at one that closes itself to this app alone', async () => {
    const { found, asked } = await check({ robots: 'User-agent: *\nDisallow:\n\nUser-agent: MangaShelf\nDisallow: /' })
    expect(found).toMatchObject({ ok: false, problem: 'refused' })
    expect(asked).toEqual([`${HOME}/robots.txt`])
  })
})

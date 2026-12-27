/** Lists of sites written by strangers: what must hold whatever a list, a recipe or a site says. */
import { describe, expect, it } from 'vitest'
import { SITE_LIST_RULES } from '../src/main/site-list'
import { normalizeRecipe } from '../src/main/site-recipe'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { checkSite } from '../src/main/sources/detect-site'
import { readSiteList } from '../src/shared/site-list'
import { fakeSitePage } from './fake-site'
import { manySites, RECIPE } from './many-sites'

describe('hostile lists', () => {
  it('reads a list name without zero-width joiners', () => {
    const found = readSiteList(JSON.stringify({ version: 1, name: 'Pa\u200cper\u200d Moon', sites: [] }), SITE_LIST_RULES)
    expect(found.ok && found.list.name).toBe('Pa per Moon')
  })
  it('names a site from its page on one plain line', async () => {
    const world = manySites({ 'paper-moon.example': {} })
    const start = fakeSitePage('/')!.body as string
    world.texts['https://paper-moon.example/'] = start.replace('content="Fake Site"', 'content="Update\nManga\tShelf\u202e\u200c"')
    const found = await checkSite('paper-moon.example', { fetch: world.fetch, minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
    expect(found.ok && found.site?.name).toBe('Update Manga Shelf')
  })
  it('tells another host which site shows its picture, as a browser does, and never the page', async () => {
    const asked: [string, string | null][] = []
    const recipe = normalizeRecipe({ render: [], works: 'work/*', list: '/all?page={n}', search: null })!
    const site = new AddedSiteConnector({ id: 'custom:paper-moon.example', name: 'Paper Moon', baseUrl: 'https://paper-moon.example', language: 'en', recipe }, {
      minIntervalMs: 0, maxRetries: 0, backoffMs: 0,
      fetch: async (url, init) => { asked.push([url, new Headers(init.headers).get('referer')]); return new Response(new Uint8Array([1]), { status: 200 }) }
    })
    for (const url of ['https://pictures.example/cover.jpg', 'http://pictures.example/cover.jpg']) await site.fetchImage(url).catch(() => null)
    expect(asked).toEqual([['https://pictures.example/cover.jpg', 'https://paper-moon.example/'], ['http://pictures.example/cover.jpg', null]])
  })
  it('names a work from a page on one plain line', async () => {
    const world = manySites({ 'paper-moon.example': {} })
    const start = fakeSitePage('/comic?page=1')!.body as string
    world.texts['https://paper-moon.example/comic?page=1'] = start.replace('Silver Road Alpha', 'Silver\nRoad\u202eAlpha\u200b')
    const site = new AddedSiteConnector({ id: 'custom:paper-moon.example', name: 'Paper Moon', baseUrl: 'https://paper-moon.example', language: 'en', recipe: normalizeRecipe(RECIPE)! }, { fetch: world.fetch, minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
    const found = await site.browse(1)
    expect(found.items[0].title).toBe('Silver Road Alpha')
  })
})

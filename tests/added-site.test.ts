import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { checkSite, siteOrigin } from '../src/main/sources/detect-site'
import { SourceService } from '../src/main/sources/service'
import { SiteManager } from '../src/main/sites'
import { SiteStore } from '../src/main/site-store'
import { isPrivateAddress } from '../src/main/address-guard'
import { SITE_CATALOG } from '../src/shared/site-catalog'
import { isSourceId } from '../src/shared/sources'
import { fakeSiteFetch, WORKS } from './fake-site'

const options = (site = {}) => ({ fetch: fakeSiteFetch(site), minIntervalMs: 0, maxRetries: 0, backoffMs: 0 })
const dir = mkdtempSync(join(tmpdir(), 'manga-sites-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('siteOrigin', () => {
  it('takes any page of a public site', () => {
    expect(siteOrigin('mangatek.com')).toBe('https://mangatek.com')
    expect(siteOrigin(' http://www.site.org/manga/x?y=1 ')).toBe('https://www.site.org')
  })
  it('refuses this computer, home networks and anything that is not a site', () => {
    for (const bad of ['localhost', 'http://127.0.0.1/', '192.168.1.1', 'http://router.lan', 'http://[::1]/', 'file:///c:/x', 'https://a.com:8080', 'https://me:pw@a.com', 'hello', '']) expect(siteOrigin(bad), bad).toBeNull()
  })
  it('knows private addresses behind a public name', () => {
    expect(['10.0.0.1', '172.20.1.1', '192.168.0.9', '169.254.169.254', '127.0.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1'].every(isPrivateAddress)).toBe(true)
    expect(['8.8.8.8', '172.40.0.1', '2606:4700::1'].some(isPrivateAddress)).toBe(false)
  })
})

describe('checkSite', () => {
  it('learns a site from its address alone and reads it to the page images', async () => {
    const steps: string[] = []
    const found = await checkSite('fake-site.com', options(), (step, state) => { if (state !== 'running') steps.push(`${step}:${state}`) })
    expect(found).toMatchObject({ ok: true, pageWidth: 1100, samplePages: 8, gaps: false })
    expect(steps).toEqual(['open:ok', 'works:ok', 'search:ok', 'chapters:ok', 'pages:ok'])
    expect(found.site).toMatchObject({ id: 'custom:fake-site.com', name: 'Fake Site', language: 'en', recipe: { works: 'comic/*', render: [] } })

    const site = new AddedSiteConnector(found.site!, options())
    const [first, second] = [await site.browse(1), await site.browse(2)]
    expect(first.items.map((item) => item.title)).toEqual(WORKS.slice(0, 12).map((work) => work.title))
    expect(first.items[0].thumbnail).toBe(`https://fake-site.com/covers/${WORKS[0].slug}.png`)
    expect(second.items[0].title).toBe(WORKS[12].title)
    expect((await site.search('tango')).items.map((item) => item.title)).toEqual(['Silver Road Tango'])

    const details = await site.details(first.items[0].url)
    expect(details).toMatchObject({ title: WORKS[0].title, status: 'ongoing' })
    // All three pages of the list, newest first, without the side column's works.
    expect(details.chapters.map((chapter) => chapter.number)).toEqual(Array.from({ length: 30 }, (_, index) => 30 - index))
    expect(details.chapters[29]).toMatchObject({ title: 'Chapter 1', dateText: '3 days ago' })
    expect((await site.chapterPages(details.chapters[0].url)).images).toEqual(Array.from({ length: 8 }, (_, index) => `https://fake-site.com/scans/${WORKS[0].slug}/chapter-30/${index + 1}.png`))
  })

  it.each([
    ['a human check', { humanCheck: true }, 'human-check'],
    ['no chapters', { chapters: false }, 'no-chapters'],
    ['chapters without real pages', { pages: 2 }, 'no-pages'],
    ['a site of pornographic works', { genre: 'Smut' }, 'porn-site']
  ])('stops and says why: %s', async (_name, site, problem) => {
    const found = await checkSite('fake-site.com', options(site))
    expect(found).toMatchObject({ ok: false, problem })
    expect(found.site).toBeUndefined()
  })
  it('takes a site of mature works', async () => expect((await checkSite('fake-site.com', options({ genre: 'Mature' }))).ok).toBe(true))
  it('recognises a site of novels, and reads its text', async () => {
    const found = await checkSite('fake-site.com', options({ novels: true }))
    expect(found).toMatchObject({ ok: true, novels: true, site: { recipe: { novels: true } } })
    expect(found.pageWidth).toBeUndefined()
    const site = new AddedSiteConnector(found.site!, options({ novels: true }))
    expect(site.info.novels).toBe(true)
    expect((await site.browse(1)).items[0].kind).toBe('novel')
    const details = await site.details((await site.browse(1)).items[0].url)
    expect(details.kind).toBe('novel')
    const text = await site.novelChapter(details.chapters[29].url)
    expect(text.blocks).toHaveLength(40)
    expect(text.blocks[0]).toEqual({ k: 'p', t: 'Line 1 of chapter-1 tells how the silver road went on past the harbour and into the hills.' })
    // A site of pictures stays one, and the recipe survives the file it is kept in.
    expect((await checkSite('fake-site.com', options())).site!.recipe.novels).toBeUndefined()
    const file = join(dir, 'novel-sites.json')
    new SiteStore(file).save({ sites: [found.site!], hidden: [] })
    expect(new SiteStore(file).get().sites[0].recipe.novels).toBe(true)
  })
  it('says when a site does not answer', async () => expect((await checkSite('gone.com', options())).problem).toBe('unreachable'))
})

describe('SiteManager', () => {
  const manager = (file: string) => {
    const service = new SourceService({ connectors: [] })
    return { service, sites: new SiteManager({ file: join(dir, file), service, connector: options(), isPublicHost: async () => true, builtInHosts: ['3asq.online'] }) }
  }
  it('adds, renames, moves and removes a site, and remembers it', async () => {
    const { service, sites } = manager('a.json')
    expect(service.list().map((info) => info.id)).toEqual(SITE_CATALOG.map((site) => site.id))
    const found = await sites.check('fake-site.com', () => {})
    expect(found.covers[0]).toMatch(/^data:image\/png;base64,/)
    sites.add(found.site!)
    expect((await sites.check('https://fake-site.com/x', () => {})).problem).toBe('already-added')
    expect((await sites.check('3asq.online', () => {})).problem).toBe('already-added')
    sites.rename('custom:fake-site.com', 'Mine')
    sites.move('custom:fake-site.com', { ...found.site!, baseUrl: 'https://new-home.com' })
    expect(manager('a.json').service.list().at(-1)).toMatchObject({ id: 'custom:fake-site.com', name: 'Mine', baseUrl: 'https://new-home.com', added: true })
    sites.remove('custom:fake-site.com')
    expect(manager('a.json').service.list().some((info) => info.id === 'custom:fake-site.com')).toBe(false)
  })
  it('hides a ready-made site and brings it back', () => {
    const { service, sites } = manager('b.json')
    const id = SITE_CATALOG[0].id
    sites.remove(id)
    expect(service.list().some((info) => info.id === id)).toBe(false)
    expect(manager('b.json').sites.hidden().map((site) => site.id)).toEqual([id])
    sites.restore(id)
    expect(manager('b.json').service.list().some((info) => info.id === id)).toBe(true)
  })
  it('survives a damaged file', () => {
    const file = join(dir, 'c.json')
    writeFileSync(file, '{"sites":[{"id":"custom:x.com"},{"id":"evil","name":"n","baseUrl":"https://x.com","recipe":{"works":"a/*"}}],"hidden":[7,"custom:lavascans.com"]}')
    expect(new SiteStore(file).get()).toEqual({ sites: [], hidden: ['custom:lavascans.com'] })
    writeFileSync(file, '{broken')
    expect(new SiteStore(file).get()).toEqual({ sites: [], hidden: [] })
    // What could not be read is kept aside, not written over.
    expect(readdirSync(dir).some((name) => name.startsWith('c.json.corrupt-'))).toBe(true)
    writeFileSync(file, JSON.stringify({ sites: [{ id: 'custom:x.com', name: 'n', baseUrl: 'https://x y', recipe: { works: 'a/*' } }] }))
    expect(new SiteStore(file).get().sites).toEqual([])
  })
  it('keeps what a later version noted about a site, until that is learned anew', () => {
    const file = join(dir, 'later.json')
    const recipe = { render: [], works: 'manga/*', list: null, search: null }
    const site = { id: 'custom:a.com', name: 'A', baseUrl: 'https://a.com', language: 'ja', mood: 'new', recipe: { ...recipe, pagesFrom: 'api' } }
    const strange = { id: 'custom:feed.com', name: 'Feed', feed: 'https://feed.com/rss' }
    writeFileSync(file, JSON.stringify({ version: 1, sites: [strange, site], hidden: [], order: ['custom:a.com'] }))
    const saved = () => JSON.parse(readFileSync(file, 'utf8'))
    const store = new SiteStore(file)
    expect(store.get().sites.map((entry) => entry.id)).toEqual(['custom:a.com'])
    store.save({ ...store.get(), hidden: ['custom:b.com'] })
    expect(saved()).toEqual({ version: 1, sites: [strange, site], hidden: ['custom:b.com'], order: ['custom:a.com'] })
    // Another name, and a site that was checked again: its new recipe has nothing of the old one.
    const again = new SiteStore(file)
    const [known] = again.get().sites
    again.save({ ...again.get(), sites: [{ ...known, name: 'B', recipe: { ...known.recipe, works: 'series/*' } }] })
    expect(saved().sites).toEqual([strange, { ...site, name: 'B', recipe: { ...recipe, works: 'series/*' } }])
    again.save({ ...again.get(), sites: [] })
    expect(saved().sites).toEqual([strange])
  })
  it('every ready-made site has a valid, unique identity', () => {
    expect(new Set(SITE_CATALOG.map((site) => site.id)).size).toBe(SITE_CATALOG.length)
    for (const site of SITE_CATALOG) {
      expect(isSourceId(site.id), site.name).toBe(true)
      expect(siteOrigin(site.baseUrl), site.name).toBe(site.baseUrl)
    }
  })
})

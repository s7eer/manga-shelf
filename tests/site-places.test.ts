/** Where a site is, and where it was before: what is there of it goes along. No network. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReminderStore } from '../src/main/calendar/reminder-store'
import { SiteTexts } from '../src/main/novel/site-texts'
import { NovelTranslator } from '../src/main/novel/translate'
import { SiteManager } from '../src/main/sites'
import { SourceService } from '../src/main/sources/service'
import { Translator } from '../src/main/translate'
import type { Engine, TextEngine } from '../src/main/translate-engine'
import { WorkNames } from '../src/main/work-names'
import { novelRefKey } from '../src/shared/novel'
import { withOwnSites } from '../src/shared/missing-sites'
import { withMovedSites, type SiteMove } from '../src/shared/site-moves'
import type { SiteDefinition } from '../src/shared/sites'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import { emptyLibrary, type Library } from '../src/shared/types'

const dir = mkdtempSync(join(tmpdir(), 'manga-places-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
let file = ''
let files = 0
beforeEach(() => { file = join(dir, `${++files}.json`) })

const site = (id: string, baseUrl: string, name = 'Mine'): SiteDefinition => ({ id, name, baseUrl, language: 'en', recipe: { render: [], works: 'work/*', list: '/?page={n}', search: null } })
const HAZEL = site('hazelwood', 'https://hazelwood.example', 'Hazelwood'), LARK = site('larkspur', 'https://larkspur.example', 'Larkspur')
const TEAM = site('custom:copperline.example', 'https://copperline.example', 'Copperline'), HEATHER = site('custom:heather-scans.example', 'https://heather-scans.example', 'Heather Scans')
const MOON = site('custom:paper-moon.example', 'https://paper-moon.example')

/** The app after a start: with the sites of its file, or with these. */
function start(first: SiteDefinition[] = [HAZEL, LARK, TEAM, HEATHER]) {
  if (!existsSync(file)) writeFileSync(file, JSON.stringify({ version: 1, sites: first }))
  const asked: string[] = []
  const service = new SourceService({ connectors: [] })
  const moved = vi.fn<(move: Omit<SiteMove, 'former'>) => void>()
  const sites = new SiteManager({ file, service, connector: { minIntervalMs: 0, maxRetries: 0, backoffMs: 0, fetch: async (url: string) => { asked.push(url); return new Response('', { status: 404 }) } }, isPublicHost: async () => true, moved })
  const at = (id: string) => service.list().find((one) => one.id === id)
  return { service, sites, moved, asked, at, base: (id: string) => at(id)?.baseUrl, former: (id: string) => sites.places().find((place) => place.id === id)?.former }
}
/** The app after a start, where Hazelwood has moved to these addresses, one after the other. */
function movedTo(...addresses: string[]) {
  const app = start()
  for (const address of addresses) app.sites.move('hazelwood', site('hazelwood', address))
  return start()
}
const noted = (): Record<string, string[]> => (JSON.parse(readFileSync(file, 'utf8')) as { addresses: Record<string, string[]> }).addresses

describe('a site nobody has touched', () => {
  it('is where it was added, in the order of the file, and that is noted once', () => {
    const app = start()
    expect(app.service.list().map((entry) => entry.id)).toEqual(['hazelwood', 'larkspur', TEAM.id, HEATHER.id])
    expect(app.base(TEAM.id)).toBe(TEAM.baseUrl)
    expect(noted()[HEATHER.id]).toEqual([HEATHER.baseUrl])
    const marked = JSON.stringify({ ...(JSON.parse(readFileSync(file, 'utf8')) as object), mark: 1 })
    writeFileSync(file, marked)
    start()
    expect(readFileSync(file, 'utf8')).toBe(marked)
    expect(app.moved).not.toHaveBeenCalled()
  })
  it('is none at all when nobody has added one', () => {
    expect([start([]).service.list(), start([]).sites.places()]).toEqual([[], []])
  })
  it('leaves everything in a library where it is', () => {
    const { sites } = start()
    const library = { ...emptyLibrary(), followed: [{ sourceId: 'hazelwood' as const, url: 'https://hazelwood.example/manga/a-work/', title: 'A', thumbnail: null, followedAt: 1 }] }
    expect(sites.places().every(({ former }) => !former.length)).toBe(true)
    expect(withMovedSites(library, sites.places())).toBe(library)
  })
  it('is there also when its address cannot be noted', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    start()
    // A folder in the place of the copy: nothing can be written.
    writeFileSync(file, JSON.stringify({ version: 1, sites: [HAZEL, MOON] }))
    rmSync(`${file}.bak`, { force: true })
    mkdirSync(join(`${file}.bak`, 'in-the-way'), { recursive: true })
    expect(start().base(MOON.id)).toBe(MOON.baseUrl)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})

describe('a site that is somewhere else', () => {
  it('is asked there, also for a work that was kept at the old address', async () => {
    const app = movedTo('https://hazelwood.new')
    expect([app.base('hazelwood'), app.former('hazelwood')]).toEqual(['https://hazelwood.new', ['https://hazelwood.example']])
    expect(app.service.webImageHosts()).toEqual(expect.arrayContaining(['hazelwood.new', 'hazelwood.example']))
    await app.service.details('hazelwood', 'https://hazelwood.example/work/a-work/')
    expect(app.asked).toEqual(['https://hazelwood.new/work/a-work/'])
  })
  it('remembers every address it had, and one it comes back to is no former one', () => {
    const { sites, former, base } = start()
    sites.add(MOON)
    for (const next of ['https://new-moon.example', 'https://full-moon.example', MOON.baseUrl]) sites.move(MOON.id, site(MOON.id, next))
    expect([base(MOON.id), former(MOON.id)]).toEqual([MOON.baseUrl, ['https://full-moon.example', 'https://new-moon.example']])
    for (let turn = 0; turn < 12; turn++) sites.move(MOON.id, site(MOON.id, `https://moon-${turn}.example`))
    expect([noted()[MOON.id].length, noted()[MOON.id][0]]).toEqual([8, 'https://moon-11.example'])
    expect(start().former(MOON.id)?.[0]).toBe('https://moon-10.example')
  })
  it('finds what was kept under a former address, whatever stands around it', () => {
    const { sites } = movedTo('https://hazelwood.new')
    sites.move(TEAM.id, site(TEAM.id, 'https://team.new'))
    expect(sites.earlier('https://team.new/work/a/1/')).toEqual([`${TEAM.baseUrl}/work/a/1/`])
    expect(sites.earlier('site:hazelwood:https://hazelwood.new/manga/a/1/')[0]).toBe('site:hazelwood:https://hazelwood.example/manga/a/1/')
    for (const name of ['https://team.news/work/a/', `${HEATHER.baseUrl}/comic/a/`, 'manga://file/D:/Manga/A work', '']) expect(sites.earlier(name), name).toEqual([])
    // And the other way round, for what a folder says of itself.
    expect([sites.today(TEAM.id, `${TEAM.baseUrl}/work/a/1/`), sites.today(HEATHER.id, `${TEAM.baseUrl}/work/a/`), sites.today('custom:some-site.com', 'https://some-site.com/a/')]).toEqual(['https://team.new/work/a/1/', `${TEAM.baseUrl}/work/a/`, 'https://some-site.com/a/'])
  })
  it('was first where its id says, also when this computer never saw it there', () => {
    const { sites, former } = start()
    sites.add(site('custom:first-moon.example', 'https://www.paper-moon.example'))
    sites.add(site('custom:lantern.example', 'https://www.lantern.example'))
    expect([former('custom:first-moon.example'), former('custom:lantern.example')]).toEqual([['https://first-moon.example'], []])
    const library = { ...emptyLibrary(), followed: [{ sourceId: 'custom:first-moon.example' as const, url: 'https://first-moon.example/work/a/', title: 'A', thumbnail: null, followedAt: 1 }] }
    expect(withMovedSites(library, sites.places()).followed[0].url).toBe('https://www.paper-moon.example/work/a/')
  })
})

describe('what somebody chose', () => {
  it('an address stays, and the site keeps its name', () => {
    const app = start()
    app.sites.move(TEAM.id, site(TEAM.id, 'https://team.mine'))
    expect(app.moved.mock.calls).toEqual([[{ id: TEAM.id, baseUrl: 'https://team.mine' }]])
    expect(app.former(TEAM.id)).toEqual([TEAM.baseUrl])
    expect([start().base(TEAM.id), start().at(TEAM.id)!.name]).toEqual(['https://team.mine', TEAM.name])
  })
  it('a site that was removed can be put back as it was, with the way it is read', () => {
    const app = start()
    app.sites.move(TEAM.id, site(TEAM.id, 'https://team.mine'))
    app.sites.remove(TEAM.id)
    app.sites.remove(HEATHER.id)
    expect([app.base(TEAM.id), start().base(TEAM.id)]).toEqual([undefined, undefined])
    const again = start()
    expect(again.sites.removed().map(({ id, name, baseUrl }) => [id, name, baseUrl])).toEqual([[HEATHER.id, HEATHER.name, HEATHER.baseUrl], [TEAM.id, TEAM.name, 'https://team.mine']])
    again.sites.restore(TEAM.id)
    expect([again.base(TEAM.id), again.former(TEAM.id), again.sites.asListed(TEAM.id)!.recipe]).toEqual(['https://team.mine', [TEAM.baseUrl], TEAM.recipe])
    expect(again.sites.removed().map(({ id }) => id)).toEqual([HEATHER.id])
    // One that is there again by its address is not offered once more.
    again.sites.add({ ...HEATHER, id: 'custom:heather.example' })
    expect(again.sites.removed()).toEqual([])
  })
  it('a name they gave a site stays with it wherever it goes', () => {
    const app = start()
    app.sites.rename(TEAM.id, 'My team')
    app.sites.move(TEAM.id, site(TEAM.id, 'https://team.new'))
    app.sites.rename(TEAM.id, 'Team')
    expect([start().base(TEAM.id), start().at(TEAM.id)!.name]).toEqual(['https://team.new', 'Team'])
  })
  it('that a site has closed stays until it has an address again', async () => {
    const app = start()
    app.sites.add(MOON)
    app.sites.close(MOON.id)
    expect(await app.service.browse(MOON.id, 1)).toMatchObject({ ok: false, error: 'closed' })
    app.sites.rename(MOON.id, 'Moon')
    expect(start().at(MOON.id)).toMatchObject({ closed: true, name: 'Moon' })
    app.sites.move(MOON.id, site(MOON.id, 'https://new-moon.example'))
    expect([app.at(MOON.id)!.closed, start().at(MOON.id)!.closed]).toEqual([undefined, undefined])
  })
  it('a site that is there already is not added once more, at whichever address it is', async () => {
    const { sites } = movedTo('https://hazelwood.new')
    sites.move(TEAM.id, site(TEAM.id, 'https://www.team.new'))
    // An address it had before names the same site: added from there, it would take the place of the one that is here.
    for (const address of ['hazelwood.new', 'https://www.hazelwood.new/work', 'team.new', 'hazelwood.example', TEAM.baseUrl]) expect((await sites.check(address, () => {})).problem, address).toBe('already-added')
    // Somebody who changes its address may well go back to one it had.
    expect((await sites.check(TEAM.baseUrl, () => {}, TEAM.id)).problem).toBe('unreachable')
    expect((await sites.check('team.new', () => {}, TEAM.id)).problem).toBe('already-added')
    expect((await sites.check('hazelwood.new', () => {}, TEAM.id)).problem).toBe('already-added')
    sites.remove(TEAM.id)
    expect((await sites.check('team.new', () => {})).problem).toBe('unreachable')
  })
})

describe('what was kept of chapters while their site had another address', () => {
  const engine = { state: async () => 'not-installed' as const, ask: async () => { throw new Error('not asked') }, askText: async () => { throw new Error('not asked') }, stopAll: () => {} } as unknown as Engine & TextEngine
  const shared = { engines: { claude: engine, chatgpt: engine }, choice: { get: () => null, set: () => {} } }
  const kept = (directory: string, earlier?: (name: string) => string[]) => {
    const names = new WorkNames(join(directory, 'names'))
    return {
      texts: new SiteTexts(join(directory, 'texts'), { earlier }),
      pages: new Translator({ ...shared, directory, names, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} }, earlier }),
      novels: new NovelTranslator({ ...shared, directory: join(directory, 'novels'), names, notes: () => '', earlier })
    }
  }
  const at = (base: string) => ({ page: { language: 'ar' as const, sourceUrl: `${base}/manga/a/1/`, pageCount: 1 }, novel: novelRefKey({ from: 'site', sourceId: 'hazelwood', url: `${base}/novel/a/1/` }), text: `${base}/novel/a/1/` })
  const text = { title: 'A chapter', blocks: [{ k: 'p' as const, t: 'It was a long road.' }], lang: null, dir: 'ltr' as const }
  const translation = { version: 1 as const, pageCount: 1, pages: { 1: [{ box: [0.1, 0.1, 0.3, 0.2] as [number, number, number, number], text: 'مرحبا' }] } }
  const arabic = { version: 1 as const, count: 1, paragraphs: { 1: 'كان طريقا طويلا.' }, marks: {}, names: {} }

  it('a downloaded novel and every translation are there at the new one, also after a second move', async () => {
    const directory = join(dir, 'kept')
    const [old, now] = [at('https://hazelwood.example'), at('https://hazelwood.newer')]
    const before = kept(directory)
    await before.texts.pin(old.text, text)
    await before.pages.save(old.page, translation)
    await before.novels.save(old.novel, arabic)
    const { sites } = movedTo('https://hazelwood.new', 'https://hazelwood.newer')
    const after = kept(directory, sites.earlier)
    expect(await after.texts.get(now.text)).toEqual(text)
    expect(await after.texts.isSaved(now.text)).toBe(true)
    expect(await after.pages.load(now.page)).toEqual(translation)
    expect(await after.novels.load(now.novel)).toEqual(arabic)
    // What is written since goes before it, and what is forgotten stays forgotten.
    const newer = { ...translation, pages: { 1: [{ ...translation.pages[1][0], text: 'أهلا' }] } }
    await after.pages.save(now.page, newer)
    expect(await after.pages.load(now.page)).toEqual(newer)
    await after.pages.forget(now.page)
    expect(await after.pages.load(now.page)).toBeNull()
    // Chapters of other sites have nothing to do with it.
    expect(await after.texts.get(at('https://some-site.com').text)).toBeNull()
    expect(await kept(directory).texts.get(now.text)).toBeNull()
  })
})

describe('a backup', () => {
  it('brings the addresses along that its sites had, so its works are found again', () => {
    const app = movedTo('https://hazelwood.new')
    app.sites.bringIn({ version: 1, sites: [], hidden: [], addresses: { hazelwood: ['https://hazelwood.between', 'https://hazelwood.example'], [TEAM.id]: ['https://team.between', TEAM.baseUrl] } })
    expect(app.base('hazelwood')).toBe('https://hazelwood.new')
    expect(app.former('hazelwood')).toEqual(['https://hazelwood.example', 'https://hazelwood.between'])
    expect(app.former(TEAM.id)).toEqual(['https://team.between'])
    expect(noted().hazelwood).toEqual(['https://hazelwood.new', 'https://hazelwood.example', 'https://hazelwood.between'])
    // A work of the backup lies at an address this computer never knew.
    const library = { ...emptyLibrary(), followed: [{ sourceId: 'hazelwood', url: 'https://hazelwood.between/work/a-work/', title: 'A', thumbnail: null, followedAt: 1 }] }
    expect(withMovedSites(library, app.sites.places()).followed[0].url).toBe('https://hazelwood.new/work/a-work/')
  })
  it('brings the sites that were removed there along, to be put back', () => {
    const app = start([HAZEL])
    app.sites.bringIn({ version: 1, sites: [TEAM], removed: [HEATHER, HAZEL] })
    expect([app.base(TEAM.id), app.sites.removed().map(({ id }) => id)]).toEqual([TEAM.baseUrl, [HEATHER.id]])
  })
  it('of an older version changes nothing about the addresses', () => {
    const app = movedTo('https://hazelwood.new')
    app.sites.bringIn({ version: 1, sites: [{ ...HEATHER, id: 'custom:other.com', baseUrl: 'https://other.com', name: 'Other' }], hidden: [] })
    expect([app.base('custom:other.com'), app.former('hazelwood')]).toEqual(['https://other.com', ['https://hazelwood.example']])
    expect(noted().hazelwood).toEqual(['https://hazelwood.new', 'https://hazelwood.example'])
  })
})

describe('a reminder', () => {
  it('knows the page of its work also after the site has moved', () => {
    const reminders = new ReminderStore(dir, () => 1000)
    reminders.set({ id: 1, title: 'A', cover: null, site: 'https://hazelwood.example/manga/a/', last: null }, true)
    reminders.set({ id: 2, title: 'B', cover: null, site: 'https://northwind.example/series/b', last: null }, true)
    reminders.set({ id: 3, title: 'C', cover: null, last: null }, true)
    const places = movedTo('https://hazelwood.new').sites.places()
    expect(reminders.move(places)?.map(({ id, site }) => [id, site])).toEqual([[3, undefined], [2, 'https://northwind.example/series/b'], [1, 'https://hazelwood.new/manga/a/']])
    expect(new ReminderStore(dir).list().find(({ id }) => id === 1)?.site).toBe('https://hazelwood.new/manga/a/')
    // Nothing to do: nothing is written, and nobody is told.
    expect(reminders.move(places)).toBeNull()
  })
  it('stays with the site that is there today, also when another one was there by mistake', () => {
    const own = mkdtempSync(join(dir, 'reminders-'))
    const reminders = new ReminderStore(own, () => 1000)
    reminders.set({ id: 1, title: 'A', cover: null, site: 'https://hazelwood.example/manga/a/', last: null }, true)
    writeFileSync(file, JSON.stringify({ version: 1, sites: [HAZEL, LARK], hidden: [], addresses: { larkspur: ['https://larkspur.example', 'https://hazelwood.example'] } }))
    const { sites } = start()
    expect(sites.places().find(({ id }) => id === 'larkspur')?.former).toEqual(['https://hazelwood.example'])
    expect(reminders.move(sites.places())).toBeNull()
    expect(reminders.list()[0].site).toBe('https://hazelwood.example/manga/a/')
  })
  it('that cannot be written stops nobody: it goes along later', () => {
    const own = mkdtempSync(join(dir, 'reminders-'))
    const reminders = new ReminderStore(own, () => 1000)
    reminders.set({ id: 1, title: 'A', cover: null, site: 'https://hazelwood.example/manga/a/', last: null }, true)
    const places = movedTo('https://hazelwood.new').sites.places()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // A folder in the place of the file: nothing can be written over it.
    const text = readFileSync(join(own, 'reminders.json'), 'utf8')
    rmSync(join(own, 'reminders.json'))
    mkdirSync(join(own, 'reminders.json', 'in-the-way'), { recursive: true })
    expect(reminders.move(places)).toBeNull()
    expect(error).toHaveBeenCalled()
    error.mockRestore()
    rmSync(join(own, 'reminders.json'), { recursive: true })
    writeFileSync(join(own, 'reminders.json'), text)
    expect(reminders.move(places)?.[0].site).toBe('https://hazelwood.new/manga/a/')
  })
})

describe('a site that works of the library come from', () => {
  const work = (sourceId: string, url: string): Library['followed'][number] => ({ sourceId, url, title: 'A', thumbnail: null, followedAt: 1 })
  const library = (...followed: Library['followed']): Library => ({ ...emptyLibrary(), followed })

  it('is named with its address while it is not here', () => {
    const { sites } = start([HAZEL])
    sites.noteWorks(library(work('hazelwood', 'https://hazelwood.example/work/a/'), work('larkspur', 'https://larkspur.example/work/a/'), work(TEAM.id, 'https://copperline.example/work/a/'), work(TEAM.id, 'https://copperline.example/work/b/'), work('gone', 'not an address')))
    expect(sites.missing()).toEqual([{ id: TEAM.id, addresses: [TEAM.baseUrl], works: 2 }, { id: 'larkspur', addresses: [LARK.baseUrl], works: 1 }])
  })
  it('gets the id they know it by when it is added again by its address', () => {
    const app = start([])
    app.sites.noteWorks(library(work('larkspur', 'https://larkspur.example/work/a/')))
    expect(app.sites.add(site('custom:larkspur.example', 'https://larkspur.example'))).toEqual({ id: 'larkspur', host: 'larkspur.example' })
    expect([app.service.list().map(({ id }) => id), app.sites.missing(), app.moved.mock.calls]).toEqual([['larkspur'], [], []])
  })
  it('takes them along when its address has led on to another one', () => {
    const app = start([]), works = library(work('larkspur', 'https://larkspur.example/work/a/'), work('larkspur', 'http://www.old-larkspur.example/work/b/'))
    app.sites.noteWorks(works)
    const { id, move } = app.sites.add(site('custom:new-larkspur.example', 'https://new-larkspur.example'), 'https://larkspur.example')
    expect([id, app.moved.mock.calls.length]).toEqual(['larkspur', 1])
    expect(withMovedSites(works, [move!]).followed.map(({ url }) => url)).toEqual(['https://new-larkspur.example/work/a/', 'https://new-larkspur.example/work/b/'])
    expect(start().former('larkspur')).toEqual(['https://larkspur.example', 'http://www.old-larkspur.example'])
  })
  it('can be given another address before it is here', () => {
    const app = start([])
    app.sites.noteWorks(library(work('larkspur', 'https://larkspur.example/work/a/')))
    app.sites.move('nobody', MOON)
    app.sites.move('larkspur', MOON)
    expect([app.service.list().map(({ id, baseUrl }) => [id, baseUrl]), app.moved.mock.calls]).toEqual([[['larkspur', MOON.baseUrl]], [[{ id: 'larkspur', baseUrl: MOON.baseUrl }]]])
  })
  it('is told of once where it came with the app, and not where somebody removed it', () => {
    const works = library(work('larkspur', 'https://larkspur.example/work/a/'), work(TEAM.id, 'https://copperline.example/work/a/')), told = (app: ReturnType<typeof start>) => { app.sites.noteWorks(works); return app.sites.takeLeft() }
    expect(told(start([TEAM]))).toBe('earlier')
    expect([told(start()), JSON.parse(readFileSync(file, 'utf8')).addresses.larkspur]).toEqual([undefined, ['https://larkspur.example']])
    file = `${file}.2`
    const app = start([LARK, TEAM])
    app.sites.remove('larkspur')
    expect([told(app), told(start())]).toEqual([undefined, undefined])
    // A list that was damaged knows none of this any more. What that means for these works is said, and not a second time in other words.
    writeFileSync(file, '\0'.repeat(400)); rmSync(`${file}.bak`, { force: true })
    const after = start()
    expect([told(after), after.sites.takeNotice(), told(start())]).toEqual(['damaged', undefined, undefined])
  })
  it('is told of as well where an earlier version has noted the addresses of all its sites, and not the ones that somebody removed there', () => {
    const works = library(work('larkspur', 'https://larkspur.example/work/a/'), work(TEAM.id, 'https://copperline.example/work/a/')), told = (app: ReturnType<typeof start>) => { app.sites.noteWorks(works); return app.sites.takeLeft() }
    const left = { version: 1, sites: [], hidden: [TEAM.id], addresses: { hazelwood: [HAZEL.baseUrl], larkspur: [LARK.baseUrl], [TEAM.id]: [TEAM.baseUrl] } }
    writeFileSync(file, JSON.stringify(left))
    expect([told(start()), told(start())]).toEqual(['earlier', undefined])
    // That version, when somebody goes back to it, finds all it knew.
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject(left)
    file = `${file}.2`
    writeFileSync(file, JSON.stringify({ ...left, hidden: ['larkspur', TEAM.id] }))
    expect(told(start())).toBeUndefined()
    // A backup of such a version, brought back where nothing was yet.
    file = `${file}.3`
    const app = start([])
    expect(told(app)).toBe('earlier')
    app.sites.bringIn(left)
    expect([told(app), told(app), told(start())]).toEqual(['earlier', undefined, undefined])
    // One of a version without any says nothing of them, however old the list in it once was.
    file = `${file}.4`
    const fresh = start([])
    fresh.sites.bringIn({ ...left, whole: true })
    expect([told(fresh), told(start())]).toEqual([undefined, undefined])
  })
  it('that has another id here gives it to them', () => {
    const { sites } = start([{ ...LARK, id: 'custom:larkspur.example' }, HAZEL])
    const works: Library = {
      ...library(work('larkspur', 'https://www.larkspur.example/work/a/'), work('hazelwood', 'https://hazelwood.example/work/a/'), work('nobody', 'https://elsewhere.example/work/a/')),
      news: [{ sourceId: 'larkspur', work: 'https://larkspur.example/work/a/', url: 'https://larkspur.example/work/a/2/', title: '2', workTitle: 'A', thumbnail: null, seenAt: 1 }]
    }
    const own = withOwnSites(works, sites.own())
    expect([own.followed.map(({ sourceId }) => sourceId), own.news[0].sourceId]).toEqual([['custom:larkspur.example', 'hazelwood', 'nobody'], 'custom:larkspur.example'])
    expect(withOwnSites(own, sites.own())).toBe(own)
  })
})

describe('the file of the sites', () => {
  it('takes only addresses from it, and gives a site it does not know back as it was', () => {
    const strange = { 'custom:later.com': ['https://later.com'], __proto__: ['https://x.com'], 'hazelwood': ['javascript:alert(1)', 7, 'https://hazelwood.first', 'https://hazelwood.first/manga'], larkspur: 'https://larkspur.first' }
    writeFileSync(file, JSON.stringify({ version: 1, sites: [HAZEL, LARK], hidden: [], addresses: strange }))
    const app = start()
    expect([app.former('hazelwood'), app.former('larkspur')]).toEqual([['https://hazelwood.first'], []])
    expect(noted()['custom:later.com']).toEqual(['https://later.com'])
  })
})

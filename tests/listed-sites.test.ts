/** Where a site is: at the address somebody gave it, else at the one in the list of sites, else at the one of this version. No network. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReminderStore } from '../src/main/calendar/reminder-store'
import { SiteTexts } from '../src/main/novel/site-texts'
import { NovelTranslator } from '../src/main/novel/translate'
import { SITE_LIST_RULES } from '../src/main/site-list'
import { SiteManager } from '../src/main/sites'
import { createSourceConnector } from '../src/main/sources'
import { SourceService } from '../src/main/sources/service'
import { Translator } from '../src/main/translate'
import type { Engine, TextEngine } from '../src/main/translate-engine'
import { WorkNames } from '../src/main/work-names'
import { novelRefKey } from '../src/shared/novel'
import { SITE_CATALOG } from '../src/shared/site-catalog'
import { readSiteList, type SiteList } from '../src/shared/site-list'
import { withMovedSites, type SiteMove } from '../src/shared/site-moves'
import type { SiteDefinition } from '../src/shared/sites'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import { emptyLibrary } from '../src/shared/types'

const dir = mkdtempSync(join(tmpdir(), 'manga-listed-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const [TEAM, LAVA] = SITE_CATALOG
const listOf = (sites: object[], gone: string[] = []): SiteList => {
  const list = readSiteList({ version: 1, made: '2026-12-26', sites, gone }, SITE_LIST_RULES)!
  expect(list.skipped).toEqual([])
  return list
}
let file = ''
let files = 0
beforeEach(() => { file = join(dir, `${++files}.json`) })

function start({ list = null, version }: { list?: SiteList | null; version?: string } = {}) {
  const asked: string[] = []
  const options = { minIntervalMs: 0, maxRetries: 0, backoffMs: 0, fetch: async (url: string) => { asked.push(url); return new Response('', { status: 404 }) } }
  const moved = vi.fn<(move: Omit<SiteMove, 'former'>) => void>()
  const at = (id: string) => service.list().find((site) => site.id === id)
  return { service, sites, moved, asked, at, base: (id: string) => at(id)?.baseUrl, former: (id: string) => sites.places().find((place) => place.id === id)?.former }
}
const noted = (): Record<string, string[]> => (JSON.parse(readFileSync(file, 'utf8')) as { addresses: Record<string, string[]> }).addresses
const site = (id: string, baseUrl: string): SiteDefinition => ({ id: id as SiteDefinition['id'], name: 'Mine', baseUrl, language: 'en', recipe: { render: [], works: 'work/*', list: '/?page={n}', search: null } })

describe('without a list', () => {
  it('every site is where this version says, in the usual order, and that is noted once', () => {
    const app = start()
    const marked = JSON.stringify({ ...(JSON.parse(readFileSync(file, 'utf8')) as object), mark: 1 })
    writeFileSync(file, marked)
    start()
    expect(readFileSync(file, 'utf8')).toBe(marked)
    expect(app.moved).not.toHaveBeenCalled()
  })
  it('nothing in a library has to go anywhere', () => {
    const { sites } = start()
    expect(sites.places().every(({ former }) => !former.length)).toBe(true)
    expect(withMovedSites(library, sites.places())).toBe(library)
  })
  it('a file that cannot be written stops nobody', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    file = join(dir, 'a-file', 'sites.json')
    writeFileSync(join(dir, 'a-file'), '')
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})

describe('the list', () => {

  it('goes before this version, at the start', async () => {
    const app = start({ list: NEW })
    // A work that was kept at the old address is read at the new one, and its site is still called by its name.
    await app.service.browse(LAVA.id, 1)
    expect(app.at(TEAM.id)!.name).toBe(TEAM.name)
  })

  it('counts while the app is open as well, and only for the sites it speaks of', async () => {
    const app = start()
    const connectors = (app.service as unknown as { connectors: Map<string, unknown> }).connectors
    const before = new Map(connectors)
    expect(app.sites.takeList(NEW)).toEqual([
      // Where it was, but read in another way: what it listed before is asked for anew.
      { id: LAVA.id, baseUrl: LAVA.baseUrl, former: [] }
    ])
    // The same once more is nothing new.
    const after = new Map(connectors)
    expect(app.sites.takeList(NEW)).toEqual([])
    expect([...connectors].every(([id, one]) => after.get(id) === one)).toBe(true)
  })

  it('every address a site had is remembered, and one it comes back to is no former one', () => {
    start({ list: NEW })
    expect([later.base(TEAM.id), later.former(TEAM.id)]).toEqual([TEAM.baseUrl, ['https://team.new']])
  })

  it('a new version with another address takes along what is followed, also from a version that noted nothing', () => {
    // The list is looked after every day, a version is as old as it is.
  })

  it('finds what was kept under a former address, whatever stands around it', () => {
    const { sites } = start({ list: NEW })
    expect(sites.earlier('https://team.new/work/a/1/')).toEqual([`${TEAM.baseUrl}/work/a/1/`])
    for (const name of ['https://team.news/work/a/', `${LAVA.baseUrl}/comic/a/`, 'manga://file/D:/Manga/A work', '']) expect(sites.earlier(name), name).toEqual([])
    // And the other way round, for what a folder says of itself.
    expect([sites.today(TEAM.id, `${TEAM.baseUrl}/work/a/1/`), sites.today(LAVA.id, `${TEAM.baseUrl}/work/a/`), sites.today('custom:some-site.com', 'https://some-site.com/a/')]).toEqual(['https://team.new/work/a/1/', `${TEAM.baseUrl}/work/a/`, 'https://some-site.com/a/'])
  })

  it('can name more hosts for the pictures of a site that is where it was', () => {
    expect(app.service.webImageHosts()).toContain('cdn.net')
    expect(app.service.webImageHosts()).not.toContain('cdn.net')
  })

  it('says which sites have closed', async () => {
    app.sites.takeList(null)
  })
})

describe('what somebody chose', () => {
  const LIST = listOf([{ id: TEAM.id, baseUrl: 'https://team.new' }], [TEAM.id])

  it('an address they gave a site goes before the list and before a new version', () => {
    const app = start()
    app.sites.move(TEAM.id, site(TEAM.id, 'https://team.mine'))
    expect(app.moved.mock.calls).toEqual([[{ id: TEAM.id, baseUrl: 'https://team.mine' }]])
    expect(app.former(TEAM.id)).toEqual([TEAM.baseUrl])
    expect(app.sites.takeList(LIST)).toEqual([])
    app.sites.remove(LAVA.id)
    // Its works stay in the library, so they go along although the site is not here.
    expect(app.sites.takeList(listOf([{ id: LAVA.id, baseUrl: 'https://lava.new' }]))).toEqual([{ id: LAVA.id, baseUrl: 'https://lava.new', former: [LAVA.baseUrl] }])
    app.sites.restore(LAVA.id)
    app.sites.takeList(LIST)
    expect(app.base(TEAM.id)).toBe('https://team.mine')
    const again = start({ list: LIST })
    expect([again.base(TEAM.id), again.at(TEAM.id)!.name, again.at(TEAM.id)!.closed]).toEqual(['https://team.mine', TEAM.name, undefined])
    // Removed and brought back it is like new.
    again.sites.remove(TEAM.id)
    expect(again.sites.hidden()).toEqual([{ ...TEAM, baseUrl: 'https://team.new' }])
    again.sites.restore(TEAM.id)
    expect([again.base(TEAM.id), again.former(TEAM.id)]).toEqual(['https://team.new', ['https://team.mine', TEAM.baseUrl]])
  })
  it('one that an earlier version wrote down counts as theirs, and only a name does not', () => {
    writeFileSync(file, JSON.stringify({ version: 1, sites: [{ ...TEAM, name: 'Team', baseUrl: 'https://team.mine' }, { ...LAVA, name: 'Lava' }], hidden: [] }))
    const app = start({ list: listOf([{ id: TEAM.id, baseUrl: 'https://team.new' }, { id: LAVA.id, baseUrl: 'https://lava.new' }]) })
    expect([app.base(TEAM.id), app.base(LAVA.id), app.at(LAVA.id)!.name]).toEqual(['https://team.mine', 'https://lava.new', 'Lava'])
    expect(app.former(TEAM.id)).toEqual([TEAM.baseUrl])
  })
  it('one from an earlier version goes on with the list as well, once the list has come to it', () => {
    writeFileSync(file, JSON.stringify({ version: 1, sites: [{ ...TEAM, name: 'Team', baseUrl: 'https://team.new' }], hidden: [] }))
    start({ list: LIST })
    const later = start({ list: listOf([{ id: TEAM.id, baseUrl: 'https://team.newer' }]) })
    expect([later.base(TEAM.id), later.at(TEAM.id)!.name]).toEqual(['https://team.newer', 'Team'])
  })
  it('a name they gave a site stays with it wherever it goes', () => {
    const app = start({ list: LIST })
    app.sites.rename(TEAM.id, 'My team')
    const later = start({ list: listOf([{ id: TEAM.id, baseUrl: 'https://team.newer', recipe: { works: 'read/*' } }]) })
    expect([later.base(TEAM.id), later.at(TEAM.id)!.name]).toEqual(['https://team.newer', 'My team'])
    expect([start().base(TEAM.id), start().at(TEAM.id)!.name]).toEqual([TEAM.baseUrl, 'My team'])
  })
  it('when the list comes to the address they gave, the site goes on with the list', () => {
    const app = start()
    app.sites.move(TEAM.id, site(TEAM.id, 'https://team.new'))
    app.sites.rename(TEAM.id, 'My team')
    // Nothing moves, but it is read as the app reads it from now on.
    expect(app.sites.takeList(LIST)).toEqual([{ id: TEAM.id, baseUrl: 'https://team.new', former: [TEAM.baseUrl] }])
    const later = start({ list: listOf([{ id: TEAM.id, baseUrl: 'https://team.newer' }]) })
    expect([later.base(TEAM.id), later.at(TEAM.id)!.name]).toEqual(['https://team.newer', 'My team'])
  })
  it('a site they added is never touched', () => {
    const app = start()
    app.sites.add(site('custom:some-site.com', 'https://some-site.com'))
    // Not even by an entry for it: it is none of the sites of this version.
    const list = readSiteList({ version: 1, sites: [{ id: 'custom:some-site.com', baseUrl: 'https://some-site.net' }], gone: ['custom:some-site.com'] }, SITE_LIST_RULES)!
    expect([list.sites, list.gone]).toEqual([[], []])
    app.sites.takeList(list)
    expect([app.base('custom:some-site.com'), app.at('custom:some-site.com')!.closed]).toEqual(['https://some-site.com', undefined])
    app.sites.move('custom:some-site.com', site('custom:x.com', 'https://some-site.net'))
    expect(start().former('custom:some-site.com')).toEqual(['https://some-site.com'])
  })
  it('a site that is there already is not added once more, at whichever address it is', async () => {
    // An address it had before names the same site: added from there, it would take the place of the one that is here.
    // Somebody who changes its address may well go back to one it had.
    expect((await sites.check(TEAM.baseUrl, () => {}, TEAM.id)).problem).toBe('unreachable')
    expect((await sites.check('team.new', () => {}, TEAM.id)).problem).toBe('already-added')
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
  const text = { title: 'A chapter', blocks: [{ k: 'p' as const, t: 'It was a long road.' }], lang: null, dir: 'ltr' as const }
  const translation = { version: 1 as const, pageCount: 1, pages: { 1: [{ box: [0.1, 0.1, 0.3, 0.2] as [number, number, number, number], text: 'مرحبا' }] } }
  const arabic = { version: 1 as const, count: 1, paragraphs: { 1: 'كان طريقا طويلا.' }, marks: {}, names: {} }

  it('a downloaded novel and every translation are there at the new one, also after a second move', async () => {
    const directory = join(dir, 'kept')
    const before = kept(directory)
    await before.texts.pin(old.text, text)
    await before.pages.save(old.page, translation)
    await before.novels.save(old.novel, arabic)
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
    expect(app.former(TEAM.id)).toEqual(['https://team.between'])
    // A work of the backup lies at an address this computer never knew.
  })
  it('that hides a site does not keep it from coming back', () => {
    const app = start()
    app.sites.bringIn({ version: 1, sites: [], hidden: [TEAM.id] }, true)
    expect(app.base(TEAM.id)).toBeUndefined()
    app.sites.restore(TEAM.id)
    expect(app.base(TEAM.id)).toBe(TEAM.baseUrl)
  })
  it('of an older version changes nothing about the addresses', () => {
    app.sites.bringIn({ version: 1, sites: [{ ...LAVA, id: 'custom:other.com', baseUrl: 'https://other.com', name: 'Other' }], hidden: [] }, false)
  })
})

describe('a reminder', () => {
  it('knows the page of its work also after the site has moved', () => {
    const reminders = new ReminderStore(dir, () => 1000)
    reminders.set({ id: 3, title: 'C', cover: null, last: null }, true)
    // Nothing to do: nothing is written, and nobody is told.
    expect(reminders.move(places)).toBeNull()
  })
  it('stays with the site that is there today, also when a list had another one there by mistake', () => {
    const own = mkdtempSync(join(dir, 'reminders-'))
    const reminders = new ReminderStore(own, () => 1000)
    const { sites } = start()
    expect(reminders.move(sites.places())).toBeNull()
  })
  it('that cannot be written stops nobody: it goes along later', () => {
    const own = mkdtempSync(join(dir, 'reminders-'))
    const reminders = new ReminderStore(own, () => 1000)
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
  })
})

describe('the file of the sites', () => {
  it('takes only addresses from it, and gives a site it does not know back as it was', () => {
    writeFileSync(file, JSON.stringify({ version: 1, sites: [], hidden: [], addresses: strange }))
    const app = start()
    expect(noted()['custom:later.com']).toEqual(['https://later.com'])
  })
})

/** Lists of sites that somebody opens and keeps: when they are asked for, what they say beside one's own sites, and what is taken over. No network. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ListDesk } from '../src/main/list-desk'
import { listAddress, SiteLists } from '../src/main/site-list'
import { MOST_LISTS } from '../src/main/site-store'
import { SiteManager } from '../src/main/sites'
import { SourceService } from '../src/main/sources/service'
import type { ListAnswer, ListLook, TakingState } from '../src/shared/list-look'
import { SITE_LIST_LIMITS } from '../src/shared/site-list'
import type { SiteMove } from '../src/shared/site-moves'
import type { SiteDefinition } from '../src/shared/sites'
import { WORKS } from './fake-site'
import { manySites, RECIPE, type MadeUp } from './many-sites'

const dir = mkdtempSync(join(tmpdir(), 'manga-own-lists-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const HOUR = 60 * 60_000
const LIST = 'https://lists.example/sites.json'
let now = 0
let files = 0
let file = ''
beforeEach(() => { now = Date.UTC(2026, 11, 26, 12); file = join(dir, String(++files)) })

const entry = (host: string, more: object = {}) => ({ name: host.split('.')[0], language: 'en', baseUrl: `https://${host}`, recipe: RECIPE, ...more })
const text = (sites: object[], more: object = {}): string => JSON.stringify({ version: 1, name: 'Quiet corner', sites, ...more })
const own = (host: string, more: Partial<SiteDefinition> = {}): SiteDefinition => ({ id: `custom:${host}`, name: `My ${host.split('.')[0]}`, language: 'en', baseUrl: `https://${host}`, recipe: RECIPE, ...more })

/** The app after a start, with these sites on the web and these of its own. */
function start({ web = {}, mine = [], homes = [] }: { web?: Record<string, MadeUp | null>; mine?: SiteDefinition[]; homes?: string[] } = {}) {
  const world = manySites(web)
  // Somebody is there, whatever lies at the address.
  world.texts['https://lists.example'] = ''
  const service = new SourceService({ connectors: [] }), moved = vi.fn<(move: SiteMove) => void>()
  const isPublicHost = async (host: string): Promise<boolean> => !homes.includes(host)
  const sites = new SiteManager({ file: `${file}.json`, service, connector: { fetch: world.fetch, minIntervalMs: 0, maxRetries: 0, backoffMs: 0 }, isPublicHost, moved: moved as SiteManager['options']['moved'] })
  for (const site of mine) sites.add(site)
  const lists = new SiteLists({ file: `${file}-lists.json`, kept: () => sites.lists(), fetch: world.fetch, isPublicHost, now: () => now }), told = vi.fn()
  lists.onChange = told
  const desk = new ListDesk(sites, lists), states: [string, TakingState][] = [], found: [string, string][] = []
  const open = async (address = LIST): Promise<ListLook> => laid(await desk.openAddress(address))
  return {
    world, service, sites, lists, desk, moved, told, states, open,
    rows: async () => (await open()).rows.map(({ id, state, from }) => [id.replace('custom:', ''), state, ...(from ? [from] : [])]),
    take: (look: ListLook, ...hosts: string[]) => desk.take(look.turn, hosts.map((host) => `custom:${host}`), (id, state, at) => { states.push([id.replace('custom:', ''), state]); if (at) found.push([id.replace('custom:', ''), at]) }),
    found,
    here: () => service.list().map(({ id, name, baseUrl }) => [id, name, baseUrl])
  }
}
const laid = (answer: ListAnswer | null): ListLook => { if (!answer?.ok) throw new Error(JSON.stringify(answer)); return answer.look }
const kept = () => JSON.parse(readFileSync(`${file}-lists.json`, 'utf8')) as { lists: Record<string, { text?: string; askedAt: number; seen?: string[] }> }
const stored = () => JSON.parse(readFileSync(`${file}.json`, 'utf8')) as { sites: SiteDefinition[]; lists?: object[] }

describe('the address of a list', () => {
  it('is the https address of something on a public site', () => {
    expect(['lists.example/sites.json', ' http://www.lists.example/a/b?raw=1#top ', '\u200fhttps://lists.example/قائمة.json'].map(listAddress)).toEqual([LIST, 'https://www.lists.example/a/b?raw=1', 'https://lists.example/%D9%82%D8%A7%D8%A6%D9%85%D8%A9.json'])
  })
  it('is none for a site itself, or for a place at home', () => {
    for (const other of ['lists.example', 'https://lists.example/', 'http://192.168.1.1/sites.json', 'nas.local/sites.json', 'https://lists.example:8080/sites.json', 'https://me:secret@lists.example/sites.json', 'file:///C:/Users/me/sites.json', 'C:\\Users\\me\\sites.json', '']) expect(listAddress(other), other).toBeNull()
  })
})

describe('opening a list', () => {
  it('shows what is in it beside one’s own sites, and asks nobody but the place where it lies', async () => {
    const app = start({ web: { 'paper-moon.example': {}, 'lantern.example': {} }, mine: [own('paper-moon.example'), own('old-boat.example', { id: 'custom:first-boat.example' }), own('well.example'), own('mill.example')] })
    app.world.texts[LIST] = text([
      entry('paper-moon.example'), entry('lantern.example', { language: 'ar', recipe: { ...RECIPE, novels: true } }), entry('new-boat.example', { id: 'custom:first-boat.example' }), entry('well.example', { recipe: { ...RECIPE, works: 'read/*' } }),
      entry('moon.example', { id: 'custom:first-moon.example' }), { baseUrl: 'http://nowhere.example' }
    ], { made: '2026-12-26', gone: ['mill.example', 'nobody.example'] })
    const look = await app.open()
    expect(look).toMatchObject({ name: 'Quiet corner', place: 'lists.example/sites.json', address: LIST, made: '2026-12-26', skipped: ['Entry 6: “http://nowhere.example” is not a public https address'] })
    expect(look.rows).toEqual([
      // A site that is here keeps the name it has here.
      { id: 'custom:paper-moon.example', name: 'My paper-moon', host: 'paper-moon.example', language: 'en', state: 'here' },
      { id: 'custom:lantern.example', name: 'lantern', host: 'lantern.example', language: 'ar', novels: true, state: 'new' },
      { id: 'custom:first-boat.example', name: 'My old-boat', host: 'new-boat.example', language: 'en', state: 'address', from: 'old-boat.example' },
      { id: 'custom:well.example', name: 'My well', host: 'well.example', language: 'en', state: 'reading' },
      { id: 'custom:first-moon.example', name: 'moon', host: 'moon.example', language: 'en', state: 'new', from: 'first-moon.example' },
      { id: 'custom:mill.example', name: 'My mill', host: 'mill.example', language: 'en', state: 'closed' }
    ])
    expect(app.world.asked).toEqual([LIST])
    expect(app.here().map(([id]) => id)).toEqual(['custom:paper-moon.example', 'custom:first-boat.example', 'custom:well.example', 'custom:mill.example'])
    expect(stored().lists).toBeUndefined()
    expect(existsSync(`${file}-lists.json`)).toBe(false)
  })

  it('knows a site by its id, by its address and by the ones it had, and says each of them once', async () => {
    const app = start({ mine: [own('first.example'), own('second.example')] })
    app.sites.move('custom:first.example', own('first-new.example'))
    app.world.texts[LIST] = text([entry('first.example'), entry('first-new.example'), entry('www.second.example', { id: 'custom:other.example' }), entry('second.example', { id: 'custom:first.example' })])
    // The first entry is an old one, the second is as it is here. The last one calls a site by the address of another: it was never finished.
    expect(await app.rows()).toEqual([['first.example', 'address', 'first-new.example'], ['first-new.example', 'here'], ['other.example', 'here']])
  })
  it('the address of a site is none, and is not even asked', async () => {
    const app = start({ web: { 'paper-moon.example': {} } })
    expect([await app.desk.openAddress('paper-moon.example'), await app.desk.openAddress('hello'), app.world.asked]).toEqual([null, null, []])
    // The page of a work was pasted: that is the site, too.
    expect(await app.desk.openAddress(`paper-moon.example/comic/${WORKS[0].slug}/`)).toBeNull()
    expect(app.world.asked).toHaveLength(1)
  })
  it('says what is wrong with an address that is meant for a list', async () => {
    const app = start(), answers: unknown[] = []
    for (const lies of ['<!doctype html><title>sites.json</title>', undefined, null, '{"version":1,"sites":[}', '{"version":7,"sites":[]}', '[]', text([], { filler: 'x'.repeat(SITE_LIST_LIMITS.bytes) })]) {
      app.world.texts[LIST] = lies as string
      const answer = await app.desk.openAddress(LIST)
      answers.push(answer?.ok === false ? answer.problem : answer)
    }
    expect(answers).toEqual(['page', 'missing', 'silent', 'damaged', 'newer', 'other', 'large'])
  })
  it('stops loading what is no list, and what is too much', async () => {
    let sent = 0, stopped = 0
    const endless = (first: string) => async () => new Response(new ReadableStream({ pull(controller) { controller.enqueue(new TextEncoder().encode(sent ? ' '.repeat(65_536) : first)); sent += 65_536 }, cancel() { stopped++ } }))
    const { lists } = start()
    const ask = async (first: string): Promise<[unknown, number]> => { sent = 0; Object.assign(lists, { options: { ...(lists as unknown as { options: object }).options, fetch: endless(first) } }); return [await lists.ask(LIST), sent] }
    const [page, few] = await ask('<!doctype html>')
    expect([page, few < 200_000]).toEqual([{ ok: false, problem: 'page' }, true])
    const [large, many] = await ask('{')
    expect([large, many < SITE_LIST_LIMITS.bytes * 2, stopped]).toEqual([{ ok: false, problem: 'large' }, true, 2])
  })
  it('never asks a public name that leads home', async () => {
    const app = start({ homes: ['lists.example'] })
    app.world.texts[LIST] = text([])
    expect(await app.desk.openAddress(LIST)).toEqual({ ok: false, problem: 'silent' })
    expect(app.world.asked).toEqual([])
  })

  it('out of a file it is the same, only that there is nothing to keep', async () => {
    const app = start(), path = join(dir, 'My sites.json')
    writeFileSync(path, `\ufeff${text([entry('lantern.example')])}`)
    const look = laid(await app.desk.openFile(path))
    expect([look.place, look.address, look.rows.map(({ state }) => state)]).toEqual(['My sites.json', undefined, ['new']])
    expect(() => app.desk.keep(LIST, true)).toThrow('Open the site list first.')
    // Some editors of Windows write two bytes for each letter.
    writeFileSync(path, `\ufeff${text([entry('lantern.example', { name: 'قنديل' })])}`, 'utf16le')
    expect(laid(await app.desk.openFile(path)).rows.map(({ name }) => name)).toEqual(['قنديل'])
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await app.desk.openFile(join(dir, 'gone.json'))).toEqual({ ok: false, problem: 'file' })
    expect(await app.desk.openFile(dir)).toEqual({ ok: false, problem: 'file' })
    error.mockRestore()
    writeFileSync(path, '{"version":1,\n"sites":[\n{"baseUrl" "x"}]}')
    expect(await app.desk.openFile(path)).toEqual({ ok: false, problem: 'damaged', line: 3 })
    writeFileSync(path, 'x'.repeat(SITE_LIST_LIMITS.bytes + 1))
    expect(await app.desk.openFile(path)).toEqual({ ok: false, problem: 'large' })
    expect(app.world.asked).toEqual([])
  })
})

describe('taking sites out of a list', () => {
  it('takes only what was chosen, and only what the check for a typed address would let in', async () => {
    const app = start({
      web: {
        'paper-moon.example': {}, 'lantern.example': {}, 'tales.example': { novels: true }, 'gate.example': { humanCheck: true }, 'shut.example': { status: 403 }, 'velvet.example': { genre: 'Smut' },
        'bare.example': { chapters: false }, 'torn.example': { pages: 2 }, 'silent.example': null
      }
    })
    app.world.texts[LIST] = text(['paper-moon', 'lantern', 'tales', 'gate', 'shut', 'velvet', 'bare', 'torn', 'silent'].map((name) => entry(`${name}.example`, { pictures: ['cdn.example'], ...(name === 'tales' ? { recipe: { ...RECIPE, novels: true } } : {}) })))
    const look = await app.open()
    const taken = await app.take(look, 'paper-moon.example', 'tales.example', 'gate.example', 'shut.example', 'velvet.example', 'bare.example', 'torn.example', 'silent.example', 'never-seen.example')
    expect(taken).toEqual({ taken: expect.arrayContaining(['custom:paper-moon.example', 'custom:tales.example']), moves: [] })
    expect(Object.fromEntries(app.states)).toEqual({
      'paper-moon.example': 'taken', 'tales.example': 'taken', 'gate.example': 'human-check', 'shut.example': 'refused', 'velvet.example': 'explicit-site', 'bare.example': 'no-chapters', 'torn.example': 'no-pages', 'silent.example': 'unreachable'
    })
    expect(app.world.hosts()).not.toContain('lantern.example')
    expect(app.here().map(([id]) => id).sort()).toEqual(['custom:paper-moon.example', 'custom:tales.example'])
    // It is read as the list says: nobody had to look for its list and its search.
    expect(app.world.asked.filter((url) => url.startsWith('https://paper-moon.example')).slice(0, 3)).toEqual(['https://paper-moon.example/robots.txt', 'https://paper-moon.example/', 'https://paper-moon.example/comic?page=1'])
    expect(stored().sites[0]).toMatchObject({ recipe: RECIPE, pictures: ['cdn.example'] })
    expect(app.service.webImageHosts()).toEqual(expect.arrayContaining(['paper-moon.example', 'cdn.example']))
    expect((await app.service.search('custom:paper-moon.example', 'tango'))).toMatchObject({ ok: true, value: { items: [{ title: 'Silver Road Tango' }] } })
    // Opened once more, they are one's own.
    expect((await app.open()).rows.filter(({ state }) => state === 'here').map(({ id }) => id).sort()).toEqual(['custom:paper-moon.example', 'custom:tales.example'])
  })
  it('finds out itself how a site is read of which the list only has the address', async () => {
    const app = start({ web: { 'fake-moon.example': {} } })
    app.world.texts[LIST] = text([{ baseUrl: 'https://fake-moon.example' }])
    await app.take(await app.open(), 'fake-moon.example')
    expect(stored().sites[0]).toMatchObject({ id: 'custom:fake-moon.example', name: 'Fake Site', language: 'en', recipe: { works: 'comic/*' } })
  })
  it('takes a site that is read from data as the list says, and does not ask for a start page that nobody needs', async () => {
    const API = 'https://api.data.example', long = 'The harbour was quiet that night, and nobody knew the ship. '.repeat(60)
    const recipe = {
      render: [], works: 'novel/*', list: 'https://api.{host}/novels?page={n}', search: 'https://api.{host}/novels?q={q}', novels: true as const, work: 'https://api.{host}/novels/{2}',
      chapters: { at: 'https://api.{host}/novels/{2}/chapters', chapter: '{url}/{@number}' }, pages: 'https://api.{host}/novels/{2}/chapters/{3}'
    }
    // Its own page keeps programs out. What programs are meant to use does not.
    const app = start({ web: { 'data.example': { status: 403 } } }), works = Array.from({ length: 8 }, (_, index) => ({ slug: `tale-${index}`, title: `Tale number ${index}` }))
    app.world.texts[API] = ''
    app.world.texts[`${API}/novels?page=1`] = JSON.stringify({ results: works })
    for (const { slug, title } of works) {
      app.world.texts[`${API}/novels/${slug}`] = JSON.stringify({ slug, title, description: 'A harbour master writes down every ship that never arrived.' })
      app.world.texts[`${API}/novels/${slug}/chapters`] = JSON.stringify({ results: [3, 2, 1].map((number) => ({ number })) })
      for (const number of [1, 2, 3]) app.world.texts[`${API}/novels/${slug}/chapters/${number}`] = JSON.stringify({ number, content: `<p>${long}</p>` })
    }
    app.world.texts[LIST] = text([entry('data.example', { name: 'Tales', recipe })])
    const look = await app.open()
    expect(look.skipped).toEqual([])
    await app.take(look, 'data.example')
    expect(Object.fromEntries(app.states)).toEqual({ 'data.example': 'taken' })
    expect(app.world.hosts()).toEqual(['lists.example', 'api.data.example'])
    expect(stored().sites[0]).toMatchObject({ name: 'Tales', language: 'en', recipe })
    // Read from its own pages, it is refused as if its address had been typed.
    app.sites.remove('custom:data.example')
    app.world.texts[LIST] = text([entry('data.example', { name: 'Tales', recipe: { ...recipe, pages: undefined } })])
    await app.take(await app.open(), 'data.example')
    expect(app.states.at(-1)).toEqual(['data.example', 'refused'])
  })
  it('a site that is here is changed only when it was chosen, and keeps its id, its name and its works', async () => {
    const app = start({ web: { 'new-moon.example': {}, 'lantern.example': {} }, mine: [own('paper-moon.example'), own('lantern.example', { recipe: { ...RECIPE, list: null } })] })
    app.world.texts[LIST] = text([entry('new-moon.example', { id: 'custom:paper-moon.example', name: 'Somebody else’s name' }), entry('lantern.example')])
    const before = app.here(), look = await app.open()
    expect([app.here(), app.moved.mock.calls]).toEqual([before, []])
    expect(await app.take(look, 'paper-moon.example')).toEqual({ taken: ['custom:paper-moon.example'], changed: ['custom:paper-moon.example'], moves: [{ id: 'custom:paper-moon.example', baseUrl: 'https://new-moon.example', former: ['https://paper-moon.example'] }] })
    expect(app.here()).toEqual([['custom:paper-moon.example', 'My paper-moon', 'https://new-moon.example'], before[1]])
    expect(app.moved.mock.calls).toEqual([[{ id: 'custom:paper-moon.example', baseUrl: 'https://new-moon.example', former: ['https://paper-moon.example'] }]])
    // Read in another way it stays where it is: nothing has to go along.
    expect(await app.take(await app.open(), 'lantern.example')).toEqual({ taken: ['custom:lantern.example'], changed: ['custom:lantern.example'], moves: [] })
    expect(stored().sites.find(({ id }) => id === 'custom:lantern.example')!.recipe.list).toBe(RECIPE.list)
    expect(await app.rows()).toEqual([['paper-moon.example', 'here'], ['lantern.example', 'here']])
  })
  it('a new address that does not work changes nothing', async () => {
    const app = start({ web: { 'gate.example': { humanCheck: true }, 'silent.example': null, 'lantern.example': {} }, mine: [own('paper-moon.example'), own('well.example'), own('lantern.example')] })
    app.world.texts[LIST] = text([entry('gate.example', { id: 'custom:paper-moon.example' }), entry('silent.example', { id: 'custom:well.example' }), entry('lantern.example', { recipe: { ...RECIPE, works: 'nothing/*' } })])
    const before = stored().sites
    expect(await app.take(await app.open(), 'paper-moon.example', 'well.example', 'lantern.example')).toEqual({ taken: [], moves: [] })
    expect(Object.fromEntries(app.states)).toEqual({ 'paper-moon.example': 'human-check', 'well.example': 'unreachable', 'lantern.example': 'no-works' })
    expect(stored().sites).toEqual(before)
  })
  it('that a site has closed counts when somebody says so', async () => {
    const app = start({ mine: [own('mill.example')] })
    app.world.texts[LIST] = text([], { gone: ['mill.example'] })
    const look = await app.open()
    expect(app.service.list().at(-1)!.closed).toBeUndefined()
    expect(await app.take(look, 'mill.example')).toEqual({ taken: ['custom:mill.example'], changed: ['custom:mill.example'], moves: [] })
    expect([app.service.list().at(-1)!.closed, app.world.asked]).toEqual([true, [LIST]])
    expect((await app.open()).rows).toEqual([])
  })
  it('an address that leads to a site that is here is that one', async () => {
    const app = start({ web: { 'old-moon.example': { canonical: 'https://paper-moon.example' }, 'www.lantern.example': { canonical: 'https://www.new-lantern.example' }, 'www.new-lantern.example': {}, 'paper-moon.example': {} }, mine: [own('paper-moon.example')] })
    app.world.texts[LIST] = text([entry('old-moon.example'), entry('www.lantern.example')])
    await app.take(await app.open(), 'old-moon.example', 'lantern.example')
    expect(Object.fromEntries(app.states)).toEqual({ 'old-moon.example': 'already-added', 'lantern.example': 'taken' })
    // The list has shown another address: this one is said.
    expect(app.found).toEqual([['lantern.example', 'new-lantern.example']])
    expect(app.here()).toEqual([['custom:paper-moon.example', 'My paper-moon', 'https://paper-moon.example'], ['custom:lantern.example', 'www', 'https://www.new-lantern.example']])
    // The entry is the one it was taken from: it does not offer the old address again.
    expect((await app.rows())[1]).toEqual(['lantern.example', 'here'])
  })
  it('a site is read as the list says once somebody chose that, and has its name still after a rename', async () => {
    const id = 'team.example', app = start({ web: { [id]: {} }, mine: [own(id, { recipe: { ...RECIPE, works: 'series/*' } })] })
    app.world.texts[LIST] = text([entry(id)])
    expect(await app.rows()).toEqual([[id, 'reading']])
    await app.take(await app.open(), id)
    app.sites.rename(`custom:${id}`, 'My team')
    expect(app.sites.asListed(`custom:${id}`)).toMatchObject({ name: 'My team', recipe: RECIPE })
    expect(await app.rows()).toEqual([[id, 'here']])
    // Removed, it is new again.
    app.sites.remove(`custom:${id}`)
    expect(await app.rows()).toEqual([[id, 'new']])
  })
  it('the sites that works of the library come from are looked at like those of a list, and keep the ids these know them by', async () => {
    const work = (sourceId: string, url: string) => ({ sourceId, url, title: 'A', thumbnail: null, followedAt: 1 })
    const app = start({ web: { 'hazelwood.example': { canonical: 'https://new-hazelwood.example' }, 'new-hazelwood.example': {}, 'bare.example': { chapters: false } }, mine: [own('lantern.example')] })
    app.sites.noteWorks({ series: [], followed: [work('hazelwood', 'https://hazelwood.example/comic/a/'), work('hazelwood', 'https://hazelwood.example/comic/b/'), work('custom:bare.example', 'https://bare.example/comic/a/'), work('custom:lantern.example', 'https://lantern.example/comic/a/')] })
    const look = laid(app.desk.openMissing())
    expect([look.place, look.rows]).toEqual(['', [{ id: 'hazelwood', name: 'hazelwood.example', host: 'hazelwood.example', state: 'new' }, { id: 'custom:bare.example', name: 'bare.example', host: 'bare.example', state: 'new' }]])
    // Nobody was asked for that.
    expect(app.world.asked).toEqual([])
    expect(await app.desk.take(look.turn, ['hazelwood', 'custom:bare.example'], (id, state) => app.states.push([id, state]))).toEqual({
      taken: ['hazelwood'], moves: [{ id: 'hazelwood', baseUrl: 'https://new-hazelwood.example', former: ['https://hazelwood.example'] }]
    })
    expect(Object.fromEntries(app.states)).toEqual({ hazelwood: 'taken', 'custom:bare.example': 'no-chapters' })
    expect(laid(app.desk.openMissing()).rows.map(({ id }) => id)).toEqual(['custom:bare.example'])
  })
  it('one that somebody removed is read as before, also where nobody would find that out again', async () => {
    const recipe = { ...RECIPE, home: '/comic?page=1' }, app = start({ web: { 'paper-moon.example': {} }, mine: [own('paper-moon.example', { recipe, language: 'ar', pictures: ['cdn.example'] } as Partial<SiteDefinition>)] })
    // Its start page has nothing to go by.
    app.world.texts['https://paper-moon.example/'] = '<title>Paper Moon</title><p>Closed on Mondays.</p>'
    app.sites.noteWorks({ series: [], followed: [{ sourceId: 'custom:paper-moon.example', url: 'https://paper-moon.example/comic/a/', title: 'A', thumbnail: null, followedAt: 1 }] })
    app.sites.remove('custom:paper-moon.example')
    const look = laid(app.desk.openMissing())
    expect(look.rows).toEqual([{ id: 'custom:paper-moon.example', name: 'My paper-moon', host: 'paper-moon.example', language: 'ar', state: 'new' }])
    expect((await app.take(look, 'paper-moon.example')).taken).toEqual(['custom:paper-moon.example'])
    expect(stored().sites).toEqual([expect.objectContaining({ id: 'custom:paper-moon.example', name: 'My paper-moon', language: 'ar', recipe, pictures: ['cdn.example'] })])
    expect(app.sites.removed()).toEqual([])
  })
  it('a list that has such a site somewhere else says from where its works would go along', async () => {
    const work = (sourceId: string, url: string) => ({ sourceId, url, title: 'A', thumbnail: null, followedAt: 1 }), app = start()
    app.sites.noteWorks({ series: [], followed: [work('hazelwood', 'https://hazelwood.example/comic/a/'), work('larkspur', 'https://www.larkspur.example/comic/a/'), work('custom:mill.example', 'https://new-mill.example/comic/a/')] })
    app.world.texts[LIST] = text([entry('new-hazelwood.example', { id: 'hazelwood' }), entry('larkspur.example', { id: 'larkspur' }), entry('mill.example'), entry('lantern.example')])
    expect(await app.rows()).toEqual([['hazelwood', 'new', 'hazelwood.example'], ['larkspur', 'new'], ['mill.example', 'new', 'new-mill.example'], ['lantern.example', 'new']])
  })
  it('a list that has such a site at another address brings its works there, whatever id it has in the list', async () => {
    const work = (sourceId: string, url: string) => ({ sourceId, url, title: 'A', thumbnail: null, followedAt: 1 })
    const app = start({ web: { 'new-hazelwood.example': {}, 'larkspur.example': {} } })
    app.sites.noteWorks({ series: [], followed: [work('hazelwood', 'https://hazelwood.example/comic/a/'), work('larkspur', 'https://larkspur.example/comic/a/')] })
    app.world.texts[LIST] = text([entry('new-hazelwood.example', { id: 'hazelwood' }), entry('larkspur.example')])
    const look = await app.open()
    expect(await app.desk.take(look.turn, ['hazelwood', 'custom:larkspur.example'], () => {})).toEqual({ taken: expect.arrayContaining(['hazelwood', 'larkspur']), moves: [{ id: 'hazelwood', baseUrl: 'https://new-hazelwood.example', former: ['https://hazelwood.example'] }] })
    expect((await app.open()).rows.map(({ state }) => state)).toEqual(['here', 'here'])
  })
  it('whoever stops it gets no further ones', async () => {
    const hosts = Array.from({ length: 12 }, (_, index) => `site-${index}.example`), app = start({ web: Object.fromEntries(hosts.map((host) => [host, {}])) })
    app.world.texts[LIST] = text(hosts.map((host) => entry(host)))
    const look = await app.open()
    const { taken } = await app.desk.take(look.turn, look.rows.map(({ id }) => id), (_id, state) => { if (state === 'taken') app.desk.stop() })
    // Four are looked at together, and some of them can be through already.
    expect(taken.length).toBeGreaterThan(0)
    expect(app.world.hosts().filter((host) => host.startsWith('site-'))).toHaveLength(4)
    expect(app.here().map(([id]) => id).sort()).toEqual([...taken].sort())
  })
  it('only from the list that lies open', async () => {
    const app = start({ web: { 'paper-moon.example': {} } })
    app.world.texts[LIST] = text([entry('paper-moon.example')])
    const old = await app.open()
    await app.open()
    await expect(app.take(old, 'paper-moon.example')).rejects.toThrow('Open it again')
    expect(app.world.hosts()).toEqual(['lists.example'])
  })
  it('ends when it cannot be written down', async () => {
    const hosts = Array.from({ length: 6 }, (_, index) => `site-${index}.example`), app = start({ web: Object.fromEntries(hosts.map((host) => [host, {}])) })
    app.world.texts[LIST] = text(hosts.map((host) => entry(host)))
    vi.spyOn(app.sites as unknown as { put(): void }, 'put').mockImplementation(() => { throw new Error('ENOSPC') })
    await expect(app.take(await app.open(), ...hosts)).rejects.toThrow('ENOSPC')
    expect(app.here()).toEqual([])
  })

  it('a list or a search that robots.txt closes to programs is not used', async () => {
    const app = start({ web: { 'paper-moon.example': { robots: 'User-agent: *\nDisallow: /?s=\nDisallow: /top' }, 'lantern.example': { robots: 'User-agent: SomeBot\nDisallow: /\n\nUser-agent: *\nDisallow: /' }, 'well.example': { robots: 'User-agent: *\nDisallow: /comic/' } } })
    app.world.texts[LIST] = text([entry('paper-moon.example', { recipe: { ...RECIPE, popular: { at: '/top' }, more: { at: '/comic?page={n}' } } }), entry('lantern.example'), entry('well.example')])
    await app.take(await app.open(), 'paper-moon.example', 'lantern.example', 'well.example')
    // One that closes everything keeps programs out. A chapter that somebody opens is no list.
    expect(Object.fromEntries(app.states)).toEqual({ 'paper-moon.example': 'taken', 'lantern.example': 'refused', 'well.example': 'taken' })
    expect(stored().sites.find(({ id }) => id === 'custom:paper-moon.example')!.recipe).toEqual({ ...RECIPE, search: null, more: { at: '/comic?page={n}' } })
    expect(app.world.asked.filter((url) => /paper-moon\.example\/(?:\?s=|top)/.test(url))).toEqual([])
    expect((await app.rows())[0]).toEqual(['paper-moon.example', 'here'])
  })
  it('a write that fails stops the others, and what was taken by then is said', async () => {
    const app = start({ web: { 'a.example': {} }, mine: [own('mill.example')] })
    app.world.texts[LIST] = text([entry('a.example')], { gone: ['mill.example'] })
    const look = await app.open()
    vi.spyOn(app.sites, 'close').mockImplementation(() => { throw new Error('ENOSPC') })
    await expect(app.desk.take(look.turn, look.rows.map(({ id }) => id), () => {})).rejects.toThrow('ENOSPC')
    await new Promise((done) => setTimeout(done, 100))
    expect(app.here().map(([id]) => id)).toEqual(['custom:mill.example'])
  })
  it('says which of the sites here are read otherwise, by the ids they have here', async () => {
    const app = start({ web: { 'paper-moon.example': {}, 'lantern.example': {} }, mine: [own('paper-moon.example', { id: 'custom:first-moon.example', recipe: { ...RECIPE, search: null } })] })
    app.world.texts[LIST] = text([entry('paper-moon.example'), entry('lantern.example')])
    const look = await app.open()
    expect(look.rows.map(({ id, state }) => [id, state])).toEqual([['custom:paper-moon.example', 'reading'], ['custom:lantern.example', 'new']])
    expect(await app.take(look, 'paper-moon.example', 'lantern.example')).toEqual({ taken: expect.arrayContaining(['custom:first-moon.example', 'custom:lantern.example']), moves: [], changed: ['custom:first-moon.example'] })
  })
  it('works go along to the sites that were taken before a write failed', async () => {
    const app = start({ web: { 'a.example': {}, 'new-b.example': {} }, mine: [own('b.example')] })
    app.world.texts[LIST] = text([entry('new-b.example', { id: 'custom:b.example' }), entry('a.example')])
    const look = await app.open(), take = app.sites.take.bind(app.sites)
    vi.spyOn(app.sites, 'take').mockImplementation(async (listed, isWanted) => {
      if (listed.id !== 'custom:a.example') return take(listed, isWanted)
      while (app.sites.own().find(({ id }) => id === 'custom:b.example')!.baseUrl !== 'https://new-b.example') await new Promise((done) => setTimeout(done, 5))
      throw new Error('ENOSPC')
    })
    expect(await app.desk.take(look.turn, look.rows.map(({ id }) => id), () => {})).toEqual({ taken: ['custom:b.example'], moves: [{ id: 'custom:b.example', baseUrl: 'https://new-b.example', former: ['https://b.example'] }], changed: ['custom:b.example'], error: 'The disk is full. Free some space and try again.' })
  })
  it('a new address keeps how the person’s site is read, and its pictures, where the list says nothing of them', async () => {
    const app = start({ web: { 'new-moon.example': {} }, mine: [own('paper-moon.example', { recipe: { ...RECIPE, popular: { at: '/top' } }, pictures: ['cdn.example'], language: 'ar' } as Partial<SiteDefinition>)] })
    app.world.texts[LIST] = text([{ id: 'custom:paper-moon.example', name: 'moon', baseUrl: 'https://new-moon.example' }])
    const look = await app.open()
    expect(look.rows[0]).toMatchObject({ state: 'address' })
    expect(look.rows[0].also).toBeUndefined()
    await app.take(look, 'paper-moon.example')
    const site = stored().sites.find(({ id }) => id === 'custom:paper-moon.example')! as SiteDefinition & { pictures?: string[] }
    expect([site.baseUrl, site.recipe.popular, site.pictures, site.language]).toEqual(['https://new-moon.example', { at: '/top' }, ['cdn.example'], 'ar'])
  })
  it('a row says when more than the address is another one in the list', async () => {
    const app = start({ web: { 'new-moon.example': {} }, mine: [own('paper-moon.example', { recipe: { ...RECIPE, popular: { at: '/top' } } })] })
    app.world.texts[LIST] = text([entry('new-moon.example', { id: 'custom:paper-moon.example', recipe: { ...RECIPE, search: null } })])
    const look = await app.open()
    expect(look.rows[0]).toMatchObject({ state: 'address', also: 'reading' })
    await app.take(look, 'paper-moon.example')
    expect(stored().sites.find(({ id }) => id === 'custom:paper-moon.example')!.recipe).toEqual({ ...RECIPE, search: null })
  })
  it('a site that moved does not keep a search that the new site closes to programs', async () => {
    const app = start({ web: { 'new-moon.example': { robots: 'User-agent: *\nDisallow: /?s=' } }, mine: [own('paper-moon.example')] })
    app.world.texts[LIST] = text([{ id: 'custom:paper-moon.example', name: 'Paper Moon', language: 'en', baseUrl: 'https://new-moon.example' }])
    expect((await app.take(await app.open(), 'paper-moon.example')).taken).toEqual(['custom:paper-moon.example'])
    expect(stored().sites.find(({ id }) => id === 'custom:paper-moon.example')!.recipe.search).toBeNull()
  })
  it('nor one that is closed where the address leads on to', async () => {
    const app = start({ web: { 'old-moon.example': { canonical: 'https://new-moon.example' }, 'new-moon.example': { robots: 'User-agent: *\nDisallow: /?s=' } } })
    app.world.texts[LIST] = text([entry('old-moon.example')])
    expect((await app.take(await app.open(), 'old-moon.example')).taken).toHaveLength(1)
    expect([stored().sites[0].baseUrl, stored().sites[0].recipe.search]).toEqual(['https://new-moon.example', null])
  })
  it('a site is read from the page that its recipe calls the start page', async () => {
    const app = start({ web: { 'paper-moon.example': {} } })
    const home = await (await app.world.fetch('https://paper-moon.example/')).text()
    Object.assign(app.world.texts, { 'https://paper-moon.example/': '', 'https://paper-moon.example/chapters': home })
    app.world.texts[LIST] = text([entry('paper-moon.example', { recipe: { ...RECIPE, home: '/chapters' } })])
    expect((await app.take(await app.open(), 'paper-moon.example')).taken).toEqual(['custom:paper-moon.example'])
  })
})

describe('a list that is kept', () => {
  const troubles = ['moved', 'down', 'human-check', 'refused', 'offline', 'timeout', 'other-page'] as const
  const keep = async (app: ReturnType<typeof start>, sites: object[], more: object = {}) => { app.world.texts[LIST] = text(sites, more); await app.open(); app.desk.keep(LIST, true); app.world.asked.length = 0 }

  it('nobody is asked as long as there is none, whatever happens to a site', async () => {
    const app = start()
    for (const trouble of [null, ...troubles]) { await app.lists.look(trouble); now += 48 * HOUR }
    expect([app.world.asked, existsSync(`${file}-lists.json`)]).toEqual([[], false])
  })
  it('is looked at once a day, however often the app starts', async () => {
    await keep(start(), [entry('paper-moon.example')])
    for (let hour = 0; hour < 30; hour++) {
      const app = start()
      app.world.texts[LIST] = text([entry('paper-moon.example')])
      await Promise.all([app.lists.look(), app.lists.look(), app.lists.look()])
      expect(app.world.asked, `after ${hour} hours`).toEqual(hour === 24 ? [LIST] : [])
      // It says the same: nobody has to hear of it.
      expect(app.told).not.toHaveBeenCalled()
      now += HOUR
    }
  })
  it('and once more when a site is in trouble, at most every six hours', async () => {
    const app = start()
    await keep(app, [])
    for (const trouble of troubles) {
      now += 5 * HOUR
      await app.lists.look(trouble)
      const before = app.world.asked.length
      now += HOUR
      // A page that is missing, or a chapter that is locked, says nothing about where the site is.
      await app.lists.look('not-found')
      await app.lists.look('locked')
      expect(app.world.asked).toHaveLength(before)
      await app.lists.look(trouble)
      expect(app.world.asked, trouble).toHaveLength(before + 1)
    }
  })
  it('without a connection nobody was asked: it is tried again some minutes later', async () => {
    const app = start()
    await keep(app, [])
    now += 25 * HOUR
    app.world.texts[LIST] = null
    await app.lists.look('offline')
    await app.lists.look('offline')
    expect([app.world.asked.length, app.told.mock.calls.length]).toEqual([1, 0])
    now += HOUR / 5
    app.world.texts[LIST] = text([entry('lantern.example')])
    await app.lists.look('offline')
    expect([app.world.asked.length, app.told.mock.calls.length, app.desk.kept()[0].fresh]).toEqual([2, 1, 1])
  })
  it('keeps the last good answer when something else comes, and says so', async () => {
    const app = start()
    await keep(app, [entry('paper-moon.example')])
    const good = kept().lists[LIST].text
    for (const other of ['<!doctype html><title>Sign in</title>', good!.slice(0, 40), '', text([], { filler: 'x'.repeat(SITE_LIST_LIMITS.bytes) }), undefined, '{"version":2,"sites":[]}']) {
      now += 24 * HOUR
      app.world.texts[LIST] = other as string
      await app.lists.look()
      expect([kept().lists[LIST].text, kept().lists[LIST].askedAt, app.desk.kept()[0].silent]).toEqual([good, now, true])
    }
    // Told once that there is no list any more, and once that it is back.
    expect([app.world.asked.length, app.told.mock.calls.length]).toEqual([6, 1])
    const look = await app.open()
    expect([look.rows.map(({ id }) => id), look.since]).toEqual([['custom:paper-moon.example'], Date.UTC(2026, 11, 26, 12)])
    app.world.texts[LIST] = good!
    expect((await app.open()).since).toBeUndefined()
    expect([app.desk.kept()[0].silent, app.told.mock.calls.length]).toEqual([undefined, 2])
  })
  it('a clock that was wrong for a while, or a damaged file, does not keep it away', async () => {
    const app = start()
    await keep(app, [entry('paper-moon.example')])
    now -= 400 * 24 * HOUR
    await app.lists.look()
    expect(app.world.asked).toHaveLength(1)
    for (const damaged of ['{broken', '[]', 'null', '{"lists":7}', `{"lists":{"${LIST}":{"askedAt":${now},"text":7}}}`, '{"lists":{"__proto__":{"askedAt":1},"http://lists.example/x.json":{"askedAt":1}}}']) {
      writeFileSync(`${file}-lists.json`, damaged)
      const anew = start()
      anew.world.texts[LIST] = text([entry('lantern.example')])
      now += 25 * HOUR
      await anew.lists.look()
      expect([anew.world.asked, anew.desk.kept().length, anew.desk.kept()[0].offers], damaged).toEqual([[LIST], 1, []])
    }
  })
  it('a kept list cannot take the name of another one that is kept', async () => {
    const app = start(), other = 'https://more.example/sites.json'
    await keep(app, [entry('paper-moon.example')])
    app.world.texts[other] = text([entry('lantern.example')], { name: 'Quiet corner' })
    await app.open(other)
    app.desk.keep(other, true)
    expect(app.desk.kept().map(({ name, place }) => [name, place])).toEqual([['Quiet corner', 'lists.example/sites.json'], ['more.example/sites.json', 'more.example/sites.json']])
  })
  it('several are asked each for itself', async () => {
    const app = start(), other = 'https://more.example/sites.json'
    app.world.texts[LIST] = text([entry('paper-moon.example')])
    app.world.texts[other] = text([entry('lantern.example')], { name: '' })
    await app.open()
    app.desk.keep(LIST, true)
    now += 12 * HOUR
    await app.open(other)
    app.desk.keep(other, true)
    app.world.asked.length = 0
    now += 13 * HOUR
    await app.lists.look()
    expect(app.world.asked).toEqual([LIST])
    expect(app.desk.kept().map(({ name, place }) => [name, place])).toEqual([['Quiet corner', 'lists.example/sites.json'], ['more.example', 'more.example/sites.json']])
    app.desk.keep(LIST, false)
    expect([app.desk.kept().length, Object.keys(kept().lists), stored().lists]).toEqual([1, [other], [{ address: other, name: '' }]])
    now += 48 * HOUR
    app.world.asked.length = 0
    await app.lists.look()
    expect(app.world.asked).toEqual([other])
  })
  it('there are only so many', async () => {
    const app = start()
    for (let at = 0; at <= MOST_LISTS; at++) {
      const address = `https://lists.example/${at}.json`
      app.world.texts[address] = text([])
      await app.open(address)
      if (at < MOST_LISTS) app.desk.keep(address, true)
      else expect(() => app.desk.keep(address, true)).toThrow('Remove one first')
    }
    expect(app.desk.kept()).toHaveLength(MOST_LISTS)
  })

  it('changes nothing by itself: it says what is new since somebody looked, until they look again', async () => {
    const app = start({ web: { 'new-moon.example': {} }, mine: [own('paper-moon.example')] })
    await keep(app, [entry('paper-moon.example'), entry('lantern.example')])
    expect(app.desk.kept()).toEqual([{ address: LIST, name: 'Quiet corner', place: 'lists.example/sites.json', fresh: 0, others: 0, offers: [] }])
    now += 25 * HOUR
    app.world.texts[LIST] = text([entry('new-moon.example', { id: 'custom:paper-moon.example' }), entry('lantern.example'), entry('well.example')])
    const before = app.here()
    await app.lists.look('offline')
    const offers = [{ id: 'custom:paper-moon.example', row: 'custom:paper-moon.example', other: 'address', to: 'new-moon.example' }]
    expect([app.told.mock.calls.length, app.here(), app.world.hosts()]).toEqual([1, before, ['lists.example']])
    expect(app.desk.kept()[0]).toMatchObject({ fresh: 1, others: 1, offers })
    expect((await app.open()).rows.map(({ id, fresh }) => [id, fresh])).toEqual([['custom:paper-moon.example', true], ['custom:lantern.example', undefined], ['custom:well.example', true]])
    app.desk.saw(LIST)
    // Nobody is reminded of it, but it is there for whoever finds the site silent.
    expect(app.desk.kept()[0]).toMatchObject({ fresh: 0, others: 0, offers })
    expect(start().desk.kept()[0]).toMatchObject({ fresh: 0, others: 0 })
    // Another word about the same site is news again.
    now += 25 * HOUR
    app.world.texts[LIST] = text([entry('full-moon.example', { id: 'custom:paper-moon.example' })])
    await app.lists.look()
    expect(app.desk.kept()[0]).toMatchObject({ fresh: 0, others: 1, offers: [{ to: 'full-moon.example' }] })
  })
  it('after a backup was brought back it only speaks of the sites that are here', async () => {
    const app = start({ mine: [own('paper-moon.example')] })
    app.sites.bringIn({ version: 1, sites: [], hidden: [], lists: [{ address: LIST, name: 'Quiet corner' }] })
    expect(app.desk.kept()).toEqual([{ address: LIST, name: 'Quiet corner', place: 'lists.example/sites.json', fresh: 0, others: 0, offers: [] }])
    app.world.texts[LIST] = text([entry('new-moon.example', { id: 'custom:paper-moon.example' }), entry('lantern.example'), entry('well.example')])
    await app.lists.look()
    expect(app.desk.kept()[0]).toMatchObject({ fresh: 0, others: 1 })
    expect(app.desk.kept()[0]).toMatchObject({ fresh: 0, others: 1 })
  })
  it('is seen as it lay open, and not as it is by then', async () => {
    const app = start({ web: { 'paper-moon.example': {}, 'lantern.example': {} }, mine: [own('paper-moon.example')] })
    app.world.texts[LIST] = text([entry('paper-moon.example')])
    await app.open()
    app.desk.keep(LIST, true)
    app.world.texts[LIST] = text([entry('paper-moon.example'), entry('lantern.example')])
    now += 25 * HOUR
    // Another look brings more while the dialog still shows what it had.
    await app.lists.look()
    app.desk.saw(LIST)
    expect(app.desk.kept()[0].fresh).toBe(1)
    await app.open()
    app.desk.saw(LIST)
    expect(app.desk.kept()[0].fresh).toBe(0)
  })
})

describe('one’s own sites as a file', () => {
  it('are the ones that were chosen, as they are read, and come back on another computer with the ids they had', async () => {
    const web = { 'new-moon.example': {}, 'lantern.example': {} }, app = start({ web, mine: [own('lantern.example'), own('nas.local', { baseUrl: 'http://nas.local:8080' }), own('paper-moon.example')] }), path = join(dir, 'Manga Shelf sites.json')
    app.sites.move('custom:paper-moon.example', own('new-moon.example'))
    const { sites, left } = app.desk.toSave()
    expect(sites.slice(-2)).toEqual([{ id: 'custom:lantern.example', name: 'My lantern', host: 'lantern.example', language: 'en' }, { id: 'custom:paper-moon.example', name: 'My paper-moon', host: 'new-moon.example', language: 'en' }])
    expect(left).toEqual(['My nas'])
    await app.desk.save(path, ['custom:paper-moon.example', 'custom:lantern.example', 'custom:nas.local', 'custom:never.example'])
    expect(readFileSync(path, 'utf8')).not.toMatch(/nas|Users/)

    file = join(dir, String(++files))
    const other = start({ web }), look = laid(await other.desk.openFile(path))
    expect(look.rows.map(({ id, name, state, from }) => [id, name, state, from])).toEqual([['custom:lantern.example', 'My lantern', 'new', undefined], ['custom:paper-moon.example', 'My paper-moon', 'new', 'paper-moon.example']])
    const { taken, moves } = await other.take(look, 'lantern.example', 'paper-moon.example')
    expect(taken).toHaveLength(2)
    // What is followed there lies at the first address, also on a computer that never saw it.
    expect(moves).toEqual([{ id: 'custom:paper-moon.example', baseUrl: 'https://new-moon.example', former: ['https://paper-moon.example'] }])
    expect(other.here().sort()).toEqual(app.here().filter(([id]) => /lantern|moon/.test(id)).sort())
    // On the first computer nothing in it is news.
    expect(laid(await app.desk.openFile(path)).rows.every(({ state }) => state === 'here')).toBe(true)
  })
  it('no file is written when nothing was chosen, or where nothing can be written', async () => {
    const app = start({ mine: [own('lantern.example')] }), path = join(dir, 'nothing.json')
    await expect(app.desk.save(path, [])).rejects.toThrow('Choose a site first.')
    await expect(app.desk.save(join(dir, 'no folder', 'x.json'), ['custom:lantern.example'])).rejects.toThrow()
    expect(existsSync(path)).toBe(false)
  })
})

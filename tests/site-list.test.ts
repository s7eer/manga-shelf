/** The list of sites: what counts in it, what is left out, when it is asked for, and that without an address nobody is. No network. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SITE_LIST_ADDRESS, SITE_LIST_RULES, SiteListKeeper } from '../src/main/site-list'
import { siteOrigin } from '../src/main/sources/detect-site'
import { SITE_CATALOG } from '../src/shared/site-catalog'
import { readSiteList, SITE_LIST_LIMITS } from '../src/shared/site-list'

const dir = mkdtempSync(join(tmpdir(), 'manga-site-list-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const read = (raw: unknown) => readSiteList(raw, SITE_LIST_RULES)
const list = (sites: unknown[], more: object = {}) => ({ version: 1, made: '2026-12-26', sites, gone: [], ...more })
const TEAM = SITE_CATALOG[0].id
const recipe = { render: [], works: 'work/*', list: '/all?page={n}', search: null }

describe('what counts in the list', () => {
  it('takes addresses, hosts for pictures, recipes and what has closed', () => {
    const found = read(list([
      { id: TEAM, baseUrl: 'https://www.team-new.com', recipe: { ...recipe, later: 'ignored' }, note: 'moved in January' }
    expect(found).toEqual({
    })
  })

  it('takes capital letters for what they are in an address', () => {
  })

  it.each([
    ['a site this version does not know', { id: 'custom:some-site.com', baseUrl: 'https://some-site.net' }],
    ['a recipe that is none', { id: TEAM, baseUrl: 'https://team-new.com', recipe: { works: 7 } }],
    ['a recipe that is a word', { id: TEAM, baseUrl: 'https://team-new.com', recipe: 'same' }],
    ['nothing', null]
  ])('leaves out %s, says why, and keeps the rest', (_name, entry) => {
    const found = read(list([entry, good]))!
    expect(found.sites).toEqual([good])
    expect(found.skipped).toHaveLength(1)
  })

  it('leaves out single hosts, a recipe where there is a connector, and what stands there twice', () => {
    const found = read(list([
    expect(found.skipped).toHaveLength(4 + 1 + 1 + 2)
  })

  it('two sites never have one address: the second one was not changed after it was copied', () => {
  })

  it('is no list when it is something else', () => {
    for (const raw of [null, 7, 'list', [], {}, { version: 1 }, { version: 2, sites: [] }, { version: 1, sites: {} }, { sites: [] }]) expect(read(raw), JSON.stringify(raw)).toBeNull()
    expect(read(list([]))).toEqual({ made: '2026-12-26', sites: [], gone: [], skipped: [] })
  })

  it('ends after three hundred entries', () => {
    const many = Array.from({ length: SITE_LIST_LIMITS.entries }, () => ({ id: 'custom:some-site.com', baseUrl: 'https://some-site.net' }))
  })
})

describe('asking for the list', () => {
  const ADDRESS = 'https://lists.test/sites.json'
  const HOUR = 60 * 60_000
  let now = 0
  let asked: string[] = []
  let answer: () => Promise<Response> = async () => new Response('')
  let files = 0
  let file = ''
  beforeEach(() => { now = Date.UTC(2026, 11, 26); asked = []; file = join(dir, `${++files}.json`) })
  const keeper = (options: { address?: string; homes?: string[] } = {}) => new SiteListKeeper({
    file, address: options.address ?? ADDRESS, now: () => now, isPublicHost: async (host) => !options.homes?.includes(host),
    fetch: async (url) => { asked.push(url); return answer() }
  })
  const says = (raw: unknown, status = 200) => { answer = async () => new Response(typeof raw === 'string' ? raw : JSON.stringify(raw), { status }) }
  const base = (one: SiteListKeeper) => one.list?.sites[0]?.baseUrl

  it('nobody is asked and nothing is written without an address, whatever happens to a site', async () => {
    const before = readFileSync(file, 'utf8')
    const none = keeper({ address: '' })
    for (const trouble of [null, 'moved', 'down', 'human-check', 'refused', 'offline'] as const) { await none.look(trouble); now += 48 * HOUR }
    expect([asked, none.list, readFileSync(file, 'utf8')]).toEqual([[], null, before])
  })
  it('its address is empty until there is a place for it, or the https address of a file', () => {
    if (SITE_LIST_ADDRESS === '') return
    expect(siteOrigin(SITE_LIST_ADDRESS)).toBe(new URL(SITE_LIST_ADDRESS).origin)
    expect(SITE_LIST_ADDRESS).toMatch(/^https:\/\/.+\.json$/)
  })

  it('comes once a day, however often the app starts', async () => {
    const first = keeper()
    const told = vi.fn()
    first.onChange = told
    await Promise.all([first.look(), first.look(), first.look('down')])
    now += 23 * HOUR
    const second = keeper()
    await second.look()
    expect(asked).toHaveLength(1)
    now += HOUR
    second.onChange = told
    await second.look()
    // It says the same: nobody has to hear of it.
    expect([asked.length, told.mock.calls.length]).toEqual([2, 1])
  })

  it('comes once more when a site is in trouble, at most every six hours', async () => {
    const one = keeper()
    await one.look()
    for (const trouble of ['moved', 'down', 'human-check', 'refused', 'offline', 'timeout', 'other-page'] as const) {
      now += 5 * HOUR
      await one.look(trouble)
      const before = asked.length
      now += HOUR
      // A page that is missing, or a chapter that is locked, says nothing about where the site is.
      await one.look('not-found')
      await one.look('locked')
      expect(asked).toHaveLength(before)
      await one.look(trouble)
      expect(asked, trouble).toHaveLength(before + 1)
    }
  })

  it('keeps the last good one when something else comes', async () => {
    await keeper().look()
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { list: unknown }
    for (const [name, raw, status] of [
    ] as const) {
      now += 24 * HOUR
      says(raw, status)
      const before = asked.length
      const one = keeper()
      const told = vi.fn()
      one.onChange = told
      await one.look()
      expect((JSON.parse(readFileSync(file, 'utf8')) as { list: unknown }).list, name).toEqual(kept.list)
      // It was an answer: tomorrow is soon enough.
      await keeper().look()
      expect(asked.length - before, name).toBe(1)
    }
  })

  it('a place without a list is not asked at every start either', async () => {
    says('gone', 404)
    await keeper().look()
    await keeper().look()
    now += 5 * HOUR
    await keeper().look('down')
    expect(asked).toHaveLength(1)
    now += 19 * HOUR
    const one = keeper()
    await one.look()
  })

  it('an answer that is stopped after its limit is not waited for to the end', async () => {
    let sent = 0
    let stopped = false
    answer = async () => new Response(new ReadableStream({ pull(controller) { sent += 65_536; controller.enqueue(new Uint8Array(65_536).fill(32)) }, cancel() { stopped = true } }))
    const one = keeper()
    await one.look()
    expect([one.list, stopped]).toEqual([null, true])
    expect(sent).toBeLessThan(SITE_LIST_LIMITS.bytes * 2)
  })

  it('without a connection nobody was asked: it is tried again some minutes later', async () => {
    answer = async () => { throw new TypeError('fetch failed') }
    const one = keeper()
    await one.look('offline')
    await one.look('offline')
    expect([asked.length, existsSync(file)]).toEqual([1, false])
    now += HOUR / 5
    await one.look('offline')
  })

  it('a clock that was wrong for a while does not keep it away', async () => {
    now += 400 * 24 * HOUR
    await keeper().look()
    now -= 400 * 24 * HOUR
    await keeper().look()
    expect(asked).toHaveLength(2)
  })

  it('leaves out a public name that leads home, and keeps it out after a new start', async () => {
    await one.look()
  })

  it('a kept file that is damaged is asked for anew', async () => {
    for (const text of ['{broken', '[]', 'null', JSON.stringify({ askedAt: now, list: { version: 9 } })]) {
      writeFileSync(file, text)
      const one = keeper()
      expect(one.list).toBeNull()
      await one.look()
      now += HOUR
    }
  })
})

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ChapterNumbers } from '../src/main/feed/chapter-numbers'
import { NumberStore } from '../src/main/feed/number-store'
import { LookupError } from '../src/main/lookup'
import { SourceService } from '../src/main/sources/service'
import { AddedSiteConnector, type AddedSiteOptions } from '../src/main/sources/added-site'
import type { SourceFetcher } from '../src/main/sources/base'
import type { SiteRecipe } from '../src/shared/sites'
import type { SourceMangaSummary } from '../src/shared/sources'
import { DAY, NOW, site, work } from './feed-play'

const id = 'custom:harbour.test', other = 'custom:hill.test'
/** Real milliseconds, untouched by the fake clock of these tests. */
const hrtime = process.hrtime.bigint.bind(process.hrtime)
const realMs = (): number => Number(hrtime()) / 1e6
const books = Array.from({ length: 65 }, (_, i) => work(id, { title: 'Harbour ' + i }))
const hill = work(other, { title: books[0].title })
const urls = books.map((one) => one.url)
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
let directory: string, store: NumberStore, numbers: ChapterNumbers
const ask = vi.fn(async (_site: string, _url: string, _signal: AbortSignal): Promise<number | null> => 17)
const calls = () => ask.mock.calls.map(([site, url]) => [site, url])
const tell = vi.fn(), mayAsk = vi.fn(() => true)
function start() {
  store = new NumberStore(directory)
  numbers = new ChapterNumbers({ store, ask, mayAsk, tell })
  numbers.list([...books, hill])
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  directory = mkdtempSync(join(tmpdir(), 'numbers-'))
  vi.clearAllMocks()
  start()
})
afterEach(() => {
  numbers.close()
  vi.useRealTimers()
  rmSync(directory, { recursive: true, force: true })
})

it.each([5, 40])('only asks for the works that stay in a window of %i cards', async (size) => {
  numbers.show(urls.slice(0, size))
  await tick(1499)
  numbers.show(urls.slice(size - 1, size + 1))
  expect(ask).not.toHaveBeenCalled()
  await tick(1)
  expect(calls()).toEqual([[id, urls[size - 1]]])
  await tick(2499)
  expect(ask).toHaveBeenCalledTimes(1)
  await tick(1)
  expect(calls().at(-1)).toEqual([id, urls[size]])
  numbers.show([])
  await tick(5000)
  expect(ask).toHaveBeenCalledTimes(2)
})

it('keeps one request in flight per site, yields to other work and drops cards that left', async () => {
  let finish!: (n: number) => void
  ask.mockImplementationOnce(() => new Promise((done) => { finish = done }))
  mayAsk.mockReturnValue(false)
  numbers.show([...urls, hill.url, 'https://harbour.test/unlisted'])
  await tick(5000)
  expect(ask).not.toHaveBeenCalled()
  mayAsk.mockReturnValue(true)
  await tick(6000)
  expect(calls()).toEqual([[id, urls[0]], [other, hill.url]])
  numbers.show([])
  finish(12)
  await tick(5000)
  expect(ask).toHaveBeenCalledTimes(2)
  numbers.show([urls[0]])
  expect(tell).toHaveBeenLastCalledWith(urls[0], '12')
})

it('remembers sixty starts and their spacing across restarts, and refreshes only on sight after a week', async () => {
  numbers.show(urls)
  await tick(1500 + 58 * 2500)
  numbers.close()
  start()
  numbers.show(urls)
  await tick(2499)
  expect(ask).toHaveBeenCalledTimes(59)
  await tick(10000)
  expect(ask).toHaveBeenCalledTimes(60)
  numbers.show([])
  vi.setSystemTime(NOW + DAY)
  numbers.show(urls)
  await tick(30000)
  expect(ask).toHaveBeenCalledTimes(65)
  numbers.show([])
  vi.setSystemTime(NOW + 7 * DAY - 10000)
  numbers.show([urls[0]])
  await tick(2000)
  numbers.show([])
  await tick(20000)
  expect(ask).toHaveBeenCalledTimes(65)
  numbers.show([urls[0]])
  await tick(1500)
  expect(ask).toHaveBeenCalledTimes(66)
})

it('remembers failed addresses and stops after two consecutive misses, even across restarts', async () => {
  ask.mockResolvedValueOnce(null).mockResolvedValueOnce(4).mockResolvedValueOnce(null).mockRejectedValueOnce(new LookupError('timeout'))
  numbers.show(urls)
  await tick(6500)
  numbers.close()
  start()
  numbers.show(urls)
  await tick(20000)
  expect(ask.mock.calls.map(([, url]) => url)).toEqual(urls.slice(0, 4))
  numbers.close()
  start()
  numbers.show(urls)
  await tick(5000)
  expect(ask).toHaveBeenCalledTimes(4)
  vi.setSystemTime(NOW + DAY)
  numbers.show([urls[0]])
  await tick(2000)
  expect(ask).toHaveBeenCalledTimes(5)
})

it.each(['human-check', 'rate-limited', 'refused'] as const)('stops on %s for that site alone until tomorrow', async (error) => {
  ask.mockRejectedValueOnce(new LookupError(error))
  numbers.show([...urls, hill.url])
  await tick(10000)
  numbers.close()
  start()
  numbers.show(urls)
  await tick(5000)
  expect(calls()).toEqual([[id, urls[0]], [other, hill.url]])
  vi.setSystemTime(NOW + DAY)
  numbers.show(urls.slice(0, 1))
  await tick(2000)
  expect(ask).toHaveBeenCalledTimes(3)
})

it('keeps only the last 5000 works, writes at most once in ten seconds and tolerates damage', async () => {
  const file = join(directory, 'chapter-numbers.json')
  const many = Array.from({ length: 5001 }, (_, i) => ({ ...books[0], url: urls[0] + '/' + i, latestChapter: 'Chapter 3' }))
  numbers.list(many)
  await tick(10000)
  const saved = readFileSync(file, 'utf8')
  expect(readdirSync(directory)).toEqual(['chapter-numbers.json'])
  expect(saved.length).toBeLessThan(1024 * 1024)
  numbers.list([{ ...hill, latestChapter: '15' }])
  await tick(9999)
  expect(readFileSync(file, 'utf8')).toBe(saved)
  await tick(1)
  expect(readFileSync(file, 'utf8')).not.toBe(saved)
  expect(readdirSync(directory)).toEqual(['chapter-numbers.json'])
  numbers.close()
  start()
  expect(store.get(many[1].url)).toBeUndefined()
  expect(store.get(many[2].url)?.number).toBe(3)
  numbers.close()
  writeFileSync(file, '{')
  start()
  expect(store.get(hill.url)).toBeUndefined()
})

it('learns from lists, search, followed checks and open chapters without changing what a list says', async () => {
  const item = (latestChapter: string | null) => ({ ...books[0], latestChapter })
  const listing = (...items: SourceMangaSummary[]) => ({ items, page: 1, hasMore: false })
  const connector = {
    info: site(id, 'en'), imageHostSuffixes: [], browse: async () => listing(item('Chapter 5')),
    search: async () => listing(item('Chapter 7')), newest: async () => listing(item('Chapter 8')),
    mostRead: async () => listing(item('Chapter 4')), chapterPages: async () => ({ chapterUrl: '', images: [] }),
    details: async () => ({ ...item('Chapter 11'), genres: [], description: null, author: null, artist: null, status: 'ongoing' as const,
      chapters: [11, 10].map((number) => ({ number, title: 'Chapter ' + number, url: urls[0] + '/' + number, dateText: null, ...(number === 11 ? { locked: true as const } : {}) })) })
  }
  const service = new SourceService({ connectors: [connector], numbers })
  const kept = () => store.get(urls[0])?.number
  await service.browse(id, 1)
  expect(kept()).toBe(5)
  await service.search(id, 'Harbour')
  expect(kept()).toBe(7)
  await service.newest(id)
  expect(kept()).toBe(8)
  await service.details(id, urls[0])
  expect(kept()).toBe(10)
  const less = await service.mostRead(id)
  expect(less.ok && less.value.items[0].latestChapter).toBe('Chapter 4')
  numbers.list([{ ...item(null), sold: true }])
  expect(kept()).toBe(4)
  expect(store.get(hill.url)).toBeUndefined()
  numbers.show([urls[0]])
  expect(tell).toHaveBeenLastCalledWith(urls[0], '4')
  await tick(5000)
  expect(ask).not.toHaveBeenCalled()
})

it('does not ask while the window is not in front, and starts the wait again when it comes back', async () => {
  numbers.show([urls[0]])
  await tick(500)
  numbers.pause(true)
  await tick(5000)
  expect(ask).not.toHaveBeenCalled()
  numbers.pause(false)
  await tick(1499)
  expect(ask).not.toHaveBeenCalled()
  await tick(1)
  expect(calls()).toEqual([[id, urls[0]]])
})

it('does not count a pause as a failure or a question, and asks again after it', async () => {
  ask.mockImplementationOnce((_site, _url, signal) => new Promise<number | null>((_done, fail) => {
    signal.addEventListener('abort', () => fail(new LookupError('cancelled')), { once: true })
  }))
  numbers.show([urls[0]])
  await tick(1500)
  expect(ask).toHaveBeenCalledTimes(1)
  numbers.pause(true)
  await tick(1)
  expect(store.today(id).failures).toBe(0)
  expect(store.today(id).asked).not.toContain(urls[0])
  numbers.pause(false)
  await tick(2498)
  expect(ask).toHaveBeenCalledTimes(1)
  await tick(1)
  expect(ask).toHaveBeenCalledTimes(2)
})

it('makes way for somebody who opens a work of the same site, and asks again afterwards', async () => {
  const signals: AbortSignal[] = [], none = async () => ({ items: [], page: 1, hasMore: false })
  const connector = (one: typeof id | typeof other) => ({
    info: site(one, 'en'), imageHostSuffixes: [], browse: none, search: none, chapterPages: async () => ({ chapterUrl: '', images: [] }),
    details: async () => ({ ...books[1], genres: [], description: null, author: null, artist: null, status: 'ongoing' as const, chapters: [] }),
    firstPage: (_url: string, signal: AbortSignal) => new Promise<never>((_done, fail) => { signals.push(signal); signal.addEventListener('abort', () => fail(new LookupError('cancelled')), { once: true }) })
  })
  const service = new SourceService({ connectors: [connector(id), connector(other)] as never, numbers })
  ask.mockImplementation((one, url, signal) => service.chapterNumber(one as never, url, signal))
  mayAsk.mockImplementation(((one: never, url: string) => service.mayAsk(one, url)) as never)
  try {
    numbers.show([urls[0], hill.url])
    await tick(1500)
    expect(signals.map(({ aborted }) => aborted)).toEqual([false, false])
    // What is fetched ahead for the reader does not wait for a number.
    expect(service.busy()).toBe(false)
    await service.details(id, urls[1])
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false])
    await tick(1)
    expect(store.today(id)).toMatchObject({ asked: [], failures: 0 })
    await tick(3500)
    expect(signals).toHaveLength(3)
  } finally {
    ask.mockImplementation(async () => 17)
    mayAsk.mockImplementation(() => true)
  }
})

it('lets a fresh list name a smaller chapter, keeps the cached one, and never counts a sold chapter', async () => {
  numbers.learn(urls[0], 12)
  numbers.show([urls[0]])
  tell.mockClear()
  numbers.list([{ ...books[0], latestChapter: 'Chapter 5' }])
  expect(store.get(urls[0])?.number).toBe(5)
  expect(tell).toHaveBeenCalledWith(urls[0], '5')
  numbers.list([{ ...books[0], latestChapter: 'Chapter 3' }], false)
  expect(store.get(urls[0])?.number).toBe(5)
  // A work whose names are all sold says nothing: the kept number stays.
  numbers.list([{ ...books[0], latestChapter: null, sold: true }])
  expect(store.get(urls[0])?.number).toBe(5)
  expect(store.today(id).asked).toEqual([])
})

it('ends a site for the day when another request met a refusal or a human check', async () => {
  numbers.trouble(id, 'human-check')
  numbers.show([urls[0]])
  await tick(5000)
  expect(ask).not.toHaveBeenCalled()
  expect(store.today(id).failures).toBe(2)
  vi.setSystemTime(NOW + DAY)
  numbers.show([urls[0]])
  await tick(2000)
  expect(calls()).toEqual([[id, urls[0]]])
})

it('weighs nothing on a wall of 400 works, 300 without a number, scrolled through quickly', async () => {
  ask.mockReset()
  ask.mockImplementation(async () => 88)
  tell.mockClear()
  const wall = Array.from({ length: 400 }, (_, i) => work(id, { title: 'Big ' + i, latestChapter: i < 100 ? 'Chapter 4' : null }))
  const links = wall.map((one) => one.url), noNumber = new Set(links.slice(100))
  const started = realMs()
  let began = realMs()
  numbers.list(wall)
  const listed = realMs() - began
  expect(ask).not.toHaveBeenCalled()
  expect(tell).not.toHaveBeenCalled()
  let worst = 0
  for (let at = 0; at <= 380; at += 20) {
    began = realMs()
    numbers.show(links.slice(at, at + 20).filter((url) => noNumber.has(url)))
    worst = Math.max(worst, realMs() - began)
    await tick(100)
  }
  // Each work was on the screen for about 100 ms, far under a second and a half.
  expect(ask).not.toHaveBeenCalled()
  // The last twenty stand still: only a handful are asked, one site and 2.5 s apart.
  await tick(8000)
  const asked = ask.mock.calls.map(([, url]) => url)
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.length).toBeLessThanOrEqual(5)
  expect(asked.every((url) => links.slice(-20).includes(url))).toBe(true)
  expect(tell.mock.calls.length).toBeLessThanOrEqual(asked.length)
  // Far above what it takes (5, 0.2 and 10 ms), so that a busy computer does not fail it.
  expect(listed).toBeLessThan(500)
  expect(worst).toBeLessThan(100)
  expect(realMs() - started).toBeLessThan(3000)
})

const madeUp = (recipe: Partial<SiteRecipe>, fetch: SourceFetcher, more: Partial<AddedSiteOptions> = {}) =>
  new AddedSiteConnector({ ...site(id, 'en'), id, language: 'en', recipe: { works: 'manga/*', render: [], list: null, search: null, ...recipe } }, { fetch, minIntervalMs: 0, ...more })
const PLACE = 'https://harbour.test/manga/harbour/'
const row = (n: number, more = '') => `<li><a href="/manga/harbour/${n}/"${more}>Chapter ${n}</a></li>`

it('reads only the work page, even with chapter pagination, a hidden browser or a server error', async () => {
  const fetch = vi.fn(async () => new Response('<h1>Harbour</h1><div class="manga-chapters-holder"></div>' + row(4))), render = vi.fn(async () => '')
  const added = madeUp({ render: ['work'] }, fetch, { render })
  expect((await added.firstPage!(PLACE)).chapters.map(({ number }) => number)).toEqual([4])
  fetch.mockResolvedValueOnce(new Response('', { status: 503 }))
  await expect(added.firstPage!(urls[0])).rejects.toMatchObject({ code: 'down' })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(render).not.toHaveBeenCalled()
})

it('leaves the list alone that a site has at an address of its own, and takes what its work page shows', async () => {
  const pages: Record<string, string> = {
    // A list behind a request, behind an address, and one whose chapters are asked for by a number in their row.
    form: '<h1>Harbour</h1><div class="manga-chapters-holder"></div>' + row(12) + row(11),
    address: '<h1>Harbour</h1>' + row(31) + row(30) + '<a href="/manga/harbour/all">Show all chapters</a>',
    numbered: '<h1>Harbour</h1><div data-nonce="x"></div><ul>' + [42, 41].map((n) => `<li data-chapter-id="9${n}"><a href="/x7-9${n}/">Chapter ${n}</a></li>`).join('') + '</ul>'
  }
  const recipes: Record<string, Partial<SiteRecipe>> = {
    form: { chapters: { at: '{url}/ajax/chapters/?t={n}', send: '' } }, address: { chapters: { at: '/manga/{2}/all' } },
    numbered: { chapters: { at: '/ajax?nonce={@data-nonce}&page={n}', chapter: '/?p={@data-chapter-id}' } }
  }
  for (const [name, newest] of [['form', 12], ['address', 31], ['numbered', 42]] as const) {
    const fetch = vi.fn(async (_url: string) => new Response(pages[name]))
    const { chapters } = await madeUp(recipes[name], fetch).firstPage!(PLACE)
    expect([name, chapters[0].number, fetch.mock.calls.map(([url]) => url)]).toEqual([name, newest, [PLACE]])
  }
})

it('asks where the recipe says that a work is, and goes by the rules of that address', async () => {
  const fetch = vi.fn(async (_url: string) => new Response('<h1>Harbour</h1>' + row(7)))
  const service = new SourceService({ connectors: [madeUp({ work: 'https://www.{host}/work/{2}' }, fetch)] })
  const rules = { check: vi.fn(() => true) }
  numbers.close()
  numbers = new ChapterNumbers({ store, rules: rules as never, mayAsk, tell, place: (one, url) => service.workPlace(one, url), ask: (one, url, signal) => service.chapterNumber(one, url, signal) })
  numbers.list([{ ...books[0], url: PLACE }])
  numbers.show([PLACE])
  await tick(1600)
  expect(rules.check).toHaveBeenCalledWith('https://www.harbour.test/work/harbour', expect.anything())
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['https://www.harbour.test/work/harbour'])
  expect(tell).toHaveBeenLastCalledWith(PLACE, '7')
})

it('asks no site whose works and chapters are data at two addresses: the first one names no chapter', () => {
  const connector = madeUp({ work: 'https://api.{host}/work/{2}', chapters: { at: 'https://api.{host}/work/{2}/chapters' } }, async () => new Response('{}'))
  expect(new SourceService({ connectors: [connector] }).eligible(id, PLACE)).toBe(false)
})

it('does not open a chapter that was locked because the first page of its work does not say so', async () => {
  const list = [3, 2, 1].map((n) => `<li class="${n === 3 ? 'locked' : ''}"><a href="/manga/harbour/${n}/">Chapter ${n}</a></li>`).join('')
  const fetch = vi.fn(async (url: string) => new Response(url.endsWith('/3/') ? '<h1>Harbour</h1><p>Nothing here</p>' : '<h1>Harbour</h1>' + list))
  const added = madeUp({}, fetch)
  await added.details(PLACE)
  fetch.mockResolvedValueOnce(new Response('<h1>Harbour</h1>' + row(3) + row(2)))
  await added.firstPage!(PLACE)
  await expect(added.chapterPages(PLACE + '3/')).rejects.toMatchObject({ code: 'locked' })
})

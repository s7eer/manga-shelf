/** Getting the next chapters while nobody waits for anything: in which order, how gently, and when it stops. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KeepAhead, type AheadAnswer, type AheadParts } from '../src/main/keep-ahead'
import { LookupError } from '../src/main/lookup'
import { DEFAULT_PICTURE_BYTES } from '../src/main/picture-store'
import { NoPicture } from '../src/main/web-pictures'
import type { AheadState } from '../src/shared/keep-ahead'
import type { SourceId } from '../src/shared/sources'
import { emptyLibrary, type Chapter, type Library, type Series } from '../src/shared/types'

const MB = 1_000_000
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const NOW = Date.parse('2026-12-24T19:00:00Z')

/** A work on its site with chapters 1 to 9, three pictures each: "a/2/3" is the third picture of its second chapter. */
const work = (slug: string, more: Partial<Chapter> = {}, sourceId: SourceId = 'inkwell'): Series => ({
  id: slug, title: slug, rootPath: `https://${sourceId}.test/${slug}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: Array.from({ length: 9 }, (_, n) => ({ key: String(n + 1), number: n + 1, label: `Chapter ${n + 1}`, file: `https://${sourceId}.test/${slug}/${n + 1}`, variants: [], pageCount: 3, ...more })),
  web: { sourceId, url: `https://${sourceId}.test/${slug}`, thumbnail: null, shelved: true, checkedAt: 1 }
})
const path = (url: string): string => url.replace(/^https:\/\/[^/]+\//, '')

/** Everything around the keeper, played. */
class World implements AheadParts {
  asked: string[] = []
  /** Pictures that are here, by address, with their size. */
  disk = new Map<string, number>()
  /** Lists that are here. */
  lists = new Map<string, string[]>()
  saved = new Set<string>()
  held: { pictures: string[]; chapters: string[] } = { pictures: [], chapters: [] }
  states: AheadState[] = []
  allowance = 1000 * MB
  pictureBytes = 5 * MB
  isBusy = false
  isOnline = true
  counted = false
  kept = true
  wanted = 3
  open = 0
  most = 0
  /** What happens instead of an answer, by path. */
  wrong = new Map<string, Error | 'hangs'>()
  now = (): number => Date.now()
  count = (): number => this.wanted
  known: AheadParts['known'] = async ({ url }) => this.lists.get(url) ?? null
  isSaved: AheadParts['isSaved'] = async ({ url }) => this.saved.has(path(url))
  ask: AheadParts['ask'] = async ({ url, text }): Promise<AheadAnswer> => {
    const wrong = await this.request(url)
    if (wrong) return { ok: false, error: (wrong as LookupError).code }
    const images = text ? [] : [1, 2, 3].map((n) => `${url}/${n}`)
    this.lists.set(url, images)
    return { ok: true, images, ...(text ? { text: true } : {}) }
  }
  fetch: AheadParts['fetch'] = async (_chapter, url, signal) => {
    const wrong = await this.request(url, signal)
    if (wrong) throw wrong
    if (this.kept) this.disk.set(url, this.pictureBytes)
  }
  sizes: AheadParts['sizes'] = async (urls) => urls.map((url) => this.disk.get(url) ?? null)
  hold: AheadParts['hold'] = async (pictures, chapters) => { this.held = { pictures: pictures.map(path), chapters: chapters.map(path) } }
  room = async (): Promise<number> => this.allowance
  busy = (): boolean => this.isBusy
  online = (): boolean => this.isOnline
  isMetered = async (): Promise<boolean> => this.counted
  changed = (state: AheadState): void => { this.states.push(state) }
  get state(): AheadState { return this.states[this.states.length - 1] ?? { ready: [], bytes: 0 } }
  /** One request, half a second long. */
  private async request(url: string, signal?: AbortSignal): Promise<Error | null> {
    this.asked.push(path(url))
    this.most = Math.max(this.most, ++this.open)
    try {
      const wrong = this.wrong.get(path(url))
      await new Promise<void>((resolve, reject) => {
        if (wrong !== 'hangs') setTimeout(resolve, 500)
        signal?.addEventListener('abort', () => reject(new LookupError('cancelled')))
      })
      return wrong instanceof Error ? wrong : null
    } finally {
      this.open--
    }
  }
}

let world: World
let directory: string
let keepers: KeepAhead[]
const start = (more: Partial<ConstructorParameters<typeof KeepAhead>[1]> = {}): KeepAhead => {
  const keeper = new KeepAhead(world, { directory, ...more })
  keepers.push(keeper)
  return keeper
}
/** Reading `works`, the first one last: each at the beginning of `chapter`, with the ones before it read. */
const reading = (works: Series[], chapter = 3, page = 1): Library => ({
  ...emptyLibrary(), series: works,
  progress: Object.fromEntries(works.map(({ id }, index) => [id, { chapterKey: String(chapter), page, variant: null, updatedAt: Date.now() - index * MINUTE }])),
  read: Object.fromEntries(works.map(({ id }) => [id, Array.from({ length: chapter - 1 }, (_, n) => String(n + 1))]))
})
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const ready = (): string => world.state.ready.map(path).join(' ')

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  directory = mkdtempSync(join(tmpdir(), 'keep-ahead-'))
  // It began to do this a month ago.
  writeFileSync(join(directory, 'keep-ahead.json'), JSON.stringify({ version: 1, since: NOW - 30 * DAY, left: {} }))
  world = new World()
  keepers = []
})
afterEach(() => {
  for (const keeper of keepers) keeper.quit()
  vi.useRealTimers()
  rmSync(directory, { recursive: true, force: true })
})

describe('the next chapters', () => {
  it('come one after the other, first the rest of the open one, one request at a time', async () => {
    start().follow(reading([work('a')]))
    await pass(4000)
    expect(world.asked).toEqual([])
    await pass(MINUTE)
    expect(world.asked).toEqual(['a/3', 'a/3/1', 'a/3/2', 'a/3/3', 'a/4', 'a/4/1', 'a/4/2', 'a/4/3', 'a/5', 'a/5/1', 'a/5/2', 'a/5/3', 'a/6', 'a/6/1', 'a/6/2', 'a/6/3'])
    expect(world.most).toBe(1)
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
    expect(world.state.bytes).toBe(60 * MB)
    expect(world.state.waits).toBeUndefined()
  })

  it('leave out what is here already, and what comes before the page that is open', async () => {
    world.lists.set('https://inkwell.test/a/4', ['x', 'y'])
    world.disk.set('x', MB)
    start().follow(reading([work('a')], 3, 3))
    await pass(MINUTE)
    expect(world.asked.slice(0, 5)).toEqual(['a/3', 'a/3/3', 'y', 'a/5', 'a/5/1'])
    // Its first two pages are not here, so it cannot be read without a connection.
    expect(ready()).toBe('a/4 a/5 a/6')
  })

  it('go on with the one after them when reading goes on, and let go of what was read', async () => {
    const keeper = start()
    keeper.follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.held.chapters).toEqual(['a/3', 'a/4', 'a/5', 'a/6'])
    world.asked = []
    keeper.follow(reading([work('a')], 4))
    await pass(MINUTE)
    expect(world.asked).toEqual(['a/7', 'a/7/1', 'a/7/2', 'a/7/3'])
    expect(world.held.chapters).toEqual(['a/4', 'a/5', 'a/6', 'a/7'])
    expect(world.held.pictures.slice(0, 4)).toEqual(['a/4/1', 'a/4/2', 'a/4/3', 'a/5/1'])
    expect(ready()).toBe('a/4 a/5 a/6 a/7')
  })

  it('are not looked for again with every page that is turned', async () => {
    const keeper = start()
    keeper.follow(reading([work('a')]))
    await pass(MINUTE)
    const told = world.states.length
    for (const page of [2, 3]) { keeper.follow(reading([work('a')], 3, page)); await pass(MINUTE) }
    expect(world.asked).toHaveLength(16)
    expect(world.states).toHaveLength(told)
  })

  it('of the work that was read last come first', async () => {
    start().follow(reading([work('b'), work('a')]))
    await pass(MINUTE)
    expect([...new Set(world.asked.map((name) => name[0]))]).toEqual(['b', 'a'])
  })

  it('that somebody saved are not fetched, and are not theirs to count', async () => {
    world.saved.add('a/4')
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked.some((name) => name.startsWith('a/4'))).toBe(false)
    expect(ready()).toBe('a/3 a/5 a/6')
  })

  it('that somebody saves later on are theirs from then on', async () => {
    const keeper = start()
    keeper.follow(reading([work('a')]))
    await pass(MINUTE)
    world.saved.add('a/5')
    expect((await keeper.state()).ready.map(path)).toEqual(['a/3', 'a/4', 'a/6'])
    expect(world.held.chapters).toEqual(['a/3', 'a/4', 'a/6'])
    expect(world.asked).toHaveLength(16)
  })

  it('that somebody downloads while they are waited for are not fetched a second time', async () => {
    start().follow(reading([work('a')]))
    await pass(7500)
    expect(world.asked.at(-1)).toMatch(/^a\/[34]/)
    // The page of the work is not open, so nobody asks what is here.
    world.saved.add('a/5')
    await pass(MINUTE)
    expect(world.asked.filter((name) => name.startsWith('a/5'))).toEqual([])
    expect(ready()).toBe('a/3 a/4 a/6')
    expect(world.held.chapters).toEqual(['a/3', 'a/4', 'a/6'])
  })

  it('of a novel are texts, with their pictures', async () => {
    world.lists.set('https://larkspur.test/n/4', ['https://larkspur.test/n/4/map'])
    start().follow(reading([work('n', { kind: 'text' }, 'larkspur')]))
    await pass(MINUTE)
    expect(world.asked).toEqual(['n/3', 'n/4/map', 'n/5', 'n/6'])
    expect(ready()).toBe('n/3 n/4 n/5 n/6')
  })

  it('of a novel come with every picture of the open chapter too: its place is a paragraph and no page', async () => {
    world.lists.set('https://larkspur.test/n/3', ['https://larkspur.test/n/3/map'])
    start().follow(reading([work('n', { kind: 'text', pageCount: 60 }, 'larkspur')], 3, 40))
    await pass(MINUTE)
    expect(world.asked).toEqual(['n/3/map', 'n/4', 'n/5', 'n/6'])
    expect(ready()).toBe('n/3 n/4 n/5 n/6')
  })

  it('begin a few seconds after a chapter was opened, so that leafing through chapters fetches nothing', async () => {
    const keeper = start()
    for (const chapter of [2, 3, 4, 5]) { keeper.follow(reading([work('a')], chapter)); await pass(3000) }
    expect(world.asked).toEqual([])
    await pass(3000)
    expect(world.asked[0]).toBe('a/5')
  })

  it('that are not next any more are let go of at once', async () => {
    const keeper = start()
    keeper.follow(reading([work('a')]))
    await pass(9000)
    const last = world.asked[world.asked.length - 1]
    expect(world.open).toBe(1)
    keeper.follow(reading([work('a')], 8))
    await pass(100)
    expect(world.open).toBe(0)
    await pass(MINUTE)
    expect(world.asked[world.asked.indexOf(last) + 1]).toBe('a/8')
    expect(world.held.chapters).toEqual(['a/8', 'a/9'])
  })
})

describe('after a start', () => {
  it('they go on where they stopped', async () => {
    const first = start()
    first.follow(reading([work('a')]))
    await pass(7500)
    expect(world.open).toBe(1)
    first.quit()
    const before = world.asked.length
    expect(before).toBeGreaterThan(3)
    await pass(MINUTE)
    expect(world.asked).toHaveLength(before)
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    // The picture that was on its way comes once more, nothing else.
    expect(world.asked).toHaveLength(17)
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
  })

  it('what is here is known as soon as somebody asks, before anything is fetched', async () => {
    const urls = [1, 2].map((n) => `https://inkwell.test/a/4/${n}`)
    world.lists.set('https://inkwell.test/a/4', urls)
    for (const url of urls) world.disk.set(url, MB)
    const keeper = start({ firstMs: 20_000 })
    keeper.follow(reading([work('a')]))
    expect((await keeper.state()).ready.map(path)).toEqual(['a/4'])
    expect(world.held.chapters[0]).toBe('a/3')
    await pass(19_000)
    expect(world.asked).toEqual([])
    await pass(2000)
    expect(world.asked).not.toEqual([])
  })

  it('nothing is let go of before the library is open, whoever asks what is here', async () => {
    const holds: string[][] = []
    world.hold = async (pictures) => { holds.push(pictures) }
    const keeper = start()
    expect(await keeper.state()).toEqual({ ready: [], bytes: 0 })
    expect(holds).toEqual([])
    keeper.follow(emptyLibrary())
    await pass(4000)
    expect(holds).toEqual([[]])
  })

  it('nothing is let go of before all of them were looked at, also when somebody goes elsewhere meanwhile', async () => {
    const url = 'https://inkwell.test/a/8'
    world.lists.set(url, [`${url}/1`])
    world.disk.set(`${url}/1`, MB)
    const { known, hold } = world
    // A slow drive.
    world.known = async (chapter) => { await new Promise((done) => setTimeout(done, 400)); return known(chapter) }
    const holds: string[][] = []
    world.hold = async (pictures, chapters) => { holds.push(pictures.map(path)); await hold(pictures, chapters) }
    const keeper = start({ firstMs: 20_000 })
    keeper.follow(reading([work('a')]))
    await pass(3500)
    keeper.follow(reading([work('a')], 8))
    await pass(5000)
    expect(holds).toEqual([['a/8/1']])
  })

  it('works that were read before the app did this do not count', async () => {
    rmSync(join(directory, 'keep-ahead.json'))
    const old = reading([work('a')])
    old.progress.a.updatedAt = NOW - DAY
    const keeper = start()
    keeper.follow(old)
    await pass(MINUTE)
    expect(world.asked).toEqual([])
    // And the day it began is kept.
    keeper.quit()
    await pass(DAY)
    const fresh = reading([work('a')])
    fresh.progress.a.updatedAt = NOW + 1000
    start().follow(fresh)
    await pass(MINUTE)
    expect(world.asked).not.toEqual([])
  })

  it('a clock that was wrong once does not keep it from working', async () => {
    writeFileSync(join(directory, 'keep-ahead.json'), JSON.stringify({ version: 1, since: NOW + 400 * DAY }))
    const keeper = start()
    await pass(1000)
    keeper.follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked).not.toEqual([])
  })
})

describe('a clock that is set back', () => {
  it('by hours does not stop it for as long', async () => {
    const keeper = start({ firstMs: 20_000 })
    keeper.follow(reading([work('a')]))
    await pass(1000)
    vi.setSystemTime(NOW - 3 * 60 * MINUTE)
    await pass(MINUTE)
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
  })

  it('by months does not make it look all the time', async () => {
    for (const n of [3, 4, 5, 6]) world.wrong.set(`a/${n}`, new LookupError('locked'))
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    vi.setSystemTime(NOW - 60 * DAY)
    await pass(DAY)
    const waits = vi.spyOn(globalThis, 'setTimeout')
    await pass(MINUTE)
    expect(waits.mock.calls.length).toBeLessThan(5)
    waits.mockRestore()
  })
})

describe('it waits', () => {
  it('while somebody waits for an answer of a site', async () => {
    world.isBusy = true
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked).toEqual([])
    world.isBusy = false
    await pass(2000)
    expect(world.asked[0]).toBe('a/3')
  })

  it('on a metered connection, says so, and goes on when it is another one', async () => {
    world.counted = true
    start().follow(reading([work('a')]))
    await pass(5 * MINUTE)
    expect(world.asked).toEqual([])
    expect(world.state.waits).toBe('metered')
    world.counted = false
    await pass(2 * MINUTE)
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
    expect(world.state.waits).toBeUndefined()
  })

  it('in the middle of a chapter too when the connection becomes a metered one', async () => {
    start().follow(reading([work('a')]))
    await pass(7000)
    world.counted = true
    await pass(1000)
    const before = world.asked.length
    await pass(MINUTE)
    expect(world.asked).toHaveLength(before)
    expect(world.state.waits).toBe('metered')
  })

  it('without a connection, and is quick to use the next one', async () => {
    world.isOnline = false
    start().follow(reading([work('a')]))
    await pass(5 * MINUTE)
    expect(world.asked).toEqual([])
    expect(world.state.waits).toBe('offline')
    world.isOnline = true
    await pass(11_000)
    expect(world.asked).not.toEqual([])
  })

  it('no longer than the line is broken, however often it broke before', async () => {
    start().follow(reading([work('a')]))
    await pass(8500)
    const before = world.asked.length
    // Everything on its way fails, and for a while Windows still believes in the connection.
    for (const n of [3, 4, 5, 6]) for (const page of ['', '/1', '/2', '/3']) world.wrong.set(`a/${n}${page}`, new LookupError('offline'))
    await pass(4 * MINUTE)
    expect(world.asked.length - before).toBeLessThan(8)
    world.isOnline = false
    await pass(11_000)
    expect(world.state.waits).toBe('offline')
    world.wrong.clear()
    world.isOnline = true
    await pass(25_000)
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
  })

  it.each(['timeout', 'down'] as const)('for a silent site (%s), longer each time, and takes the works of others meanwhile', async (why) => {
    for (const n of [3, 4, 5, 6]) world.wrong.set(`a/${n}`, new LookupError(why))
    start().follow(reading([work('a'), work('b', {}, 'lotus')]))
    await pass(20_000)
    expect(ready()).toBe('b/3 b/4 b/5 b/6')
    await pass(9 * MINUTE)
    const tries = world.asked.filter((name) => name.startsWith('a'))
    expect(tries.length).toBeLessThan(10)
    expect(world.state.waits).toBe('site')
    world.wrong.clear()
    await pass(3 * MINUTE)
    expect(world.state.ready).toHaveLength(8)
  })

  it('for a site that asks for a pause much longer', async () => {
    world.wrong.set('a/3', new LookupError('rate-limited'))
    start().follow(reading([work('a')]))
    await pass(50_000)
    expect(world.asked).toEqual(['a/3'])
  })
})

describe('what cannot be had', () => {
  it('a locked chapter is asked for once, and not again on the same day, also after a start', async () => {
    world.wrong.set('a/4', new LookupError('locked'))
    const keeper = start()
    keeper.follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked.filter((name) => name === 'a/4')).toHaveLength(1)
    expect(ready()).toBe('a/3 a/5 a/6')
    expect(world.state.waits).toBeUndefined()
    keeper.quit()
    const second = start()
    second.follow(reading([work('a')]))
    await pass(10 * MINUTE)
    expect(world.asked.filter((name) => name === 'a/4')).toHaveLength(1)
    expect(JSON.parse(readFileSync(join(directory, 'keep-ahead.json'), 'utf8')).left).toHaveProperty(['https://inkwell.test/a/4'])
    second.quit()
    await pass(DAY)
    world.wrong.clear()
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked.filter((name) => name === 'a/4')).toHaveLength(2)
  })

  it('a site that asks for a proof of being human is left alone altogether', async () => {
    world.wrong.set('a/3', new LookupError('human-check'))
    start().follow(reading([work('a'), work('c'), work('b', {}, 'lotus')]))
    await pass(5 * MINUTE)
    expect(world.asked.filter((name) => !name.startsWith('b'))).toEqual(['a/3'])
    expect(ready()).toBe('b/3 b/4 b/5 b/6')
  })

  it('a chapter without pages, which may be the sign-in page of a hotel, is asked for again after ten minutes', async () => {
    const { ask } = world
    let hotel = true
    world.ask = async (chapter) => { const answer = await ask(chapter); if (hotel) world.lists.clear(); return hotel ? { ok: true, images: [] } : answer }
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked).toEqual(['a/3', 'a/4', 'a/5', 'a/6'])
    hotel = false
    await pass(11 * MINUTE)
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
  })

  it('a page that its site does not have is left out, and its chapter does not count as ready', async () => {
    world.wrong.set('a/4/2', new LookupError('not-found'))
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked.filter((name) => name === 'a/4/2')).toHaveLength(1)
    expect(ready()).toBe('a/3 a/5 a/6')
    expect([...world.disk.keys()].map(path)).toContain('a/4/3')
  })

  it('a picture that its site does not have is no reason to hold back the text it stands in', async () => {
    world.lists.set('https://larkspur.test/n/4', ['https://larkspur.test/n/4/map'])
    world.wrong.set('n/4/map', new LookupError('not-found'))
    start().follow(reading([work('n', { kind: 'text' }, 'larkspur')]))
    await pass(MINUTE)
    expect(world.asked.filter((name) => name === 'n/4/map')).toHaveLength(1)
    expect(ready()).toBe('n/3 n/4 n/5 n/6')
    // Also after a start without a connection, when nobody can ask for it.
    world.isOnline = false
    const later = start()
    later.follow(reading([work('n', { kind: 'text' }, 'larkspur')]))
    expect((await later.state()).ready.map(path)).toEqual(['n/3', 'n/4', 'n/5', 'n/6'])
  })

  it('a chapter that was replaced on its site is taken as it is now', async () => {
    const chapter = 'https://inkwell.test/a/4'
    // The list is an old one. Asking for its first picture brings the new list (SourceService.renew).
    world.lists.set(chapter, [`${chapter}/old1`, `${chapter}/old2`])
    world.wrong.set('a/4/old1', new LookupError('not-found'))
    world.wrong.set('a/4/old2', new LookupError('not-found'))
    const { fetch } = world
    world.fetch = (kept, url, signal) => { if (url.endsWith('old1')) world.lists.set(chapter, [1, 2, 3].map((n) => `${chapter}/${n}`)); return fetch(kept, url, signal) }
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.asked.filter((name) => name.startsWith('a/4'))).toEqual(['a/4/old1', 'a/4/1', 'a/4/2', 'a/4/3'])
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
    expect(world.held.pictures).toContain('a/4/3')
  })

  it('a chapter that has as many pages as before, under other addresses, is held as it is now', async () => {
    const chapter = 'https://inkwell.test/a/6'
    world.lists.set(chapter, [1, 2, 3].map((n) => `${chapter}/old${n}`))
    world.wrong.set('a/6/old1', new LookupError('not-found'))
    const { fetch } = world
    world.fetch = (kept, url, signal) => { if (url.endsWith('old1')) world.lists.set(chapter, [1, 2, 3].map((n) => `${chapter}/${n}`)); return fetch(kept, url, signal) }
    start().follow(reading([work('a')]))
    await pass(MINUTE)
    expect(world.held.pictures.filter((name) => name.startsWith('a/6'))).toEqual(['a/6/1', 'a/6/2', 'a/6/3'])
  })

  it('words in place of a picture are a site that wants a pause', async () => {
    world.wrong.set('a/3/1', new NoPicture())
    start().follow(reading([work('a')]))
    await pass(50_000)
    expect(world.asked).toEqual(['a/3', 'a/3/1'])
    world.wrong.clear()
    await pass(5 * MINUTE)
    expect(ready()).toBe('a/3 a/4 a/5 a/6')
  })

  it('a picture that hangs again and again while others come is given up with its chapter', async () => {
    world.wrong.set('a/4/1', new LookupError('timeout'))
    start().follow(reading([work('a')]))
    await pass(60 * MINUTE)
    expect(world.asked.filter((name) => name === 'a/4/1').length).toBeLessThan(8)
    expect(ready()).toBe('a/3 a/5 a/6')
  })
})

describe('room', () => {
  it('is half of what may be kept: the nearest chapters of the work read last have it', async () => {
    // 15 MB a chapter: 80 MB are five of them.
    world.allowance = 160 * MB
    start().follow(reading([work('a'), work('b')]))
    await pass(2 * MINUTE)
    expect(ready()).toBe('a/3 a/4 a/5 a/6 b/3')
    expect(world.asked).toHaveLength(20)
    expect(world.held.chapters).toEqual(['a/3', 'a/4', 'a/5', 'a/6', 'b/3'])
    expect(world.state.waits).toBe('room')
  })

  it('that is used up by many works is no trouble anybody has to hear of', async () => {
    world.allowance = DEFAULT_PICTURE_BYTES
    world.pictureBytes = 20 * MB
    start().follow(reading(['a', 'b', 'c'].map((name) => work(name))))
    await pass(3 * MINUTE)
    // 60 MB a chapter: of the 537 MB eight have room.
    expect(ready()).toBe('a/3 a/4 a/5 a/6 b/3 b/4 b/5 b/6')
    expect(world.state.waits).toBeUndefined()
  })

  it('that is not there on a full drive: nothing is fetched that cannot stay', async () => {
    world.allowance = 0
    start().follow(reading([work('a')]))
    await pass(5 * MINUTE)
    expect(world.asked).toEqual([])
    expect(world.state.waits).toBe('room')
  })

  it('pictures that are not there after they were fetched are not fetched for ever, and those of other sites still come', async () => {
    const { fetch } = world
    world.fetch = async (kept, url, signal) => { world.kept = !url.includes('/a/'); await fetch(kept, url, signal) }
    start().follow(reading([work('a'), work('b', {}, 'lotus')]))
    await pass(9 * MINUTE)
    expect(world.asked.filter((name) => name.startsWith('a/'))).toEqual(['a/3', 'a/3/1', 'a/3/2', 'a/3/3'])
    expect(ready()).toBe('b/3 b/4 b/5 b/6')
    await pass(DAY)
    expect(world.asked.filter((name) => name.startsWith('a/')).length).toBeLessThan(18)
  })
})

describe('the choice', () => {
  it('none: nothing is fetched, and nothing is held', async () => {
    const keeper = start()
    keeper.follow(reading([work('a')]))
    await pass(MINUTE)
    world.wanted = 0
    keeper.chosen()
    await pass(1000)
    expect(world.held).toEqual({ pictures: [], chapters: [] })
    expect(world.state).toEqual({ ready: [], bytes: 0 })
    world.asked = []
    keeper.follow(reading([work('a')], 5))
    await pass(MINUTE)
    expect(world.asked).toEqual([])
    world.wanted = 3
    keeper.chosen()
    await pass(MINUTE)
    expect(ready()).toBe('a/5 a/6 a/7 a/8')
  })

  it('all pictures were cleared: it begins again when somebody reads on', async () => {
    const keeper = start()
    keeper.follow(reading([work('a')]))
    await pass(MINUTE)
    world.disk.clear()
    world.lists.clear()
    keeper.forget()
    world.asked = []
    keeper.follow(reading([work('a')], 3, 2))
    await pass(10 * MINUTE)
    expect(world.asked).toEqual([])
    expect(world.state).toEqual({ ready: [], bytes: 0 })
    keeper.follow(reading([work('a')], 4))
    await pass(MINUTE)
    expect(ready()).toBe('a/4 a/5 a/6 a/7')
  })
})

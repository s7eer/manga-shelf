/** The next chapters through the real line, service and stores of the app; only the sites are played. */
import type { IpcMain } from 'electron'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KeepAhead } from '../src/main/keep-ahead'
import { registerKeepAhead } from '../src/main/keep-ahead-ipc'
import { LookupError } from '../src/main/lookup'
import { SiteTexts } from '../src/main/novel/site-texts'
import { PageLists } from '../src/main/page-lists'
import { PictureStore } from '../src/main/picture-store'
import { SavedChapters } from '../src/main/saved-chapters'
import { BaseConnector, type SourceFetcher } from '../src/main/sources/base'
import { SourceService } from '../src/main/sources/service'
import { WebPictures } from '../src/main/web-pictures'
import type { AheadState } from '../src/shared/keep-ahead'
import type { NovelText } from '../src/shared/novel'
import type { SourceInfo } from '../src/shared/sources'
import { emptyLibrary, type AppSettings, type Library } from '../src/shared/types'
import { jpeg } from './picture-bytes'

/** Hands out the addresses of its pictures anew with every visit, and they stop working after the next one. */
class KeySite extends BaseConnector {
  readonly info: SourceInfo = { id: 'custom:keys.test', name: 'Keys', baseUrl: 'https://keys.test', language: 'en', hasSearch: false }
  readonly imageHostSuffixes = []
  visits = 0
  asked: string[] = []
  browse = async (): Promise<never> => { throw new Error('not here') }
  search = this.browse
  details = this.browse
  chapterPages = async (chapterUrl: string) => {
    this.asked.push(chapterUrl.split('/').pop()!)
    if (chapterUrl.endsWith('/5')) throw new LookupError('locked')
    if (chapterUrl.endsWith('/7')) return { chapterUrl, images: [], text: true as const }
    this.visits++
    return { chapterUrl, images: [1, 2, 3].map((page) => `https://cdn.elsewhere.test/${chapterUrl.split('/').pop()}/${page}.jpg?key=${this.visits}`) }
  }
  novelChapter = async (chapterUrl: string): Promise<NovelText> => {
    this.asked.push(`text ${chapterUrl.split('/').pop()}`)
    return { title: 'x', lang: 'en', dir: 'ltr', blocks: [{ k: 'p', t: 'It rained.' }, { k: 'img', src: `manga://web/${encodeURIComponent('https://cdn.elsewhere.test/map.jpg')}` }] }
  }
}

const WORK = 'https://keys.test/w'
/** Reading chapter `at` of a work on its shelf, after the one before it. */
const reading = (at: number, text = false): Library => ({
  ...emptyLibrary(),
  series: [{
    id: 'w', title: 'W', rootPath: WORK, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
    chapters: Array.from({ length: 10 }, (_, n) => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `${WORK}/${n}`, variants: [], pageCount: 3, ...(text ? { kind: 'text' as const } : {}) })),
    web: { sourceId: 'custom:keys.test', url: WORK, thumbnail: null, shelved: true, checkedAt: 1 }
  }],
  progress: { w: { chapterKey: String(at), page: 1, variant: null, updatedAt: Date.now() } },
  read: { w: [String(at - 1)] }
})

let directory: string
let running: KeepAhead[]
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'keep-ahead-')); running = [] })
afterEach(() => { for (const keeper of running) keeper.quit(); rmSync(directory, { recursive: true, force: true }) })

/** One start of the app. */
function app(online = true) {
  const pictures: string[] = []
  let site!: KeySite
  const fetch: SourceFetcher = async (url, { signal }) => {
    signal.throwIfAborted()
    if (!online) throw new TypeError('net::ERR_INTERNET_DISCONNECTED')
    pictures.push(url.replace('https://cdn.elsewhere.test/', ''))
    // A key is good until the chapter was asked for twice more.
    const key = Number(/key=(\d+)/.exec(url)?.[1] ?? site.visits)
    if (site.visits - key > 1) return new Response('', { status: 403 })
    const bytes = jpeg(800, 1200, 30_000)
    return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-length': String(bytes.length) } })
  }
  site = new KeySite({ fetch, minIntervalMs: 0 }, 'https://keys.test')
  if (!online) site.chapterPages = async () => { throw new TypeError('net::ERR_INTERNET_DISCONNECTED') }
  const texts = new SiteTexts(join(directory, 'texts'))
  const saved = new SavedChapters(directory)
  const service = new SourceService({ connectors: [site], saved, texts, calmMs: 30 })
  const store = new PictureStore({ directory: join(directory, 'pictures'), holds: true, freeBytes: async () => 100e9 })
  const lists = new PageLists(join(directory, 'lists'), { holds: true })
  service.lists = lists
  service.pictures = new WebPictures({ store, open: (url, request) => service.openImage(url, request), nameOf: (url) => service.pictureName(url), busy: service.busy })
  const handlers = new Map<string, (event: unknown, ...rest: unknown[]) => unknown>()
  let settings: AppSettings = { gpuAcceleration: false, autoLookupOnline: true, autoUpdate: true }
  const keeper = registerKeepAhead({ handle: (name: string, work: () => unknown) => { handlers.set(name, work) } } as unknown as IpcMain, {
    service, store, lists, saved, texts, settings: () => settings, choose: (count) => (settings = { ...settings, keepAhead: count }), online: () => online, metered: () => false, tell: () => {}
  }, { directory, quietMs: 20, gapMs: 0 })
  running.push(keeper)
  const state = (): Promise<AheadState> => handlers.get('keep-ahead:state')!(null) as Promise<AheadState>
  /** The chapters that are ready, by number, once there are this many. */
  const ready = async (count: number): Promise<string> => {
    for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((done) => setTimeout(done, 50))) {
      const { ready: urls } = await state()
      if (urls.length >= count) return urls.map((url) => url.split('/').pop()).join(' ')
    }
    return 'not in time'
  }
  return { site, service, keeper, pictures, state, ready, choose: (on: unknown) => handlers.get('keep-ahead:choose')!(null, on) as AppSettings }
}
/** A chapter as its reader gets it: which pages come. */
const read = async ({ service }: Pick<ReturnType<typeof app>, 'service'>, chapter: number): Promise<number[]> => {
  const list = await service.chapterPages('custom:keys.test', `${WORK}/${chapter}`, { atOnce: true })
  const pages = list.ok ? await Promise.all(list.value.images.map((url) => service.fetchImageBytes(url).then((picture) => picture?.bytes.length ?? 0, () => 0))) : []
  return pages
}

describe('the next chapters of a site', () => {
  it('can be read without a connection after a new start, though the site changes the addresses of its pictures all the time', async () => {
    const first = app()
    first.keeper.follow(reading(1))
    expect(await first.ready(4)).toBe('1 2 3 4')
    // One question for each chapter, one for each picture.
    expect(first.site.asked).toEqual(['1', '2', '3', '4'])
    expect(first.pictures).toHaveLength(12)
    // The next one is opened a quarter of an hour later: its site is asked again, and names its pictures anew.
    const before = first.pictures.length
    const later = Date.now() + 16 * 60_000
    const { now } = Date
    Date.now = () => later
    try {
      expect(await read(first, 2)).toEqual([30_000, 30_000, 30_000])
      await new Promise((done) => setTimeout(done, 100))
      expect(first.site.asked).toEqual(['1', '2', '3', '4', '2'])
    } finally {
      Date.now = now
    }
    expect(first.pictures).toHaveLength(before)
    first.keeper.quit()

    const offline = app(false)
    offline.keeper.follow(reading(2))
    expect(await offline.ready(3)).toBe('2 3 4')
    for (const chapter of [2, 3, 4]) expect(await read(offline, chapter)).toEqual([30_000, 30_000, 30_000])
    expect(await read(offline, 6)).toEqual([])
  }, 30_000)

  it('leave out the one its site keeps locked, and take one that turns out to be of a novel as what it is', async () => {
    const at = app()
    at.keeper.follow(reading(4))
    expect(await at.ready(3)).toBe('4 6 7')
    expect(at.site.asked).toEqual(['4', '5', '6', '7', 'text 7'])
    // It is ready as soon as its text is here; the picture in it follows.
    await vi.waitFor(() => expect(at.pictures.at(-1)).toBe('map.jpg'), 5000)
    expect((await at.service.novelChapter('custom:keys.test', `${WORK}/7`)).ok).toBe(true)
    expect(at.site.asked).toHaveLength(5)
  }, 30_000)

  it('of a novel are asked for as texts', async () => {
    const at = app()
    at.keeper.follow(reading(1, true))
    expect(await at.ready(4)).toBe('1 2 3 4')
    expect(at.site.asked).toEqual(['text 1', 'text 2', 'text 3', 'text 4'])
    await vi.waitFor(() => expect(at.pictures).toEqual(['map.jpg']), 5000)
  }, 30_000)

  it('go on from the pages that are here after the app was closed, with addresses that have stopped working meanwhile', async () => {
    const chapterUrl = `${WORK}/2`
    const old = [1, 2, 3].map((page) => `https://cdn.elsewhere.test/2/${page}.jpg?key=0`)
    await new PageLists(join(directory, 'lists')).write({ chapterUrl, images: old })
    await new PictureStore({ directory: join(directory, 'pictures'), freeBytes: async () => 100e9 }).write(old[0], jpeg(800, 1200, 30_000))
    const at = app()
    at.site.visits = 7
    // The list was given out yesterday.
    const { utimesSync, readdirSync } = await import('node:fs')
    for (const name of readdirSync(join(directory, 'lists'))) utimesSync(join(directory, 'lists', name), Date.now() / 1000 - 86_400, Date.now() / 1000 - 86_400)
    at.keeper.follow(reading(1))
    expect(await at.ready(4)).toBe('1 2 3 4')
    expect(at.pictures.filter((path) => path.startsWith('2/1.jpg'))).toEqual([])
    // Asked for by the old address, then by the one the site gives out now.
    expect(at.pictures.filter((path) => path.startsWith('2/2.jpg')).map((path) => path.split('key=')[1])).toEqual(['0', '9'])
    expect(await read(at, 2)).toEqual([30_000, 30_000, 30_000])
  }, 30_000)

  it('are not fetched when somebody does not want them', async () => {
    const at = app()
    expect(at.choose(false)).toMatchObject({ keepAhead: 0 })
    at.keeper.follow(reading(1))
    await new Promise((done) => setTimeout(done, 300))
    expect(at.site.asked).toEqual([])
    at.choose(true)
    expect(await at.ready(4)).toBe('1 2 3 4')
    expect(() => at.choose('yes')).toThrow()
  }, 30_000)

  it('saved on purpose are left to their folder', async () => {
    const folder = join(directory, 'Chapter 2')
    writeFileSync(join(directory, 'saved-chapters.json'), JSON.stringify({ version: 1, chapters: [{ sourceId: 'custom:keys.test', workUrl: WORK, chapterUrl: `${WORK}/2`, folder }] }))
    const { mkdirSync } = await import('node:fs')
    mkdirSync(folder)
    const at = app()
    at.keeper.follow(reading(1))
    expect(await at.ready(3)).toBe('1 3 4')
    expect(at.site.asked).toEqual(['1', '3', '4'])
  }, 30_000)
})

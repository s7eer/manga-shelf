/** The work on pages behind the reader: a helper that never answers, pages that were turned past, and what is kept in memory meanwhile. */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TILES_PER_REQUEST, type ChapterTranslation, type TranslateReply, type TranslateRequest } from '../src/shared/translate'
import { DEFAULT_TRANSLATE_PREFS, type TranslatePrefs } from '../src/shared/translate-prefs'

/** Modules of the page: their types belong to the other half of the project. */
const PAGE = '../src/renderer/src/translate/'
const made = vi.hoisted(() => ({ overlays: 0 }))
vi.mock('../src/renderer/src/translate/overlay', () => ({ makeOverlay: async () => { made.overlays++; return [] } }))
vi.mock('../src/renderer/src/translate/page-image', () => ({
  openPage: async () => ({ width: 1000, height: 1600, close: () => {}, part: () => { throw new Error('No picture is drawn here.') } }),
  pageTiles: async () => [{ slice: { top: 0, height: 1600 }, tile: { width: 1000, height: 1600, jpeg: new Uint8Array(64) } }]
}))

interface Store {
  translate(reader: { sourceUrl: string; pageCount: number }, title: { work: string; chapter: string }, current: number, translator: 'claude'): Promise<void>
  prepare(reader: { sourceUrl: string; pageCount: number }, page: number): void
  put(url: string, doc: ChapterTranslation | null): void
  freeOverlays(): void
}

beforeEach(() => { vi.resetModules(); made.overlays = 0 })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('the helper that cleans pages', () => {
  it('is given up when it never answers, and the next page gets a new one', async () => {
    vi.useFakeTimers()
    let started = 0, ended = 0
    vi.stubGlobal('window', { setTimeout, clearTimeout })
    vi.stubGlobal('Worker', class {
      onmessage: ((event: { data: unknown }) => void) | null = null
      private readonly answers = started++ > 0
      postMessage(): void { if (this.answers) this.onmessage?.({ data: { placements: [] } }) }
      terminate(): void { ended++ }
    })
    const { cleanPage } = await import(`${PAGE}clean-page`) as { cleanPage(image: object, lines: unknown[], unit: number): Promise<unknown> }
    const image = (): object => ({ width: 4, height: 4, data: new Uint8ClampedArray(64) })
    const first = cleanPage(image(), [], 1).then(() => 'answered', () => 'given up'), second = cleanPage(image(), [], 1)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(await Promise.race([first, Promise.resolve('waiting')])).toBe('given up')
    expect(await second).toEqual([])
    expect([started, ended > 0]).toEqual([2, true])
  })
})

describe('the pages of a chapter', () => {
  const reader = { sourceUrl: 'https://a.test/1', pageCount: TILES_PER_REQUEST + 1 }
  const load = async (): Promise<Store> => (await import(`${PAGE}store`) as { translationStore: Store }).translationStore

  it('are not lettered any more once nobody looks at them', async () => {
    let choose: (value: unknown) => void = () => {}
    vi.stubGlobal('window', { mangaShelf: { loadMends: async () => ({ kept: [], shown: [] }), getTranslatePrefs: () => new Promise((resolve) => { choose = resolve }) } })
    const store = await load(), look = async (leave: boolean): Promise<number> => {
      store.put(reader.sourceUrl, { version: 1, pageCount: reader.pageCount, pages: { 1: [{ box: [0.1, 0.1, 0.4, 0.2], text: 'مرحبا' }] } })
      store.prepare(reader, 1)
      if (leave) store.freeOverlays()
      choose({ font: 'baloo', size: 'medium' })
      await new Promise((resolve) => setTimeout(resolve, 0))
      return made.overlays
    }
    expect(await look(true)).toBe(0)
    expect(await look(false)).toBe(1)
  })
  it('are lettered again when another font or size is chosen in another window', async () => {
    let prefs: TranslatePrefs = { ...DEFAULT_TRANSLATE_PREFS }
    let tell: (prefs: TranslatePrefs) => void = () => {}
    vi.stubGlobal('window', { mangaShelf: {
      loadMends: async () => ({ kept: [], shown: [] }),
      getTranslatePrefs: async () => prefs,
      onTranslatePrefsChanged: (listener: (prefs: TranslatePrefs) => void) => { tell = listener; return () => {} }
    } })
    const store = await load()
    store.put(reader.sourceUrl, { version: 1, pageCount: reader.pageCount, pages: { 1: [{ box: [0.1, 0.1, 0.4, 0.2], text: 'Hello' }] } })
    store.prepare(reader, 1)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(made.overlays).toBe(1)
    prefs = { ...prefs, font: 'plex' }
    tell(prefs)
    store.prepare(reader, 1)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(made.overlays).toBe(2)
  })
  it('do not stay in memory as they were sent, while others are still being translated', async () => {
    setFlagsFromString('--expose_gc')
    const gc = runInNewContext('gc') as () => void
    let sent: WeakRef<Uint8Array>[] = [], more: () => void = () => {}, answer: (reply: TranslateReply) => void = () => {}
    const second = new Promise<void>((resolve) => { more = resolve })
    vi.stubGlobal('window', { mangaShelf: {
      loadTranslation: async () => null, onPageArrival: () => () => {}, saveTranslation: async () => {}, cancelTranslation: () => {},
      translatePages: ({ tiles }: TranslateRequest): Promise<TranslateReply> => {
        if (!sent.length) { sent = tiles.map(({ jpeg }) => new WeakRef(jpeg)); return Promise.resolve({ ok: true, tiles: tiles.map(() => []), names: [] }) }
        more()
        return new Promise((resolve) => { answer = resolve })
      }
    } })
    const store = await load(), run = store.translate(reader, { work: 'Road', chapter: '1' }, 1, 'claude')
    await second
    expect(sent).toHaveLength(TILES_PER_REQUEST)
    let alive = sent.length
    for (let tries = 0; tries < 10 && alive; tries++) { await new Promise((resolve) => setTimeout(resolve, 0)); gc(); alive = sent.filter((one) => one.deref()).length }
    expect(alive).toBe(0)
    answer({ ok: true, tiles: [[]], names: [] })
    await run
  })
})

/** Bubbles that are mended one after the other, while the rest of the app goes on: nothing that was written or answered gets lost. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Mend, MendRequest, MendsOfChapter } from '../src/shared/mends'
import type { Box, ChapterTranslation, TranslatedLine, TranslateReply } from '../src/shared/translate'

const WHOLE: Box = [0, 0, 1, 1]
vi.mock('../src/renderer/src/translate/mend-piece', () => ({ cutPiece: async () => ({ place: WHOLE, turn: 0, tile: { width: 1000, height: 1600, jpeg: new Uint8Array([1]) } }) }))
vi.mock('../src/renderer/src/translate/overlay', () => ({ makeOverlay: async () => [] }))
vi.mock('../src/renderer/src/translate/page-image', () => ({ openPage: async () => { throw new Error('no pages here') } }))
const notices: { text: string; actions: { label: string; run(): void }[] }[] = []
vi.mock('../src/renderer/src/components/Notices', () => ({ showNotice: (text: string, actions = []) => { notices.push({ text, actions }) } }))

const line = (text: string, top: number): TranslatedLine => ({ text, box: [0.1, top, 0.4, top + 0.1] })
const ONE = line('الأول', 0.1), TWO = line('الثاني', 0.5)
const reader = { sourceUrl: 'https://a.test/1', pageCount: 2 }, title = { work: 'Road', chapter: '1' }
const answer = (...lines: TranslatedLine[]): TranslateReply => ({ ok: true, tiles: [lines], names: [] })
const nap = (ms = 15): Promise<void> => new Promise((done) => setTimeout(done, ms))

interface Row { fix(...bubbles: object[]): void; write(bubble: object, text: string): Promise<void>; marks(sourceUrl: string, page: number): unknown[] }
interface Store {
  open(from: typeof reader, work: string): Promise<void>
  put(sourceUrl: string, doc: ChapterTranslation | null, work?: string): void
  chapter(sourceUrl: string): { doc: ChapterTranslation | null }
}
let store: Store, mending: Row
let savedIn: string[], tell: (prefs: object) => void
let kept: Mend[], doc: ChapterTranslation | null, asked: MendRequest[]
let give: (reply: TranslateReply) => void, save: () => Promise<void>, load: () => Promise<void>
const bubble = (one: TranslatedLine): object => ({ reader, page: 1, line: one, title, language: 'ar' })
const shown = (): string[] => store.chapter(reader.sourceUrl).doc!.pages[1].map(({ text }) => text)
const words = (): string[] => kept.flatMap(({ lines }) => lines.map(({ text }) => text)).sort()

beforeEach(async () => {
  vi.resetModules()
  notices.length = 0; kept = []; savedIn = []; asked = []; save = load = async () => {}
  doc = { version: 1, pageCount: 2, pages: { 1: [ONE, TWO] } }
  vi.stubGlobal('window', { setTimeout, clearTimeout, mangaShelf: {
    loadTranslation: async () => doc, loadTranslationSample: async () => ({}), getTranslatePrefs: async () => ({ language: 'ar', font: 'baloo', size: 'medium' }),
    loadMends: async (): Promise<MendsOfChapter> => { const read = kept; await load(); return { kept: read, shown: read } },
    saveMends: async ({ language }: { language: string }, mends: Mend[]): Promise<MendsOfChapter> => { await save(); savedIn.push(language); kept = structuredClone(mends); return { kept, shown: kept } },
    onTranslatePrefsChanged: (listener: typeof tell) => { tell = listener; return () => {} },
    mendBubble: (request: MendRequest) => { asked.push(request); return new Promise<TranslateReply>((done) => { give = done }) }
  } })
  const at = '../src/renderer/src/translate/'
  ;({ translationStore: store } = await import(`${at}store`) as { translationStore: Store })
  ;({ mending } = await import(`${at}mending`) as { mending: Row })
  await store.open(reader, 'Road')
})
afterEach(() => { vi.unstubAllGlobals() })

it('keeps words written by hand that are saved at the same moment as an answer', async () => {
  save = () => nap(20)
  mending.fix(bubble(ONE))
  await nap()
  const written = mending.write(bubble(TWO), 'بيدي')
  give(answer({ ...ONE, text: 'جديد' }))
  await written
  await nap(80)
  expect(words()).toEqual(['بيدي', 'جديد'])
  expect(shown()).toEqual(['جديد', 'بيدي'])
})

it('keeps words that are written while the chapter is read again', async () => {
  load = () => nap(40)
  store.put(reader.sourceUrl, doc, 'Road')
  await mending.write(bubble(ONE), 'بيدي')
  await nap(60)
  expect(shown()).toEqual(['بيدي', 'الثاني'])
  await mending.write(bubble(TWO), 'وهذه')
  expect(words()).toEqual(['بيدي', 'وهذه'])
})

it('keeps an answer in the language it was asked in, also when another one was chosen meanwhile', async () => {
  mending.fix(bubble(ONE), bubble(TWO))
  await nap()
  tell({ language: 'en', font: 'playpen', size: 'medium' })
  expect(mending.marks(reader.sourceUrl, 1)).toEqual([])
  give(answer({ ...ONE, text: 'جديد' }))
  await nap(60)
  // The one that waited is asked for with the lines of its own language.
  expect(asked.map(({ language, lines, bad }) => [language, lines[bad]])).toEqual([['ar', 'الأول'], ['ar', 'الثاني']])
  give(answer({ ...TWO, text: 'وهذا' }))
  await nap(60)
  expect(savedIn).toEqual(['ar', 'ar'])
  expect(words()).toEqual(['جديد', 'وهذا'])
  tell({ language: 'ar', font: 'baloo', size: 'medium' })
  expect(shown()).toEqual(['جديد', 'وهذا'])
})

it('saves an answer that could not be written, without asking for it again', async () => {
  save = async () => { throw new Error('ENOSPC: no space left on device, write') }
  mending.fix(bubble(ONE))
  await nap()
  give(answer({ ...ONE, text: 'جديد' }))
  await nap()
  expect(shown()).toEqual(['الأول', 'الثاني'])
  expect(notices.at(-1)!.actions.map(({ label }) => label)).toEqual(['Try again'])
  expect(notices.at(-1)!.text).not.toContain('ENOSPC')
  save = async () => {}
  notices.at(-1)!.actions[0].run()
  await nap()
  expect(shown()).toEqual(['جديد', 'الثاني'])
  expect(asked).toHaveLength(1)
  expect(notices.at(-1)!.text).toBe('Fixed.')
})

it('uses an answer for a page that was translated again meanwhile, and none for a translation that is gone', async () => {
  mending.fix(bubble(ONE))
  await nap()
  store.put(reader.sourceUrl, doc = { version: 1, pageCount: 2, pages: { 1: [{ ...ONE, text: 'الأول من جديد', box: [0.11, 0.1, 0.41, 0.21] }, TWO] } }, 'Road')
  give(answer({ ...ONE, text: 'جديد' }))
  await nap()
  expect(shown()).toEqual(['جديد', 'الثاني'])
  mending.fix(bubble(TWO))
  await nap()
  kept = []
  store.put(reader.sourceUrl, doc = null)
  give(answer({ ...TWO, text: 'جديد' }))
  await nap()
  expect(kept).toEqual([])
  expect(mending.marks(reader.sourceUrl, 1)).toEqual([])
})

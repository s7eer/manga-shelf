/** A chapter that is translated ahead: it gives way to whatever a person asks for, is quiet, and remembers what became of it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChapterTranslation, TranslateReply, TranslateRequest, TranslatorId, TranslatorState } from '../src/shared/translate'
import { DEFAULT_TRANSLATE_PREFS, type TranslatePrefs } from '../src/shared/translate-prefs'

/** Modules of the page: their types belong to the other half of the project. */
const PAGE = '../src/renderer/src/translate/'
/** What the pages of a chapter do when they are read, and which ones were. */
const book = vi.hoisted(() => ({ read: [] as string[], quiet: [] as boolean[], page: (_: string): Promise<void> | void => {} }))
vi.mock('../src/renderer/src/translate/page-image', () => ({
  openPage: async ({ sourceUrl, isAhead }: Reader & { isAhead?: boolean }, page: number) => {
    const name = `${sourceUrl.slice(-1)} ${page}`
    book.read.push(name)
    book.quiet.push(!!isAhead)
    await book.page(name)
    return { width: 1000, height: 1600, close: () => {}, part: () => { throw new Error('No picture is drawn here.') } }
  },
  pageTiles: async () => [{ slice: { top: 0, height: 1600 }, tile: { width: 1000, height: 1600, jpeg: new Uint8Array(8) } }]
}))

interface Reader { sourceUrl: string; pageCount: number; webImages?: string[] }
interface Title { work: string; chapter: string }
interface State { doc: ChapterTranslation | null; working: boolean; failure: { reason: string; message: string } | null; unread: number[] }
interface Store {
  translate(reader: Reader, title: Title, current: number, translator: TranslatorId, only?: number, isAhead?: boolean): Promise<unknown>
  again(reader: Reader, title: Title, current: number, translator: TranslatorId): Promise<void>
  first<T>(run: () => Promise<T>): Promise<T>
  chapter(url: string): State
  chapterIn(language: 'ar' | 'en', url: string): State
  open(reader: Reader, work: string): Promise<void>
  mustWait(url: string): boolean
  busyElsewhere(url: string | undefined): boolean
  stop(): void
}
interface Next {
  begin(chapter: { sourceUrl: string; title: Title; open(): Promise<Reader> }, from: string): Promise<void>
  facts(url: string, state: State, already: boolean): object
  turn(on: boolean): void
  isOn(): boolean
  opened(url: string, page: number): void
  left(url: string): void
  asked(url: string): void
  stoppedByHand(url: string): void
  limitMs(): number | undefined
  restMs(): number
  stirred(): void
  limited(): TranslatorId | null
}

const url = (number: number): string => `https://a.test/${number}`
const title = (number: number): Title => ({ work: 'Paper Moon', chapter: `Chapter ${number}` })
const reader = (number: number, pageCount = 60, more: Partial<Reader> = {}): Reader => ({ sourceUrl: url(number), pageCount, ...more })
const rest = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))

interface Kept { language: string; sourceUrl: string }
/** Arabic by its address alone. */
const nameOf = ({ language, sourceUrl }: Kept): string => (language === 'ar' ? sourceUrl : `${language} ${sourceUrl}`)
interface Asked { request: TranslateRequest; answer(reply?: TranslateReply): void }
let asked: Asked[], kept: Map<string, ChapterTranslation>, states: Record<TranslatorId, TranslatorState>, stored: Record<string, string>
let store: Store, next: Next
/** What the settings say, and who hears of a change. */
let prefs: TranslatePrefs, tell: (prefs: TranslatePrefs) => void
const readIn = (language: 'ar' | 'en'): void => { prefs = { ...prefs, language }; tell(prefs) }
const chapterOf = ({ request }: Asked): string => `${request.sourceUrl.slice(-1)} x${request.tiles.length}`
const begin = (number: number, from: number, open = async (): Promise<Reader> => reader(number)): Promise<void> => next.begin({ sourceUrl: url(number), title: title(number), open }, url(from))
const facts = (number: number): object => next.facts(url(number), store.chapter(url(number)), false)

beforeEach(async () => {
  vi.resetModules()
  book.read.length = book.quiet.length = 0
  book.page = () => {}
  prefs = { ...DEFAULT_TRANSLATE_PREFS }; tell = () => {}
  asked = []; kept = new Map(); stored = {}; states = { claude: 'ready', chatgpt: 'not-installed' }
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored[key] ?? null, setItem: (key: string, value: string) => { stored[key] = value } })
  vi.stubGlobal('window', { mangaShelf: {
    getTranslatePrefs: async () => prefs, onTranslatePrefsChanged: (listener: typeof tell) => { tell = listener; return () => {} },
    loadMends: async () => ({ kept: [], shown: [] }), loadTranslationSample: async () => null, onPageArrival: () => () => {},
    loadTranslation: async (key: Kept) => kept.get(nameOf(key)) ?? null,
    saveTranslation: async (key: Kept, doc: ChapterTranslation) => { kept.set(nameOf(key), structuredClone(doc)) },
    forgetTranslation: async (key: Kept) => { kept.delete(nameOf(key)) },
    getTranslatorStatus: async () => ({ chosen: 'claude', states }),
    cancelTranslation: () => { for (const one of asked) one.answer({ ok: false, reason: 'cancelled', message: '' }) },
    translatePages: (request: TranslateRequest) => new Promise<TranslateReply>((resolve) => {
      asked.push({ request, answer: (reply = { ok: true, tiles: request.tiles.map(() => [{ box: [0.1, 0.1, 0.4, 0.2], text: 'مرحبا' }]), names: [] }) => resolve(reply) })
    })
  } })
  store = (await import(`${PAGE}store`) as { translationStore: Store }).translationStore
  next = (await import(`${PAGE}next-chapter`) as { nextChapters: Next }).nextChapters
  next.turn(true)
  next.opened(url(7), 5)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('a chapter that is made ahead', () => {
  it('goes from its first page, with one request at a time, and reads pages only when they can be sent', async () => {
    const made = begin(8, 7)
    await rest()
    expect(asked.map(chapterOf)).toEqual(['8 x24'])
    expect(book.read).toHaveLength(24)
    asked[0].answer()
    await rest()
    expect([asked.length, book.read.length]).toEqual([2, 48])
    asked[1].answer()
    await rest()
    asked[2].answer()
    await made
    expect(asked.map(chapterOf)).toEqual(['8 x24', '8 x24', '8 x12'])
    expect(book.read[0]).toBe('8 1')
    expect(book.quiet.every(Boolean)).toBe(true)
    expect(facts(8)).toEqual({ already: false, isWhole: true, isStopped: false })
  })
  it('sends only the pages that are missing, and nothing when none is', async () => {
    kept.set(url(8), { version: 1, pageCount: 4, pages: { 1: [], 3: [] } })
    const made = begin(8, 7, async () => reader(8, 4))
    await rest()
    expect(book.read).toEqual(['8 2', '8 4'])
    asked[0].answer()
    await made
    await begin(8, 7, async () => reader(8, 4))
    expect(asked).toHaveLength(1)
  })
  it('does not begin without a translator, and says that it did not work', async () => {
    states.claude = 'signed-out'
    await begin(8, 7)
    expect(asked).toHaveLength(0)
    expect(facts(8)).toMatchObject({ unfinished: 'failed' })
  })
  it('does not begin any more when somebody went elsewhere, or turned it off, while its site was asked', async () => {
    await begin(8, 7, async () => { next.left(url(7)); next.opened(url(3), 1); return reader(8) })
    next.opened(url(7), 1)
    await begin(8, 7, async () => { next.turn(false); return reader(8) })
    expect(asked).toHaveLength(0)
    expect(facts(8)).not.toHaveProperty('unfinished')
  })
  it('is one like any other when somebody went into it while its site was asked', async () => {
    void begin(8, 7, async () => { next.left(url(7)); next.opened(url(8), 1); return reader(8) })
    await rest()
    expect(asked.map(chapterOf)).toEqual(['8 x24'])
    expect(store.mustWait(url(3))).toBe(true)
  })
})

describe('whatever a person asks for', () => {
  it('comes first: the one that is made ahead ends at once, and its finished pages stay', async () => {
    const made = begin(8, 7)
    await rest()
    asked[0].answer()
    await rest()
    expect([store.mustWait(url(3)), store.busyElsewhere(url(3))]).toEqual([false, true])
    const own = store.first(() => store.translate(reader(3, 2), title(3), 1, 'claude'))
    await rest()
    expect(asked.map(chapterOf)).toEqual(['8 x24', '8 x24', '3 x2'])
    await made
    expect(Object.keys(kept.get(url(8))!.pages)).toHaveLength(24)
    expect(facts(8)).toMatchObject({ isWhole: false, unfinished: 'paused' })
    // Nothing is begun ahead before that is done.
    await begin(8, 7)
    expect(asked).toHaveLength(3)
    asked[2].answer()
    await own
    void begin(8, 7)
    await rest()
    expect(chapterOf(asked[3])).toBe('8 x24')
    expect(store.chapter(url(8)).doc!.pages[24]).toHaveLength(1)
  })
  it('does not wait for a page that is still on its way', async () => {
    book.page = (name) => (name === '8 3' ? new Promise(() => {}) : undefined)
    const made = begin(8, 7)
    await rest()
    void store.first(() => store.translate(reader(3, 2), title(3), 1, 'claude'))
    await rest()
    expect(asked.map(chapterOf)).toEqual(['3 x2'])
    await made
  })
  it('keeps its turn between the steps of making a chapter again', async () => {
    kept.set(url(7), { version: 1, pageCount: 1, pages: { 1: [{ box: [0, 0, 1, 1], text: 'قديم' }] } })
    void begin(8, 7)
    await rest()
    const own = store.first(async () => { await rest(); await store.again(reader(7, 1), title(7), 1, 'claude') })
    await rest()
    await begin(8, 7)
    await rest()
    expect(asked.map(chapterOf)).toEqual(['8 x24', '7 x1'])
    asked[1].answer()
    await own
  })
})

describe('its chapter is opened while it is being made', () => {
  it('goes on like any other: three requests at once, beginning with the page that is looked at', async () => {
    void begin(8, 7, async () => reader(8, 120))
    await rest()
    asked[0].answer()
    await rest()
    expect(asked).toHaveLength(2)
    next.left(url(7))
    next.opened(url(8), 90)
    await rest()
    expect(asked).toHaveLength(4)
    expect(book.read.slice(48, 50)).toEqual(['8 90', '8 91'])
    expect(book.quiet.slice(48).some(Boolean)).toBe(false)
    expect(store.mustWait(url(3))).toBe(true)
    next.turn(false)
    await rest()
    expect(store.chapter(url(8)).working).toBe(true)
  })
  it('says nothing of a page that cannot be read when its chapter is opened as it ends', async () => {
    book.page = (name) => { if (name === '8 3') throw new Error('This is not a picture.') }
    const made = begin(8, 7, async () => reader(8, 4))
    await rest()
    expect(asked.map(chapterOf)).toEqual(['8 x3'])
    next.left(url(7))
    next.opened(url(8), 1)
    asked[0].answer()
    await made
    expect(store.chapter(url(8)).failure).toBeNull()
    expect(facts(8)).toMatchObject({ isWhole: true })
  })
  it('Stop there ends it, the switch stays on, and it is not begun again by itself', async () => {
    const made = begin(8, 7)
    await rest()
    next.opened(url(8), 1)
    next.stoppedByHand(url(8))
    store.stop()
    await made
    expect(next.isOn()).toBe(true)
    expect(facts(8)).toMatchObject({ isStopped: true })
    next.asked(url(8))
    expect(facts(8)).toEqual({ already: false, isWhole: false, isStopped: false })
  })
  it('gives way again once it was left', async () => {
    void begin(8, 7)
    await rest()
    next.opened(url(8), 1)
    next.left(url(8))
    next.opened(url(3), 1)
    expect(store.mustWait(url(3))).toBe(false)
  })
  it('says what goes wrong like any other, and is tried by itself once for each time it is opened', async () => {
    const made = begin(8, 7)
    await rest()
    next.opened(url(8), 1)
    asked[0].answer({ ok: false, reason: 'failed', message: 'No answer.' })
    await made
    expect(store.chapter(url(8)).failure?.message).toBe('No answer.')
    expect(facts(8)).not.toHaveProperty('unfinished')
    next.left(url(8))
    next.opened(url(8), 1)
    expect(facts(8)).toMatchObject({ unfinished: 'failed' })
  })
})

describe('what goes wrong', () => {
  it('is no news for the reader of another chapter', async () => {
    const made = begin(8, 7)
    await rest()
    asked[0].answer({ ok: false, reason: 'failed', message: 'No answer.' })
    await made
    expect(store.chapter(url(8)).failure).toBeNull()
    expect(facts(8)).toMatchObject({ unfinished: 'failed' })
  })
  it('a limit counts until somebody presses Translate', async () => {
    const made = begin(8, 7)
    await rest()
    asked[0].answer({ ok: false, reason: 'limit', message: 'Usage limit reached' })
    await made
    expect([next.limited(), store.chapter(url(8)).failure]).toEqual(['claude', null])
    expect(next.limitMs()).toBeLessThan(1000)
    expect(facts(8)).toMatchObject({ unfinished: 'paused' })
    next.asked(url(3))
    expect([next.limited(), next.limitMs()]).toEqual([null, undefined])
  })
  it('a site that does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await begin(8, 7, async () => { throw new Error('offline') })
    expect(facts(8)).toMatchObject({ unfinished: 'failed' })
  })
  it('a site that asks to wait is asked for no other page', async () => {
    const { SiteAsksToWait } = await import('../src/renderer/src/pdf/' + 'sources') as { SiteAsksToWait: new (words: string) => Error }
    book.page = (name) => { if (name === '8 3') throw new SiteAsksToWait('wait') }
    await begin(8, 7, async () => reader(8, 60, { webImages: [] }))
    expect(book.read).toEqual(['8 1', '8 2', '8 3'])
    expect(facts(8)).toMatchObject({ unfinished: 'failed' })
  })
  it('a page that cannot be read is left out, after a second look at files', async () => {
    book.page = (name) => { if (name === '8 2') throw new Error('gone') }
    const made = begin(8, 7, async () => reader(8, 3))
    await rest()
    asked[0].answer()
    await made
    expect(book.read).toEqual(['8 1', '8 2', '8 2', '8 3'])
    expect(facts(8)).toMatchObject({ unfinished: 'partly' })
    // It is looked at again whenever its chapter is opened, and that is no news either.
    next.left(url(7))
    next.opened(url(8), 1)
    await begin(8, 8, async () => reader(8, 3))
    expect([book.read.length, asked.length]).toEqual([6, 1])
    expect(store.chapter(url(8))).toMatchObject({ failure: null, unread: [2] })
  })
})

describe('another language', () => {
  const english = { ok: true as const, names: [] }
  it('chosen while a chapter is made ahead: what was asked for is kept in the language it was asked in, and no more is asked for', async () => {
    const made = begin(8, 7)
    await rest()
    asked[0].answer()
    await rest()
    expect(asked).toHaveLength(2)
    readIn('en')
    await rest()
    expect(store.chapter(url(8)).doc).toBeNull()
    asked[1].answer()
    await made
    expect(asked.map(({ request }) => request.language)).toEqual(['ar', 'ar'])
    expect([...kept.keys()]).toEqual([url(8)])
    expect(Object.keys(kept.get(url(8))!.pages)).toHaveLength(48)
    // Nothing of it shows, and nothing of it holds up what is read now.
    expect(store.chapter(url(8))).toMatchObject({ doc: null, working: false, failure: null })
    expect(facts(8)).toEqual({ already: false, isWhole: false, isStopped: false })
    // Back in Arabic it goes on where it was.
    readIn('ar')
    expect(facts(8)).toMatchObject({ unfinished: 'paused' })
    const again = begin(8, 7)
    await rest()
    expect(chapterOf(asked[2])).toBe('8 x12')
    asked[2].answer()
    await again
    expect(facts(8)).toEqual({ already: false, isWhole: true, isStopped: false })
  })
  it('has a next chapter of its own, beside the one that is there', async () => {
    kept.set(url(8), { version: 1, pageCount: 1, pages: { 1: [{ box: [0, 0, 1, 1], text: 'قديم' }] } })
    await begin(8, 7, async () => reader(8, 1))
    expect(asked).toHaveLength(0)
    readIn('en')
    const made = begin(8, 7, async () => reader(8, 1))
    await rest()
    expect(asked[0].request.language).toBe('en')
    asked[0].answer({ ...english, tiles: [[{ box: [0.1, 0.1, 0.4, 0.2], text: 'Hello' }]] })
    await made
    expect(store.chapter(url(8)).doc!.pages[1][0].text).toBe('Hello')
    expect(kept.get(url(8))!.pages[1][0].text).toBe('قديم')
    readIn('ar')
    expect(store.chapter(url(8)).doc!.pages[1][0].text).toBe('قديم')
  })
  it('gives way at once to what a person asks for in it, also in the chapter that was opened meanwhile', async () => {
    const made = begin(8, 7)
    await rest()
    next.left(url(7))
    next.opened(url(8), 1)
    expect(store.mustWait(url(3))).toBe(true)
    readIn('en')
    expect(store.mustWait(url(8))).toBe(false)
    const own = store.first(() => store.translate(reader(8, 2), title(8), 1, 'claude'))
    await rest()
    await made
    expect(asked.map(({ request }) => request.language)).toEqual(['ar', 'en'])
    asked[1].answer({ ...english, tiles: [[], []] })
    await own
    expect([...kept.keys()]).toEqual([`en ${url(8)}`])
  })
  it('chosen while a site is asked for the next chapter: it does not begin', async () => {
    await begin(8, 7, async () => { readIn('en'); return reader(8) })
    expect(asked).toHaveLength(0)
    expect(facts(8)).not.toHaveProperty('unfinished')
  })
  it('knows nothing of a Stop or a failure in the other one', async () => {
    next.stoppedByHand(url(8))
    const made = begin(9, 7)
    await rest()
    asked[0].answer({ ok: false, reason: 'failed', message: 'No answer.' })
    await made
    readIn('en')
    expect([facts(8), facts(9)]).toEqual([{ already: false, isWhole: false, isStopped: false }, { already: false, isWhole: false, isStopped: false }])
    readIn('ar')
    expect([facts(8), facts(9)]).toMatchObject([{ isStopped: true }, { unfinished: 'failed' }])
  })
})

describe('the switch', () => {
  it('ends what is being made ahead, and what is finished stays', async () => {
    const made = begin(8, 7)
    await rest()
    asked[0].answer()
    await rest()
    next.turn(false)
    await made
    expect(Object.keys(kept.get(url(8))!.pages)).toHaveLength(24)
    expect(asked).toHaveLength(2)
  })
  it('and whatever a person asks for begin the quiet time anew', () => {
    expect(next.restMs()).toBeLessThan(1000)
    const now = performance.now()
    vi.spyOn(performance, 'now').mockReturnValue(now + 60_000)
    expect(next.restMs()).toBeGreaterThan(50_000)
    next.stirred()
    expect(next.restMs()).toBe(0)
  })
  it('leaves alone what somebody asked for', async () => {
    void store.first(() => store.translate(reader(7), title(7), 1, 'claude'))
    await rest()
    next.turn(false)
    await rest()
    expect(store.chapter(url(7)).working).toBe(true)
  })
  it('is kept, and off until somebody turns it on', async () => {
    expect(stored).toEqual({ 'manga-shelf:translate-next': 'on' })
    const again = async (): Promise<boolean> => { vi.resetModules(); return (await import(`${PAGE}next-chapter`) as { nextChapters: Next }).nextChapters.isOn() }
    expect(await again()).toBe(true)
    stored = {}
    expect(await again()).toBe(false)
  })
})

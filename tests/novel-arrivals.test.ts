import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claudePieces } from '../src/main/claude-code'
import { NovelStream } from '../src/main/novel/stream'
import { layOut } from '../src/renderer/src/novel/laid'
import type { NovelArrival, NovelRef, NovelTranslateReply, NovelTranslateRequest, NovelTranslation } from '../src/shared/novel'
import { DEFAULT_TRANSLATE_PREFS, type TranslatePrefs } from '../src/shared/translate-prefs'

/** A module of the page: its types belong to the other half of the project. */
const PAGE = '../src/renderer/src/novel/translated'
interface OnPage {
  again: OnPage['translate']
  translate(job: { ref: NovelRef; laid: ReturnType<typeof layOut>; work: string; chapter: string; translator: 'claude' }): Promise<void>
  chapter(id: string, language?: 'ar' | 'en'): { lines: Record<number, string>; edition: number; done: number; need: number; working: boolean; failure: unknown }
}

/** What a real answer looks like: the paragraphs, then the names and who tells the story. ChatGPT may put them in another order. */
const names = { names: [{ name: 'Iskel', arabic: 'إيسكل', gender: 'f' }, { name: 'Ledger', arabic: 'الدفتر', gender: '-' }], teller: { name: 'Ren', gender: 'f' } }
const answer = (paragraphs: { n: number; arabic: string }[], first = true): string => JSON.stringify(first ? { paragraphs, ...names } : { ...names, paragraphs })
const asked = ['Iskel said: "{Nobody}"', '[The Ledger]\nC:\\', 'Three.']
const arabic = [{ n: 1, arabic: 'قالت إيسكل: «{لا أحد}»' }, { n: 2, arabic: '[الدفتر]\nC:\\' }, { n: 3, arabic: 'ثلاثة "3"...' }]

describe('an answer while it is written', () => {
  it('gives every paragraph as soon as it is closed, however the pieces fall', () => {
    for (const json of [answer(arabic), answer(arabic, false)]) for (const size of [1, 7, 64, json.length]) {
      const stream = new NovelStream(asked)
      const found: [number, string][] = []
      let early = 0
      for (let at = 0; at < json.length; at += size) {
        found.push(...stream.read(json.slice(at, at + size)))
        if (found.length === 1 && !early) early = at + size
      }
      expect(found, String(size)).toEqual([[0, 'قالت إيسكل: «{لا أحد}»'], [1, '[الدفتر]\nC:\\'], [2, 'ثلاثة "3"…']])
      if (size < 10) expect(early).toBeLessThan(json.indexOf('{"n":2') + size)
    }
  })
  it('trusts no number after a gap', () => {
    const read = (numbers: number[]): number[] => new NovelStream(asked).read(answer(numbers.map((n) => ({ n, arabic: `ف ${n}` })))).map(([index]) => index)
    expect(read([1, 3])).toEqual([0])
    expect(read([2, 3])).toEqual([])
    expect(read([1, 1, 2])).toEqual([0, 1])
    // More than were asked for.
    expect(read([1, 2, 3, 4])).toEqual([0, 1, 2])
  })
  it('is found among the other lines Claude Code prints, also when a line comes in two pieces', () => {
    const heard: (string | null)[] = []
    const hear = claudePieces((piece) => heard.push(piece))
    const line = (value: unknown): string => `${JSON.stringify(value)}\n`
    const piece = (partial: string): string => line({ type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: partial } } })
    const all = line({ type: 'system', subtype: 'init' }) + line({ type: 'stream_event', event: { type: 'message_start' } }) + piece('{"names": [') +
      line({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm' } } }) + 'no JSON\n' + piece(']') + line({ type: 'stream_event' }) + line({ type: 'result', result: '' })
    for (let at = 0; at < all.length; at += 50) hear(all.slice(at, at + 50))
    expect(heard).toEqual([null, '{"names": [', ']'])
  })
})

describe('the page while a part is on its way', () => {
  const ref: NovelRef = { from: 'site', sourceId: 'larkspur', url: 'https://larkspur.example/1' }
  const id = 'site:larkspur:https://larkspur.example/1'
  const laid = layOut({ title: 'Chapter 1', lang: 'en', dir: 'ltr', blocks: ['One.', 'Two of Iskel.', '…', 'Three.'].map((t) => ({ k: 'p', t })) }, 'Chapter 1')
  let requests: NovelTranslateRequest[]
  let saved: NovelTranslation[]
  let listeners: Set<(arrival: NovelArrival) => void>
  let answers: ((request: NovelTranslateRequest) => Promise<NovelTranslateReply>)[]
  let prefsListener: ((prefs: TranslatePrefs) => void) | null
  let novelTranslations: OnPage
  const forget = vi.fn(async (_key: string, _work: string) => {})
  /** Happens while a translation is being written to the disk. */
  let slow = (): void => {}
  const tell = (arrival: Partial<NovelArrival>): void => { for (const listener of listeners) listener({ chapter: id, language: 'ar', paragraphs: [], ...arrival }) }
  const shown = (): Record<number, string> => ({ ...novelTranslations.chapter(id).lines })
  const load = vi.fn(async () => null)
  const start = (): Promise<void> => novelTranslations.translate({ ref, laid, work: 'Seamstress', chapter: 'Chapter 1', translator: 'claude' })

  beforeEach(async () => {
    forget.mockClear()
    vi.useFakeTimers()
    vi.resetModules()
    requests = []; saved = []; listeners = new Set(); answers = []; prefsListener = null
    vi.stubGlobal('window', {
      setTimeout, clearTimeout,
      mangaShelf: {
        loadNovelTranslation: load,
        onNovelArrival: (listener: (arrival: NovelArrival) => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
        translateNovel: (request: NovelTranslateRequest) => { requests.push(request); return answers.shift()!(request) },
        saveNovelTranslation: async (_id: string, kept: NovelTranslation) => { saved.push(kept); slow() },
        forgetNovelTranslation: forget,
        cancelNovelTranslation: () => {}
      }
    })
    ;({ novelTranslations } = await import(PAGE) as { novelTranslations: OnPage })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('stops asking in the old language after another one is chosen, and keeps the part that was out', async () => {
    const shelf = (globalThis as unknown as { window: { mangaShelf: Record<string, unknown> } }).window.mangaShelf
    shelf.getTranslatePrefs = async () => ({ ...DEFAULT_TRANSLATE_PREFS, language: 'ar' })
    shelf.onTranslatePrefsChanged = (listener: (prefs: TranslatePrefs) => void) => { prefsListener = listener; return () => { prefsListener = null } }
    let end!: (reply: NovelTranslateReply) => void
    answers.push(() => new Promise((resolve) => { end = resolve }))
    const many = layOut({ title: 'Chapter 1', lang: 'en', dir: 'ltr', blocks: Array.from({ length: 200 }, (_, at) => ({ k: 'p', t: `Line ${at + 1}.` })) }, 'Chapter 1')
    const over = novelTranslations.translate({ ref, laid: many, work: 'Seamstress', chapter: 'Chapter 1', translator: 'claude' })
    for (let i = 0; i < 100 && !requests.length; i++) await Promise.resolve()
    expect(requests).toHaveLength(1)
    prefsListener!({ ...DEFAULT_TRANSLATE_PREFS, language: 'en' })
    const asked = requests[0].paragraphs.length
    end({ ok: true, paragraphs: Array.from({ length: asked }, (_, at) => `سطر ${at + 1}`), names: [] })
    await over
    expect(requests).toHaveLength(1)
    expect(saved).toHaveLength(1)
    expect(Object.keys(novelTranslations.chapter(id, 'ar').lines)).toHaveLength(asked)
    expect(novelTranslations.chapter(id, 'ar')).toMatchObject({ working: false, failure: null })
    expect(novelTranslations.chapter(id, 'en').working).toBe(false)
  })
  it('does not translate over a file that could not be read', async () => {
    load.mockRejectedValueOnce(new Error('busy'))
    await start()
    expect(requests).toHaveLength(0)
    expect(saved).toHaveLength(0)
    expect(novelTranslations.chapter(id).failure).toMatchObject({ reason: 'failed' })
  })

  it('gives the old translation back when no new one could be made', async () => {
    const again = (): Promise<void> => novelTranslations.again({ ref, laid, work: 'Seamstress', chapter: 'Chapter 1', translator: 'claude' })
    answers.push(async () => ({ ok: true, paragraphs: ['عنوان', 'أ', 'ب', 'ج'], names: [{ name: 'Iskel', written: 'إيسكل' }] }))
    await start()
    const [old, before] = [saved.at(-1), shown()]
    answers.push(async () => ({ ok: false, reason: 'limit', message: 'Full.' }))
    await again()
    expect([shown(), saved.at(-1)]).toEqual([before, old])
    expect(novelTranslations.chapter(id)).toMatchObject({ working: false, failure: { reason: 'limit' } })
    answers.push(async () => ({ ok: true, paragraphs: ['جديد', 'أ', 'ب', 'ج'], names: [] }))
    await again()
    expect(shown()[0]).toBe('جديد')
  })
  it('waits for the stopped part to be saved before forgetting it and starting over', async () => {
    let end!: (reply: NovelTranslateReply) => void
    let forgotten!: () => void
    forget.mockImplementationOnce(() => new Promise<void>((resolve) => { forgotten = resolve }))
    answers.push(() => new Promise((resolve) => { end = resolve }), async () => ({ ok: true, paragraphs: ['عنوان', 'أ', 'ب', 'ج'], names: [] }))
    const first = start()
    await Promise.resolve()
    tell({ paragraphs: [[0, 'قديم']] })
    const again = novelTranslations.again({ ref, laid, work: 'Seamstress', chapter: 'Chapter 1', translator: 'claude' })
    expect(forget).not.toHaveBeenCalled()
    end({ ok: false, reason: 'cancelled', message: 'Translation stopped.' })
    await first
    expect(saved[0].paragraphs).toEqual({ 0: 'قديم' })
    expect(forget).toHaveBeenCalledWith(id, 'Seamstress', 'ar')
    expect(requests).toHaveLength(1)
    forgotten()
    await again
    expect(requests[1].paragraphs).toEqual(requests[0].paragraphs)
    expect(shown()[0]).toBe('عنوان')
  })
  it('shows each paragraph when it is written, and keeps the whole part at its end', async () => {
    let end!: (reply: NovelTranslateReply) => void
    answers.push(() => new Promise((resolve) => { end = resolve }))
    const over = start()
    await Promise.resolve()
    expect(requests[0].paragraphs).toEqual(['Chapter 1', 'One.', 'Two of Iskel.', 'Three.'])
    tell({ paragraphs: [[0, 'الفصل 1'], [1, 'واحد.']] })
    // Of another chapter: not ours.
    tell({ chapter: 'site:larkspur:https://larkspur.example/2', paragraphs: [[3, 'خطأ']] })
    expect(shown()).toEqual({})
    vi.advanceTimersByTime(300)
    expect(shown()).toEqual({ 0: 'الفصل 1', 1: 'واحد.' })
    expect(novelTranslations.chapter(id)).toMatchObject({ working: true, done: 2, need: 4 })
    expect(saved).toEqual([])
    end({ ok: true, paragraphs: ['الفصل 1', 'واحد.', 'اثنان لإيسكل.', 'ثلاثة.'], names: [{ name: 'Iskel', written: 'إيسكل' }] })
    await over
    // The paragraph of signs alone has no translation and needs none.
    expect(shown()).toEqual({ 0: 'الفصل 1', 1: 'واحد.', 2: 'اثنان لإيسكل.', 4: 'ثلاثة.' })
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ count: 4, names: { Iskel: 'إيسكل' } })
    expect(novelTranslations.chapter(id)).toMatchObject({ working: false, failure: null, edition: 0 })
    expect(listeners.size).toBe(0)
  })
  it('takes back what came of an answer that was wrong', async () => {
    let end!: (reply: NovelTranslateReply) => void
    answers.push(() => new Promise((resolve) => { end = resolve }))
    const over = start()
    await Promise.resolve()
    tell({ paragraphs: [[0, 'الفصل 1'], [1, 'اثنان؟']] })
    vi.advanceTimersByTime(300)
    expect(Object.keys(shown())).toHaveLength(2)
    tell({ paragraphs: null })
    vi.advanceTimersByTime(300)
    expect(shown()).toEqual({})
    end({ ok: false, reason: 'failed', message: 'Claude left out part of the text, twice.' })
    await over
    expect(saved).toEqual([])
    expect(novelTranslations.chapter(id)).toMatchObject({ working: false, done: 0, failure: { reason: 'failed' } })
  })
  it('keeps the paragraphs that are there when a part is stopped, or a limit is reached, and goes on after them', async () => {
    answers.push(async () => {
      tell({ paragraphs: [[0, 'الفصل 1'], [1, 'واحد.']] })
      return { ok: false, reason: 'limit', message: 'Your Claude usage limit is reached for now.' }
    })
    await start()
    expect(shown()).toEqual({ 0: 'الفصل 1', 1: 'واحد.' })
    expect(saved.at(-1)!.paragraphs).toEqual({ 0: 'الفصل 1', 1: 'واحد.' })
    expect(novelTranslations.chapter(id).failure).toMatchObject({ reason: 'limit' })
    // One more was on its way when the reply came: shown but not kept, it would be gone after a restart.
    answers.push(async () => { tell({ paragraphs: [[0, 'اثنان لإيسكل.']] }); return { ok: false, reason: 'cancelled', message: 'Translation stopped.' } })
    slow = () => { tell({ paragraphs: [[1, 'ثلاثة.']] }); vi.advanceTimersByTime(400) }
    await start()
    slow = () => {}
    expect(Object.keys(shown())).toEqual(['0', '1', '2'])
    expect(Object.keys(saved.at(-1)!.paragraphs)).toEqual(['0', '1', '2'])
    expect(novelTranslations.chapter(id).failure).toBeNull()
    answers.push(async () => ({ ok: true, paragraphs: ['ثلاثة.'], names: [] }))
    await start()
    expect(requests[1]).toMatchObject({ paragraphs: ['Two of Iskel.', 'Three.'], before: ['واحد.'] })
    expect(requests[2]).toMatchObject({ paragraphs: ['Three.'], after: '' })
    expect(Object.keys(shown())).toEqual(['0', '1', '2', '4'])
  })
})

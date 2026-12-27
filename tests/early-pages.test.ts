/** Pages that are shown while the rest of the answer is still being written. */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnswerStream } from '../src/main/answer-stream'
import { ClaudeCode } from '../src/main/claude-code'
import { Translator } from '../src/main/translate'
import type { Mend, MendsOfChapter } from '../src/shared/mends'
import type { Engine, WrittenPage } from '../src/main/translate-engine'
import { ANSWER_SCHEMA, PAGE_BY_PAGE_SCHEMA, claudeArgs, claudePrompt, type Question } from '../src/main/translate-prompt'
import { WorkNames } from '../src/main/work-names'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import type { Box, ChapterTranslation, PageArrival, TranslatedLine, TranslateReply, TranslateRequest } from '../src/shared/translate'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
const folder = (): string => { const made = mkdtempSync(join(tmpdir(), 'manga-early-')); folders.push(made); return made }
const tile = { width: 1000, height: 1600, jpeg: new Uint8Array([1]) }
const line = (text: string, top = 0.1): TranslatedLine => ({ box: [0.1, top, 0.4, top + 0.1] as Box, text })
const wording = { style: 'balanced' as const, notes: '' }

describe('an answer that is read while it is written', () => {
  it('gives every page once it is closed, however the pieces fall', () => {
    const pages = [{ page: 1, names: [{ name: 'Mira "The {Fox}"', arabic: 'ميرا', gender: 'f' }], items: [{ box: [1, 2, 3, 4], arabic: 'قالت: {لا}' }] }, { page: 2, names: [], items: [] }, { page: 3, names: [], items: [{ box: [1, 2, 3, 4], arabic: 'C:\\' }] }]
    const json = JSON.stringify({ pages })
    for (const size of [1, 7, 64, json.length]) {
      const stream = new AnswerStream()
      const found: [number, unknown][] = []
      for (let at = 0; at < json.length; at += size) for (const page of stream.read(json.slice(at, at + size))) found.push([at + size, page])
      expect(found.map(([, page]) => page), String(size)).toEqual(pages)
      if (size === 1) expect(found[0][0]).toBe(json.indexOf(',{"page":2'))
    }
  })
  it('is asked for in another form, with the names before the lines of their page. Otherwise nothing changes', () => {
    const schema = (args: string[]): unknown => JSON.parse(args[args.indexOf('--json-schema') + 1])
    expect([schema(claudeArgs(wording)), schema(claudeArgs(wording, true))]).toEqual([ANSWER_SCHEMA, PAGE_BY_PAGE_SCHEMA])
    expect(Object.keys(PAGE_BY_PAGE_SCHEMA.properties.pages.items.properties)).toEqual(['page', 'names', 'items'])
    expect(claudePrompt(wording, true)).toContain('Somebody is waiting')
    expect(claudePrompt(wording)).not.toContain('Somebody is waiting')
  })
  it('comes from Claude Code page by page, when somebody listens', async () => {
    const log = join(folder(), 'asked.jsonl')
    const claude = new ClaudeCode(() => ({ file: process.execPath, args: [resolve(import.meta.dirname, 'fixtures/fake-claude.mjs')], env: { FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_PAGE_MS: '60' } }), tmpdir())
    const question: Question = { title: 'A', tiles: [tile, tile, tile], context: [], names: [], ...wording }
    const heard: WrittenPage[] = []
    let isWhole = false
    const early: boolean[] = []
    const reply = await claude.ask(question, 20_000, new AbortController().signal, (page) => { heard.push(page); early.push(!isWhole) }).finally(() => { isWhole = true })
    expect(heard.map((page) => page.tile)).toEqual([0, 1, 2])
    expect(early).toEqual([true, true, true])
    expect(reply).toEqual({ ok: true, tiles: heard.map(({ lines }) => lines), names: heard.flatMap(({ names }) => names) })
    expect(await claude.ask(question, 20_000, new AbortController().signal)).toEqual(reply)
    expect(readFileSync(log, 'utf8').trim().split('\n').map((entry) => { const { isHeard, asks } = JSON.parse(entry); return [isHeard, asks] })).toEqual([[true, ['pages']], [false, ['pages', 'names']]])
  })
})

describe('the translator', () => {
  const request: TranslateRequest = { id: 7, translator: 'claude', language: 'ar', sourceUrl: 'https://a.test/1', work: 'Road', title: 'Road', tiles: [tile, tile, tile], context: [] }
  /** An answer that writes a known name its own way, and says so only on the page where it comes first. */
  const written: WrittenPage[] = [
    { tile: 0, lines: [line('أين طوكيو؟')], names: [{ name: 'Tokio', written: 'طوكيو' }] },
    { tile: 1, lines: [line('استل سيف الشفق!')], names: [{ name: 'Blade of Dusk', written: 'سيف الشفق' }] },
    { tile: 2, lines: [line('طوكيو وسيف الشفق.')], names: [] }
  ]
  const make = (early: boolean, reply?: TranslateReply) => {
    const directory = folder()
    const books = join(directory, 'names')
    const names = new WorkNames(books)
    const listened: boolean[] = []
    const engine: Engine = {
      state: async () => 'ready', stopAll: () => {},
      ask: async (_question, _time, _signal, onPage) => {
        listened.push(!!onPage)
        for (const page of written) onPage?.(page)
        return reply ?? { ok: true, tiles: written.map(({ lines }) => lines), names: written.flatMap((page) => page.names) }
      }
    }
    const translator = new Translator({ directory, names, early, engines: { claude: engine, chatgpt: engine }, choice: { get: () => 'claude', set: () => {} }, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
    return { translator, names, listened, books }
  }
  const right = [[line('أين توكيو؟')], [line('استل نصل الغسق!')], [line('توكيو ونصل الغسق.')]]
  const known = [{ name: 'Tokio', written: 'توكيو' }, { name: 'Blade of Dusk', written: 'نصل الغسق' }]

  it('passes every page on with its names put right, before it answers', async () => {
    const { translator, names, books } = make(true)
    await names.add('Road', 'c0', known)
    const arrived: PageArrival[] = []
    const reply = await translator.translate(request, (arrival) => arrived.push(arrival))
    expect(arrived).toEqual(right.map((lines, tile) => ({ request: 7, tile, lines })))
    expect(reply).toMatchObject({ ok: true, tiles: right })
    // Each name is counted once for the whole answer.
    const file = readdirSync(books).find((name) => name.endsWith('.json'))!
    expect(JSON.parse(readFileSync(join(books, file), 'utf8')).names).toMatchObject(known.map(({ name, written }) => ({ name, arabic: written, times: 1, last: 1 })))
  })
  it('passes on what was there when the limit came', async () => {
    const { translator } = make(true, { ok: false, reason: 'limit', message: 'x' })
    const arrived: PageArrival[] = []
    expect(await translator.translate(request, (arrival) => arrived.push(arrival))).toMatchObject({ reason: 'limit' })
    expect(arrived).toHaveLength(3)
  })
  it('asks as ever while this is switched off, and a program that only answers at the end', async () => {
    const off = make(false)
    await off.translator.translate(request, () => { throw new Error('nothing arrives') })
    const on = make(true)
    await on.translator.translate({ ...request, translator: 'chatgpt' }, () => { throw new Error('nothing arrives') })
    await on.translator.translate(request)
    const arrived: PageArrival[] = []
    await on.translator.translate(request, (page) => arrived.push(page))
    expect(off.listened).toEqual([false])
    expect(on.listened).toEqual([false, false, true])
    expect(arrived.map(({ tile }) => tile)).toEqual([0, 1, 2])
  })
})

/** Pages 1 and 2 are ordinary ones, page 3 is a strip in three parts. */
vi.mock('../src/renderer/src/translate/page-image', () => ({
  openPage: async (_reader: unknown, page: number) => ({ width: 1000, height: page === 3 ? 4800 : 1600, part: () => { throw new Error('no canvas here') }, close: () => {} }),
  pageTiles: async ({ height }: { height: number }) => Array.from({ length: height / 1600 }, (_, index) => ({ slice: { top: index * 1600, height: 1600 }, tile }))
}))

describe('the page', () => {
  interface Store {
    translate(reader: { sourceUrl: string; pageCount: number }, title: { work: string; chapter: string }, current: number, translator: 'claude', only?: number): Promise<void>
    mend(reader: { sourceUrl: string; pageCount: number }, page: number, old: TranslatedLine, fresh: TranslatedLine[], by: 'ai' | 'hand', work: string): Promise<unknown>
    setMends(reader: { sourceUrl: string; pageCount: number }, change: (mends: Mend[]) => Mend[], work: string): Promise<boolean>
    chapter(sourceUrl: string): { doc: ChapterTranslation | null; working: boolean; failure: unknown }
    again: Store['translate']
    stop(): void
  }
  const reader = { language: 'ar' as const, sourceUrl: 'https://a.test/1', pageCount: 3 }
  let store: Store
  let mends: MendsOfChapter
  let requests: TranslateRequest[]
  let saved: ChapterTranslation[]
  let listeners: Set<(arrival: PageArrival) => void>
  let answers: ((request: TranslateRequest) => Promise<TranslateReply>)[]
  const tell = (request: TranslateRequest, tile: number, ...lines: TranslatedLine[]): void => { for (const listener of listeners) listener({ request: request.id!, tile, lines }) }
  const shown = (): Record<string, string[]> => Object.fromEntries(Object.entries(store.chapter(reader.sourceUrl).doc!.pages).map(([page, lines]) => [page, lines.map(({ text }) => text)]))
  const load = vi.fn(async () => null)
  const start = (): Promise<void> => store.translate(reader, { work: 'Road', chapter: '1' }, 1, 'claude')
  beforeEach(async () => {
    vi.resetModules()
    mends = { kept: [], shown: [] }; requests = []; saved = []; listeners = new Set(); answers = []
    vi.stubGlobal('window', {
      setTimeout, clearTimeout,
      mangaShelf: {
        loadTranslation: load,
        onPageArrival: (listener: (arrival: PageArrival) => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
        translatePages: (request: TranslateRequest) => { requests.push(request); return answers.shift()!(request) },
        saveTranslation: async (_key: unknown, doc: ChapterTranslation) => { saved.push(structuredClone(doc)) },
        forgetTranslation: async () => {},
        loadMends: async () => mends, saveMends: async (_key: unknown, kept: Mend[]) => (mends = { kept, shown: kept }),
        cancelTranslation: () => {}
      }
    })
    // By a name the type checker does not follow: the window's code is checked with settings of its own.
    const STORE = '../src/renderer/src/translate/store'
    ;({ translationStore: store } = await import(STORE) as { translationStore: Store })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('does not translate over a file that could not be read', async () => {
    load.mockRejectedValueOnce(new Error('busy'))
    await start()
    expect(requests).toHaveLength(0)
    expect(saved).toHaveLength(0)
    expect(store.chapter(reader.sourceUrl).failure).toMatchObject({ reason: 'failed' })
    load.mockRejectedValueOnce(new Error('busy'))
    await store.again(reader, { work: 'Road', chapter: '1' }, 1, 'claude')
    expect(requests).toHaveLength(0)
    expect(saved).toHaveLength(0)
  })

  it('gives the old translation back when no new one could be made', async () => {
    const again = (): Promise<void> => store.again(reader, { work: 'Road', chapter: '1' }, 1, 'claude')
    const answer = (text: string): TranslateReply => ({ ok: true, tiles: [[line(text)], [line(text)], [line(text)], [], []], names: [] })
    answers.push(async () => answer('قديم'))
    await start()
    const old = saved.at(-1)
    for (const reason of ['limit', 'cancelled'] as const) {
      answers.push(async () => ({ ok: false, reason, message: 'No.' }))
      await again()
      expect([shown(), saved.at(-1)]).toEqual([{ 1: ['قديم'], 2: ['قديم'], 3: ['قديم'] }, old])
      expect(store.chapter(reader.sourceUrl)).toMatchObject({ working: false, failure: reason === 'limit' ? { reason } : null })
    }
    answers.push(async () => answer('جديد'))
    await again()
    expect(shown()).toEqual({ 1: ['جديد'], 2: ['جديد'], 3: ['جديد'] })
  })

  it('lays mended lines over the translation, which is saved without them, also when it or one page of it is made again', async () => {
    /** Page 3 is a strip in three parts, with words only in the first. */
    const answer = (text: string, before = 2): TranslateReply => ({ ok: true, tiles: [...Array.from({ length: before + 1 }, () => [line(text)]), [], []], names: [] })
    answers.push(async () => answer('قديم'))
    await start()
    await store.mend(reader, 2, line('قديم'), [line('مصلح')], 'ai', 'Road')
    expect(shown()).toMatchObject({ 1: ['قديم'], 2: ['مصلح'], 3: ['قديم'] })
    answers.push(async () => answer('جديد'))
    await store.again(reader, { work: 'Road', chapter: '1' }, 1, 'claude')
    expect(shown()).toMatchObject({ 1: ['جديد'], 2: ['مصلح'], 3: ['جديد'] })
    expect(saved.at(-1)!.pages[2][0].text).toBe('جديد')
    const page = (answered: () => TranslateReply): Promise<void> => { answers.push(async () => answered()); return store.translate(reader, { work: 'Road', chapter: '1' }, 1, 'claude', 3) }
    await page(() => { expect(shown()[3]).toEqual(['جديد']); return answer('أجدد', 0) })
    expect(requests.at(-1)!.tiles).toHaveLength(3)
    expect(shown()).toMatchObject({ 1: ['جديد'], 2: ['مصلح'], 3: ['أجدد'] })
    await page(() => ({ ok: false, reason: 'limit', message: 'No.' }))
    expect(shown()).toMatchObject({ 2: ['مصلح'], 3: ['أجدد'] })
    await page(() => ({ ok: true, tiles: [[], [], []], names: [] }))
    expect(shown()).toMatchObject({ 3: ['أجدد'] })
    expect(saved.at(-1)!.pages[3]).toHaveLength(1)
    expect(store.chapter(reader.sourceUrl).failure).toMatchObject({ reason: 'failed' })
    await store.setMends(reader, () => [], 'Road')
    expect(shown()).toMatchObject({ 2: ['جديد'] })
  })

  it('shows what has arrived, and letters nothing again that is the same at the end', async () => {
    const reply: TranslateReply = { ok: true, tiles: [[line('واحد')], [line('اثنان')], [line('ثلاثة')], [], [line('خمسة')]], names: [] }
    let first: unknown
    answers.push(async (request) => {
      tell(request, 0, line('واحد'))
      expect(shown()).toEqual({ 1: ['واحد'] })
      first = store.chapter(reader.sourceUrl).doc!.pages[1]
      // Of another request, and one that nobody asked for.
      tell({ ...request, id: 99 }, 1, line('خطأ'))
      tell(request, 9, line('خطأ'))
      // Of a strip nothing is shown before all of it is there.
      tell(request, 2, line('ثلاثة'))
      tell(request, 3)
      expect(shown()).toEqual({ 1: ['واحد'] })
      tell(request, 4, line('خمسه'))
      expect(shown()).toEqual({ 1: ['واحد'], 3: ['ثلاثة', 'خمسه'] })
      return reply
    })
    await start()
    expect(shown()).toEqual({ 1: ['واحد'], 2: ['اثنان'], 3: ['ثلاثة', 'خمسة'] })
    expect(store.chapter(reader.sourceUrl).doc!.pages[1]).toBe(first)
    expect(store.chapter(reader.sourceUrl).doc!.pages[3][1].box[1]).toBeCloseTo((3200 + 160) / 4800)
    expect(saved.at(-1)!.pages[3]).toHaveLength(2)
    expect(listeners.size).toBe(0)
  })
  it('keeps what has arrived when it is stopped or a limit is reached, and goes on with the others', async () => {
    answers.push(async (request) => { tell(request, 0, line('واحد')); tell(request, 2, line('ثلاثة')); return { ok: false, reason: 'limit', message: 'Your Claude usage limit is reached for now.' } })
    await start()
    expect(shown()).toEqual({ 1: ['واحد'] })
    expect(saved.at(-1)!.pages).toEqual({ 1: [line('واحد')] })
    expect(store.chapter(reader.sourceUrl)).toMatchObject({ working: false, failure: { reason: 'limit' } })
    answers.push(async () => ({ ok: true, tiles: [[line('اثنان')], [], [], []], names: [] }))
    await start()
    expect(requests.map(({ tiles }) => tiles.length)).toEqual([5, 4])
    expect(requests[1].context).toEqual(['واحد'])
    expect(shown()).toEqual({ 1: ['واحد'], 2: ['اثنان'], 3: [] })
  })
})

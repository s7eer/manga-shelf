/** The reader's translation store with two languages: switching shows the new one or the original, and a request stays where it was asked. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChapterTranslation, TranslateReply, TranslateRequest } from '../src/shared/translate'
import { DEFAULT_TRANSLATE_PREFS, type TranslatePrefs } from '../src/shared/translate-prefs'

interface Store {
  open(reader: { sourceUrl: string; pageCount: number }, work: string): Promise<void>
  language(): 'ar' | 'en'
  chapter(sourceUrl: string): { doc: ChapterTranslation | null }
  translate(reader: { sourceUrl: string; pageCount: number }, title: { work: string; chapter: string }, current: number, translator: 'claude'): Promise<void>
}

const mockPage = vi.hoisted(() => ({ tilesPerPage: 1 }))
vi.mock('../src/renderer/src/translate/page-image', () => ({
  openPage: async () => ({ width: 1000, height: 1600, part: () => { throw new Error('no canvas here') }, close: () => {} }),
  pageTiles: async () => Array.from({ length: mockPage.tilesPerPage }, (_, at) => ({ slice: { top: at * 60, height: 60 }, tile: { width: 1000, height: 1600, jpeg: new Uint8Array([1]) } }))
}))
const setTilesPerPage = (count: number): void => { mockPage.tilesPerPage = count }

const line = (text: string) => ({ box: [0.1, 0.1, 0.4, 0.2] as [number, number, number, number], text })
const doc = (text: string): ChapterTranslation => ({ version: 1, pageCount: 1, pages: { 1: [line(text)] } })

describe('the store in two languages', () => {
  let prefs: TranslatePrefs
  let listeners: ((prefs: TranslatePrefs) => void)[]
  let docs: Partial<Record<'ar' | 'en', ChapterTranslation>>
  let saved: { key: { language: string; sourceUrl: string; pageCount: number }; doc: ChapterTranslation }[]
  let requests: TranslateRequest[]
  let reply!: (value: TranslateReply) => void
  let asked: () => void
  const reader = { sourceUrl: 'https://site.test/1', pageCount: 1 }
  let store: Store

  const tell = (language: 'ar' | 'en') => {
    prefs = { ...prefs, language }
    for (const listener of listeners) listener(prefs)
  }

  beforeEach(async () => {
    vi.resetModules()
    mockPage.tilesPerPage = 1
    prefs = { ...DEFAULT_TRANSLATE_PREFS }
    listeners = []
    docs = {}
    saved = []
    requests = []
    asked = () => {}
    vi.stubGlobal('window', {
      setTimeout, clearTimeout,
      mangaShelf: {
        getTranslatePrefs: async () => prefs,
        onTranslatePrefsChanged: (listener: (prefs: TranslatePrefs) => void) => { listeners.push(listener); return () => {} },
        loadTranslation: async (key: { language: 'ar' | 'en'; sourceUrl: string }) => (key.sourceUrl === reader.sourceUrl ? docs[key.language] ?? null : null),
        saveTranslation: async (key: { language: string; sourceUrl: string; pageCount: number }, doc: ChapterTranslation) => { saved.push({ key, doc }) },
        forgetTranslation: async () => {},
        loadMends: async () => ({ kept: [], shown: [] }),
        saveMends: async (_key: unknown, kept: unknown) => ({ kept, shown: kept }),
        loadTranslationSample: async () => null,
        saveTranslationSample: async () => {},
        onPageArrival: () => () => {},
        translatePages: (request: TranslateRequest) => {
          requests.push(request)
          asked()
          if (requests.length > 1) return Promise.resolve({ ok: true, tiles: request.tiles.map(() => []), names: [] })
          return new Promise<TranslateReply>((resolve) => { reply = resolve })
        },
        cancelTranslation: () => {}
      }
    })
    const STORE = '../src/renderer/src/translate/store'
    store = (await import(STORE) as { translationStore: Store }).translationStore
  })

  it('shows what the new language has, or the original, when the language changes', async () => {
    docs = { ar: doc('مرحبا'), en: doc('Hello') }
    await store.open(reader, 'Work')
    expect(store.language()).toBe('ar')
    expect(store.chapter(reader.sourceUrl).doc?.pages[1][0].text).toBe('مرحبا')
    tell('en')
    expect(store.language()).toBe('en')
    await store.open(reader, 'Work')
    expect(store.chapter(reader.sourceUrl).doc?.pages[1][0].text).toBe('Hello')
    // The other language has none: the original shows.
    const other = { sourceUrl: 'https://site.test/2', pageCount: 1 }
    tell('ar')
    await store.open(other, 'Work')
    expect(store.chapter(other.sourceUrl).doc).toBeNull()
    tell('en')
    await store.open(other, 'Work')
    expect(store.chapter(other.sourceUrl).doc).toBeNull()
    await store.open(reader, 'Work')
    expect(store.chapter(reader.sourceUrl).doc?.pages[1][0].text).toBe('Hello')
  })

  it('keeps a request that is on its way under the language it was asked in', async () => {
    let start!: () => void
    const waiting = new Promise<void>((resolve) => { start = resolve })
    asked = start
    const running = store.translate(reader, { work: 'Work', chapter: '1' }, 1, 'claude')
    await waiting
    expect(requests[0].language).toBe('ar')
    // The reader chooses English while the request is out: what shows is the original, not Arabic.
    tell('en')
    await store.open(reader, 'Work')
    expect(store.chapter(reader.sourceUrl).doc).toBeNull()
    reply({ ok: true, tiles: [[line('من العربية')]], names: [] })
    await running
    expect(saved.at(-1)?.key.language).toBe('ar')
    expect(saved.at(-1)?.doc.pages[1][0].text).toBe('من العربية')
    expect(store.chapter(reader.sourceUrl).doc).toBeNull()
    // Back to Arabic, the translation that came is there.
    tell('ar')
    expect(store.chapter(reader.sourceUrl).doc?.pages[1][0].text).toBe('من العربية')
  })

  it('asks for nothing more of a chapter in the old language once another language is chosen', async () => {
    setTilesPerPage(24)
    const two = { sourceUrl: 'https://site.test/long', pageCount: 2 }
    let start!: () => void
    const waiting = new Promise<void>((resolve) => { start = resolve })
    asked = start
    const running = store.translate(two, { work: 'Work', chapter: '1' }, 1, 'claude')
    await waiting
    expect(requests.length).toBe(1)
    tell('en')
    await store.open(two, 'Work')
    reply({ ok: true, tiles: [[line('من العربية')], ...Array.from({ length: 23 }, () => [])], names: [] })
    await running
    expect(requests).toHaveLength(1)
    expect(saved.length).toBeGreaterThan(0)
    expect(saved.every(({ key }) => key.language === 'ar')).toBe(true)
    expect(saved.at(-1)?.doc.pages[1]?.[0].text).toBe('من العربية')
    expect(saved.at(-1)?.doc.pages[2]).toBeUndefined()
    expect(store.chapter(two.sourceUrl).doc).toBeNull()
  })
})

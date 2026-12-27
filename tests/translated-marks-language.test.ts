/** The marks of translated chapters: an answer that comes after the language was changed belongs to the language it asked for. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TRANSLATE_PREFS, type TranslatePrefs } from '../src/shared/translate-prefs'
import type { Chapter, Series } from '../src/shared/types'

const STORE = '../src/renderer/src/translate/store'
const MARKS = '../src/renderer/src/translation-files/translated-marks'

describe('marks after the language changed', () => {
  let prefs: TranslatePrefs
  let listeners: ((prefs: TranslatePrefs) => void)[]
  let kept: (keys: { language: string }[]) => Promise<unknown[]>
  interface Marks {
    look(work: Series): Promise<Map<string, unknown>>
    of(id: string): { done: number } | undefined
  }
  let translatedMarks: Marks
  let markId: (work: Pick<Series, 'id' | 'web'>, chapter: Pick<Chapter, 'key' | 'file'>) => string
  let chapter: Chapter
  let work: Series

  const tell = (language: 'ar' | 'en'): void => {
    prefs = { ...prefs, language }
    for (const listener of [...listeners]) listener(prefs)
  }

  beforeEach(async () => {
    vi.resetModules()
    prefs = { ...DEFAULT_TRANSLATE_PREFS }
    listeners = []
    kept = async () => []
    chapter = { key: '1', number: 1, label: 'Chapter 1', file: 'https://site.com/berserk/1/', kind: 'zip', pageCount: 3, variants: [] }
    work = { id: 'berserk', title: 'Berserk', rootPath: 'https://site.com/berserk/', web: { sourceId: 'inkwell', url: 'https://site.com/berserk/' }, chapters: [chapter] } as unknown as Series
    vi.stubGlobal('window', {
      mangaShelf: {
        getTranslatePrefs: async () => prefs,
        onTranslatePrefsChanged: (listener: (prefs: TranslatePrefs) => void) => { listeners.push(listener); return () => {} },
        keptTranslations: (keys: { language: string }[]) => kept(keys)
      }
    })
    const { translationStore } = await import(STORE) as { translationStore: { loadPrefs(): Promise<TranslatePrefs> } }
    await translationStore.loadPrefs()
    const marks = await import(MARKS) as { translatedMarks: Marks; markId: typeof markId }
    translatedMarks = marks.translatedMarks
    markId = marks.markId
  })

  it('keeps the marks of the new language when an earlier look comes back late', async () => {
    let first!: (value: unknown[]) => void
    let calls = 0
    kept = (keys) => {
      calls++
      if (calls === 1) return new Promise((resolve) => { first = resolve })
      return Promise.resolve(keys.map(() => ({ done: 1, pages: 3 })))
    }
    const id = markId(work, chapter)
    const old = translatedMarks.look(work)
    tell('en')
    await translatedMarks.look(work)
    expect(translatedMarks.of(id)?.done).toBe(1)
    first([{ done: 3, pages: 3 }])
    await old
    expect(translatedMarks.of(id)?.done).toBe(1)
  })
})

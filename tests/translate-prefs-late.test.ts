/** The chosen language is read once and followed by its changes: an older first answer must not replace a newer choice. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TRANSLATE_PREFS, type TranslatePrefs } from '../src/shared/translate-prefs'

const STORE = '../src/renderer/src/translate/store'
const NOVELS = '../src/renderer/src/novel/translated'

describe('the first answer of the preferences', () => {
  let answer!: (prefs: TranslatePrefs) => void
  let tell: ((prefs: TranslatePrefs) => void) | null
  const prefsOf = (language: 'ar' | 'en'): TranslatePrefs => ({ ...DEFAULT_TRANSLATE_PREFS, language })

  beforeEach(() => {
    tell = null
    vi.resetModules()
    vi.stubGlobal('window', {
      setTimeout, clearTimeout,
      mangaShelf: {
        getTranslatePrefs: () => new Promise<TranslatePrefs>((resolve) => { answer = resolve }),
        onTranslatePrefsChanged: (listener: (prefs: TranslatePrefs) => void) => { tell = listener; return () => {} }
      }
    })
  })

  it('does not replace a newer language of a chapter reader', async () => {
    const { translationStore } = await import(STORE) as unknown as { translationStore: { loadPrefs(): Promise<TranslatePrefs>; language(): 'ar' | 'en' } }
    const loading = translationStore.loadPrefs()
    tell!(prefsOf('en'))
    answer(prefsOf('ar'))
    await loading
    expect(translationStore.language()).toBe('en')
  })

  it('does not replace a newer language of a novel reader', async () => {
    const { novelTranslations } = await import(NOVELS) as unknown as { novelTranslations: { loadPrefs(): Promise<TranslatePrefs>; language(): 'ar' | 'en' } }
    const loading = novelTranslations.loadPrefs()
    tell!(prefsOf('en'))
    answer(prefsOf('ar'))
    await loading
    expect(novelTranslations.language()).toBe('en')
  })
})

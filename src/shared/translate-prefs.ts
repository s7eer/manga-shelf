/** What the reader chose for translated chapters: how the lines sound, and how they are lettered. */
import { isLanguageId, languageOf, type LanguageId } from './languages/index'

export const STYLES = ['balanced', 'close', 'action', 'drama', 'saudi'] as const
export type TranslateStyle = (typeof STYLES)[number]

export const LETTERING_FONTS = ['baloo', 'readex', 'playpen', 'vazirmatn', 'plex'] as const
export type LetteringFont = (typeof LETTERING_FONTS)[number]

export const LETTERING_SIZES = ['small', 'medium', 'large'] as const
export type LetteringSize = (typeof LETTERING_SIZES)[number]

export interface Lettering {
  /** The language it is lettered in; Arabic when missing. */
  language?: LanguageId
  font: LetteringFont
  size: LetteringSize
}

export interface TranslatePrefs extends Lettering {
  /** The language the reader wants, Arabic when missing or not known. */
  language: LanguageId
  style: TranslateStyle
  /** The reader's own instructions, added to the style. */
  notes: string
}

/** The choices of one language, as the settings keep them. */
export type LanguagePrefs = Omit<TranslatePrefs, 'language'>
export const withoutLanguage = ({ language: _language, ...prefs }: TranslatePrefs): LanguagePrefs => prefs

/** Longest instructions of one's own: enough for a few wishes, not a second prompt. */
export const NOTES_MAX = 500

/** The usual choices of a language. */
export function defaultTranslatePrefs(language: LanguageId = 'ar'): TranslatePrefs {
  const row = languageOf(language)
  const style = row.styles[0]?.id ?? 'balanced'
  const font = row.fonts.includes(row.usualFont) ? row.usualFont : 'baloo'
  return { language, style, notes: '', font, size: 'medium' }
}

export const DEFAULT_TRANSLATE_PREFS: TranslatePrefs = defaultTranslatePrefs('ar')

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback)

/** Any value as sound preferences; whatever is not usable falls back to the usual choice. */
export function readTranslatePrefs(value: unknown, fallbackLanguage: LanguageId = 'ar'): TranslatePrefs {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const language = raw.language === undefined ? fallbackLanguage : (isLanguageId(raw.language) ? raw.language : 'ar')
  const row = languageOf(language), usual = defaultTranslatePrefs(language)
  const styles = row.styles.map((style) => style.id)
  return {
    language,
    style: oneOf(styles, raw.style, usual.style),
    font: oneOf(row.fonts, raw.font, usual.font),
    size: oneOf(LETTERING_SIZES, raw.size, usual.size),
    // eslint-disable-next-line no-control-regex
    notes: typeof raw.notes === 'string' ? raw.notes.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').slice(0, NOTES_MAX) : ''
  }
}

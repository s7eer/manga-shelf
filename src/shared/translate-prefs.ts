/** What the reader chose for translated chapters: how the lines sound, and how they are lettered. */

export const STYLES = ['balanced', 'close', 'action', 'drama', 'saudi'] as const
export type TranslateStyle = (typeof STYLES)[number]

export const LETTERING_FONTS = ['baloo', 'readex', 'playpen', 'vazirmatn', 'plex'] as const
export type LetteringFont = (typeof LETTERING_FONTS)[number]

export const LETTERING_SIZES = ['small', 'medium', 'large'] as const
export type LetteringSize = (typeof LETTERING_SIZES)[number]

export interface Lettering {
  font: LetteringFont
  size: LetteringSize
}

export interface TranslatePrefs extends Lettering {
  style: TranslateStyle
  /** The reader's own instructions, added to the style. */
  notes: string
}

/** Longest instructions of one's own: enough for a few wishes, not a second prompt. */
export const NOTES_MAX = 500

export const DEFAULT_TRANSLATE_PREFS: TranslatePrefs = { style: 'balanced', notes: '', font: 'baloo', size: 'medium' }

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback)

/** Any value as sound preferences; whatever is not usable falls back to the usual choice. */
export function readTranslatePrefs(value: unknown): TranslatePrefs {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  return {
    style: oneOf(STYLES, raw.style, DEFAULT_TRANSLATE_PREFS.style),
    font: oneOf(LETTERING_FONTS, raw.font, DEFAULT_TRANSLATE_PREFS.font),
    size: oneOf(LETTERING_SIZES, raw.size, DEFAULT_TRANSLATE_PREFS.size),
    // eslint-disable-next-line no-control-regex
    notes: typeof raw.notes === 'string' ? raw.notes.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').slice(0, NOTES_MAX) : ''
  }
}

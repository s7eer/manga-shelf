/** Every language the app translates into, and the row for one. */
import { ARABIC } from './arabic'
import { ENGLISH } from './english'
import type { LanguageId, LanguageRow } from './types'

export type { LanguageId, LanguageRow, LanguageStyle, LanguageFace, LanguageAlready, LanguageOrdinary, LanguageTitles, Direction, WordKey } from './types'

/** The ids there are. */
export const LANGUAGE_IDS: readonly LanguageId[] = ['ar', 'en']

/** The rows there are. */
export const LANGUAGES: readonly LanguageRow[] = [ARABIC, ENGLISH]

/** Is this one of the languages the app knows? */
export const isLanguageId = (value: unknown): value is LanguageId => value === 'ar' || value === 'en'

/** A language from a request. Throws when it is none. */
export function readLanguage(value: unknown): LanguageId {
  if (!isLanguageId(value)) throw new Error('Not a language.')
  return value
}

/** The row for a language id, and Arabic for anything else. */
export function languageOf(id: unknown): LanguageRow {
  return LANGUAGES.find((row) => row.id === id) ?? ARABIC
}

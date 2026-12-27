/** The language somebody translates into who starts the app for the first time. */
import { isLanguageId, type LanguageId } from '../shared/languages/index'

/** `known`: the languages Windows says that they read. English stands in that list of nearly everybody, so any other one the app knows comes first. */
export const firstLanguage = (known: readonly string[]): LanguageId =>
  known.map((tag) => tag.toLowerCase().split('-')[0]).filter(isLanguageId).find((id) => id !== 'en') ?? 'en'

import type { LanguageId } from './languages/index'
import { arabicWords, saysEnough, wordByWord, type WordOfName } from './name-spelling'
import type { NovelTranslation } from './novel'
import { THE } from './ordinary-words'
import { nameKey } from './title-key'
import type { KnownName } from './translate'

/**
 * A name that was corrected in the names book, corrected in chapters that were translated before: of novels and of
 * pages alike. Arabic writes "and", "to", "with" and "the" onto a word, so those may stand before the name; inside
 * another word it is left alone.
 */

/** How a name was written, and how it is written now. A `person` may have a name that only begins like "the" (اليان). */
export interface Spelling {
  from: string
  to: string
  person?: boolean
}

const plain = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Does a text say this name? With "and", "to", "with" and "the" before it in Arabic, as above. */
export function says(text: string, written: string, language: LanguageId = 'ar'): boolean {
  if (language !== 'ar') return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${plain(written)}(?![\\p{L}\\p{M}\\p{N}])`, 'u').test(text)
  if (!text.includes(written.replace(THE, ''))) return false
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])[وف]?(?:[بلك]?${plain(written)}${THE.test(written) ? `|${plain(written.replace(THE, 'لل'))}` : ''})(?![\\p{L}\\p{M}\\p{N}])`, 'u').test(text)
}

/** A name as it is written now, and how it stands in what was translated. */
export interface Named extends KnownName {
  ways: readonly string[]
}

/** A way of writing a name and what it is now: the whole, and every word of one in Arabic letters, for people are often called by one of their names only. */
const parts = ({ name, written }: Named, way: string, language: LanguageId): WordOfName[] =>
  (language === 'ar' ? [[name, way, written], ...wordByWord(name, way, written).filter(([, word]) => word !== way)] : [[name, way, written]])

/** What to correct in it. What two names were written like is left alone, unless both are one by now: nobody can tell which is meant. */
export function spellingsOf(names: readonly Named[], language: LanguageId = 'ar'): Spelling[] {
  const wrong = names.flatMap((entry) => entry.ways.filter((way) => way !== entry.written).flatMap((way) => parts(entry, way, language)
    .flatMap(([name, from, to]) => (from !== to && (from === way || saysEnough(from)) ? [{ name, from, to, person: !!entry.gender }] : []))))
  if (!wrong.length) return []
  /** Who is written like this, in full or in part. */
  const written = new Map<string, [entry: Named, way: string][]>(wrong.map(({ from }) => [from, []]))
  const wordsIn = (way: string): string[] => (language === 'ar' ? arabicWords(way) : way.split(/[\s\-‐-―]+/u).filter(Boolean))
  for (const entry of names) for (const way of entry.ways) for (const part of [way, ...wordsIn(way)]) written.get(part)?.push([entry, way])
  /** Another name, or a word of one, is written like this and should be something else. */
  const isShared = ({ name, from, to }: typeof wrong[number]): boolean =>
    written.get(from)!.some(([entry, way]) => parts(entry, way, language).some(([other, same, its]) => same === from && its !== to && nameKey(other) !== nameKey(name)))
  const found = new Map<string, Spelling>()
  for (const entry of wrong) if (!found.has(entry.from) && !isShared(entry)) found.set(entry.from, { from: entry.from, to: entry.to, ...(entry.person ? { person: true } : {}) })
  return [...found.values()]
}

/** Corrects a text with all of them at once, the longest first, so that none is corrected into another one. What is written right stays. */
export function speller(spellings: readonly Spelling[], language: LanguageId = 'ar'): (text: string) => string {
  const now = new Map<string, string>()
  for (const { from, to, person } of spellings) {
    if (from.length < 2 || from === to) continue
    now.set(from, to)
    // "To the" is written as one: للدفتر.
    if (language === 'ar' && !person && THE.test(from)) now.set(from.replace(THE, 'لل'), THE.test(to) ? to.replace(THE, 'لل') : `ل${to}`)
  }
  if (!now.size) return (text) => text
  // "رودي" is "رودي غراي" now: where that stands already, the first word of it is not corrected again.
  for (const to of [...now.values()]) if (!now.has(to)) now.set(to, to)
  const names = [...now.keys()].sort((a, b) => b.length - a.length).map(plain).join('|')
  if (language !== 'ar') {
    const found = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(${names})(?![\\p{L}\\p{M}\\p{N}])`, 'gu')
    return (text) => text.replace(found, (_all, name: string) => now.get(name)!)
  }
  const found = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])([وف]?[بلك]?)(${names})(?![\\p{L}\\p{M}\\p{N}])`, 'gu')
  return (text) => text.replace(found, (_all, before: string, name: string) => before + now.get(name)!)
}

export const respell = (text: string, from: string, to: string, person = false, language: LanguageId = 'ar'): string => speller([{ from, to, person }], language)(text)

/** A kept translation of a novel's chapter with the names as the names book has them now, in its text as well as in its own list. */
export function respelled(kept: NovelTranslation, book: readonly KnownName[], language: LanguageId = 'ar'): NovelTranslation {
  const own = Object.entries(kept.names ?? {})
  const now = new Map(book.map((entry) => [entry.name, entry]))
  const wanted = (name: string): string => now.get(name)?.written ?? kept.names![name]
  const wrong = own.filter(([name, arabic]) => wanted(name) !== arabic
    // Two names of this chapter were written the same way, and now they are not: nobody can tell which of them is meant.
    && own.every(([other, same]) => same !== arabic || wanted(other) === wanted(name)))
  if (!wrong.length) return kept
  const spell = speller(spellingsOf(own.map(([name, way]) => ({ name, written: wanted(name), gender: now.get(name)?.gender, ways: [way] })), language), language)
  return {
    ...kept,
    paragraphs: Object.fromEntries(Object.entries(kept.paragraphs).map(([n, line]) => [n, spell(line)])),
    names: { ...kept.names, ...Object.fromEntries(wrong.map(([name]) => [name, wanted(name)])) }
  }
}

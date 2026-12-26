import type { NovelTranslation } from './novel'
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

/** "The" at the beginning of a name: الدفتر. */
const THE = /^ال(?=\p{L}{2})/u
const plain = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Corrects a text with all of them at once, the longest first, so that none is corrected into another one. */
export function speller(spellings: readonly Spelling[]): (text: string) => string {
  const now = new Map<string, string>()
  for (const { from, to, person } of spellings) {
    if (from.length < 2 || from === to) continue
    now.set(from, to)
    // "To the" is written as one: للدفتر.
    if (!person && THE.test(from)) now.set(from.replace(THE, 'لل'), THE.test(to) ? to.replace(THE, 'لل') : `ل${to}`)
  }
  if (!now.size) return (text) => text
  const names = [...now.keys()].sort((a, b) => b.length - a.length).map(plain).join('|')
  const found = new RegExp(`(?<![\\p{L}\\p{M}])([وف]?[بلك]?)(${names})(?![\\p{L}\\p{M}])`, 'gu')
  return (text) => text.replace(found, (_all, before: string, name: string) => before + now.get(name)!)
}

export const respell = (text: string, from: string, to: string, person = false): string => speller([{ from, to, person }])(text)

/** A kept translation of a novel's chapter with the names as the names book has them now, in its text as well as in its own list. */
export function respelled(kept: NovelTranslation, book: readonly KnownName[]): NovelTranslation {
  const own = Object.entries(kept.names ?? {})
  const now = new Map(book.map((entry) => [entry.name, entry]))
  const wanted = (name: string): string => now.get(name)?.arabic ?? kept.names![name]
  const wrong = own.filter(([name, arabic]) => wanted(name) !== arabic
    // Two names of this chapter were written the same way, and now they are not: nobody can tell which of them is meant.
    && own.every(([other, same]) => same !== arabic || wanted(other) === wanted(name)))
  if (!wrong.length) return kept
  const spell = speller(wrong.map(([name, from]) => ({ from, to: wanted(name), person: !!now.get(name)?.gender })))
  return {
    ...kept,
    paragraphs: Object.fromEntries(Object.entries(kept.paragraphs).map(([n, line]) => [n, spell(line)])),
    names: { ...kept.names, ...Object.fromEntries(wrong.map(([name]) => [name, wanted(name)])) }
  }
}

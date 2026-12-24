import type { NovelTranslation } from '../../../shared/novel'
import type { KnownName } from '../../../shared/translate'

/** "The" at the beginning of a name: الدفتر. */
const THE = /^ال(?=\p{L}{2})/u

/**
 * A name that was corrected in the names book, corrected in chapters that were
 * translated before. Arabic writes "and", "to", "with" and "the" onto a word, so
 * those may stand before the name; inside another word it is left alone.
 * A `person` may have a name that only begins like "the" (اليان).
 */
export function respell(text: string, from: string, to: string, person = false): string {
  if (from.length < 2 || from === to) return text
  const swap = (line: string, name: string, before: string, next: string): string => (line.includes(name)
    ? line.replace(new RegExp(`(?<![\\p{L}\\p{M}])(${before})${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'gu'), (_all, kept: string) => kept + next) : line)
  const done = swap(text, from, '[وف]?[بلك]?', to)
  // "To the" is written as one: للدفتر.
  return !person && THE.test(from) ? swap(done, from.replace(THE, 'لل'), '[وف]?', THE.test(to) ? to.replace(THE, 'لل') : `ل${to}`) : done
}

/** A kept translation with the names as the names book has them now, in its text as well as in its own list. */
export function respelled(kept: NovelTranslation, book: readonly KnownName[]): NovelTranslation {
  const names = { ...kept.names }
  let { paragraphs } = kept
  for (const { name, arabic, gender } of book) {
    const before = names[name]
    if (!before || before === arabic) continue
    paragraphs = Object.fromEntries(Object.entries(paragraphs).map(([n, line]) => [n, respell(line, before, arabic, !!gender)]))
    names[name] = arabic
  }
  return { ...kept, paragraphs, names }
}

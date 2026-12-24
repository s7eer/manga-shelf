import type { NovelTranslation } from '../../../shared/novel'
import type { KnownName } from '../../../shared/translate'

/**
 * A name that was corrected in the names book, corrected in chapters that were
 * translated before. Arabic writes "and", "to", "with" and "the" onto a word, so
 * those may stand before the name; inside another word it is left alone.
 */
export function respell(text: string, from: string, to: string): string {
  if (from.length < 2 || from === to || !text.includes(from)) return text
  const name = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(`(?<![\\p{L}\\p{M}])([وف]?[بلك]?)${name}(?![\\p{L}\\p{M}])`, 'gu'), (_all, before: string) => before + to)
}

/** A kept translation with the names as the names book has them now, in its text as well as in its own list. */
export function respelled(kept: NovelTranslation, book: readonly KnownName[]): NovelTranslation {
  const names = { ...kept.names }
  let { paragraphs } = kept
  for (const { name, arabic } of book) {
    const before = names[name]
    if (!before || before === arabic) continue
    paragraphs = Object.fromEntries(Object.entries(paragraphs).map(([n, line]) => [n, respell(line, before, arabic)]))
    names[name] = arabic
  }
  return { ...kept, paragraphs, names }
}

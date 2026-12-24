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

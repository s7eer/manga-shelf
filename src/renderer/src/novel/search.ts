/**
 * Finding words in a chapter the way people type them: without case and accents,
 * and in Arabic without vowel signs, with any alef for any other, and so on.
 */

export interface Hit {
  /** Paragraph number. */
  n: number
  start: number
  end: number
}

/** More than this is not a search any more; the count says so. */
export const MOST_HITS = 2000

// Vowel signs, the stretched line and combining accents stand for no letter of their own.
const SILENT = /[\u0300-\u036f\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed]+/g
const ALIKE: Record<string, string> = {
  '\u0671': '\u0627', '\u0649': '\u064a', '\u06cc': '\u064a', '\u0629': '\u0647', '\u06a9': '\u0643', '\u2019': "'", '\u2018': "'", '\u201c': '"', '\u201d': '"', '\u00a0': ' ', '\n': ' '
}
const HAS_ALIKE = new RegExp(`[${Object.keys(ALIKE).join('')}]`, 'g')

/** The text as it is compared. Taken letter by letter it gives the same, which `origins` counts on. */
export const fold = (text: string): string =>
  text.normalize('NFD').replace(SILENT, '').replace(HAS_ALIKE, (letter) => ALIKE[letter]).toLowerCase()

/** Where each letter of the compared text came from. Only worked out for paragraphs that have a hit. */
function origins(text: string): number[] {
  const from: number[] = []
  let at = 0
  for (const letter of text) {
    for (let i = fold(letter).length; i > 0; i--) from.push(at)
    at += letter.length
  }
  from.push(text.length)
  return from
}

/** Every place the words appear, in reading order. `folded` keeps the compared texts between keystrokes. */
export function find(paragraphs: readonly string[], query: string, folded: Map<number, string> = new Map()): Hit[] {
  const wanted = fold(query).replace(/\s+/g, ' ').trim()
  const hits: Hit[] = []
  if (!wanted) return hits
  for (let index = 0; index < paragraphs.length && hits.length < MOST_HITS; index++) {
    let text = folded.get(index)
    if (text === undefined) folded.set(index, (text = fold(paragraphs[index])))
    let at = text.indexOf(wanted)
    if (at < 0) continue
    const from = origins(paragraphs[index])
    for (; at >= 0 && hits.length < MOST_HITS; at = text.indexOf(wanted, at + wanted.length)) {
      // Up to the next letter that counts, so the vowel signs of the last one are lit with it.
      hits.push({ n: index + 1, start: from[at], end: from[at + wanted.length] })
    }
  }
  return hits
}

import { NOVEL_PART } from '../../../shared/novel'
import { countWords } from './laid'

/**
 * How a chapter is cut for translation: parts of up to two thousand words or so, each
 * following the one before it, from the paragraph that is being read on.
 */

/** A pause drawn with signs, or a number alone, reads the same in Arabic. */
export const needsTranslating = (text: string): boolean => /\p{L}/u.test(text)

/**
 * A long chapter, a whole book in one file even, is translated this many words ahead of the reader and
 * no further: what nobody comes to read costs nothing of their plan. A chapter with less than this left
 * is finished in one go.
 */
export const AHEAD_WORDS = 4000

/** Is enough ready for now? `at` is the paragraph on screen. */
export function enoughFor(texts: readonly string[], done: (n: number) => boolean, at: number): boolean {
  let missing = 0
  let ready = 0
  let open = true
  for (let n = 0; n < texts.length; n++) {
    if (!texts[n] || !needsTranslating(texts[n])) continue
    if (!done(n)) {
      missing += countWords(texts[n])
      if (n >= at) open = false
    } else if (n >= at && open) ready += countWords(texts[n])
  }
  // `open` still: everything from here to the end is there, and only a long way before it something is not.
  return missing > AHEAD_WORDS && (ready >= AHEAD_WORDS || open)
}

/** What is left over after a part is taken along when it would be less than this much of a part. */
const TAIL = 0.3
/** So much before the paragraph on screen is translated with it: it is written in a few seconds, and there is one seam less. */
const NEAR_WORDS = 300

/**
 * The next paragraphs to send, or null when nothing is missing. `texts[n]` is paragraph n, with the
 * chapter's name at 0 ('' when it is paragraph 1 itself). `from` is the paragraph on screen. `blind`: nobody
 * sees anything of this part before its end, and nothing is there yet. So it is short, and a short chapter goes whole.
 */
export function nextPart(texts: readonly string[], done: (n: number) => boolean, from: number, blind: boolean): number[] | null {
  const missing: number[] = []
  for (let n = 0; n < texts.length; n++) if (texts[n] && !done(n) && needsTranslating(texts[n])) missing.push(n)
  if (!missing.length) return null
  const words = new Map(missing.map((n) => [n, countWords(texts[n])]))
  const sum = (list: number[]): number => list.reduce((total, n) => total + words.get(n)!, 0)
  const short = blind && sum(missing) <= 2 * NOVEL_PART.firstWords
  const limit = blind && !short ? NOVEL_PART.firstWords : NOVEL_PART.words
  const here = Math.max(0, missing.findIndex((n) => n >= from))
  // The chapter's name (0) goes with its first paragraph.
  const start = short || sum(missing.slice(0, here)) <= NEAR_WORDS ? 0 : here

  const part: number[] = []
  let count = 0
  let chars = 0
  for (let index = start; index < missing.length; index++) {
    const n = missing[index]
    // The part ends where translated text begins: what follows would not follow it.
    if (part.length && texts.slice(part[part.length - 1] + 1, n).some((text, i) => text && done(part[part.length - 1] + 1 + i))) break
    if (part.length && (part.length >= NOVEL_PART.paragraphs || chars + texts[n].length > NOVEL_PART.chars)) break
    if (part.length && count >= limit * (1 - TAIL / 2) && count + words.get(n)! > limit * (1 + TAIL)) break
    if (part.length && count >= limit && sum(missing.slice(index)) > limit * TAIL) break
    part.push(n)
    count += words.get(n)!
    chars += texts[n].length
  }
  return part
}

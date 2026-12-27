import type { LanguageId } from './languages/index'
import { languageOf } from './languages/index'
import type { NovelTranslation } from './novel'
import { isInLetters } from './name-spelling'
import { THE, bareWord } from './ordinary-words'
import { textHash } from './text-hash'
import type { KnownName } from './translate'

/**
 * Which words of a translated chapter are a name, and which only look like it.
 *
 * Chinese names are short. Hu is written "هو", which is "he" as well, Lu is "لو" (if), Li "لي" (to me) and Fei "في"
 * (in): just the ones somebody corrects in the names book. Then every "he" of the chapter became the name. What the
 * book itself says tells them apart: in a paragraph that does not say the name, the word is only a word.
 *
 * Any other name is corrected wherever it stands. Arabic often says a name where the book only says "she".
 */

/** So short a name can be another word, too, even one that is not on the list. One in Arabic letters ("رين") hardly ever is. */
const SHORT = 4

/** Set into a word that is to be left alone. It is no letter and stands in no text. */
const SHIELD = '\ue000'
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Where a name stands in a text, as a part of the way through it. */
type Places = { at: number; part: number }[]
const placesOf = (text: string, pattern: RegExp): Places => [...text.matchAll(pattern)].map((match) => {
  const at = match.index + match[0].length - (match.groups?.name ?? match[0]).length
  return { at, part: at / Math.max(1, text.length) }
})

/** The name as the book writes it, or a part of it: "Rudeus" is Rudeus Greyrat. "The Ledger" is "the ledger" in the middle of a sentence, but "an" is never the name An. */
function inBook(name: string): RegExp {
  const whole = name.replace(/^the\s+/i, '')
  if (!/[\p{Lu}\p{Ll}]/u.test(name)) return new RegExp(escaped(whole), 'gu')
  const parts = whole.split(/[\s'’-]+/).filter((word) => word.length >= 3 && /^\p{Lu}/u.test(word))
  const said = [...new Set([whole, whole.toUpperCase(), ...parts, ...parts.map((word) => word.toUpperCase())])].map(escaped).join('|')
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${said})(?![\\p{L}\\p{N}])`, /^the\s/i.test(name) ? 'giu' : 'gu')
}
/** As Arabic writes it, with "and", "to" and "with" before it (as respell reads it). */
const inArabic = (arabic: string): RegExp => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])[وف]?(?:[بلك]?(?<name>${escaped(arabic)})${THE.test(arabic) ? `|(?:${escaped(arabic.replace(THE, 'لل'))})` : ''})(?![\\p{L}\\p{M}\\p{N}])`, 'gu')

/** Of the places in the Arabic those that are the name, when the book says it only so many times: each time the nearest one. */
function nearest(said: Places, found: Places): Set<number> {
  const pairs = said.flatMap((one, index) => found.map((other) => ({ index, at: other.at, far: Math.abs(one.part - other.part) }))).sort((a, b) => a.far - b.far)
  const [taken, chosen] = [new Set<number>(), new Set<number>()]
  for (const { index, at } of pairs) if (!taken.has(index) && !chosen.has(at)) { taken.add(index); chosen.add(at) }
  return chosen
}

/** The kept translation, ready to have these names corrected (respell.ts): words that only look like one of them are shielded. `texts` = the chapter as the book writes it. */
export function shielded(kept: NovelTranslation, book: readonly KnownName[], texts: readonly string[], language: LanguageId = 'ar'): NovelTranslation {
  const { isAlsoWord, isMeant } = languageOf(language).ordinary
  const corrected = book.filter(({ name, written }) => kept.names?.[name] && kept.names[name] !== written)
  if (!corrected.length) return kept
  const byMark = new Map(texts.map((text) => [textHash(text), text]))
  /** What the book says in this paragraph; undefined when it says something else by now. */
  const original = (n: string): string | undefined => {
    const mark = kept.marks?.[n]
    if (mark) return texts[Number(n)] !== undefined && textHash(texts[Number(n)]) === mark ? texts[Number(n)] : byMark.get(mark)
    return kept.count === texts.length - 1 ? texts[Number(n)] : undefined
  }
  const paragraphs = { ...kept.paragraphs }
  for (const { name, written, gender } of corrected) {
    const was = kept.names![name]
    const [says, writes] = [inBook(name), inArabic(was)]
    const lines = Object.entries(paragraphs).flatMap(([n, line]) => {
      const found = placesOf(line, writes)
      const text = original(n)
      return found.length ? [{ n, line, found, said: text === undefined ? [] : placesOf(text, says) }] : []
    })
    const times = lines.reduce((sum, { said }) => sum + said.length, 0)
    const without = lines.reduce((sum, { said, found }) => sum + (said.length ? 0 : found.length), 0)
    const isWord = isAlsoWord(was) || (bareWord(was).length <= SHORT && without > times && !isInLetters(name, was)) || (!gender && THE.test(was) && /^the\s/i.test(name))
    if (!isWord) continue
    // A name already written right can stand beside the ordinary word in the same sentence.
    const right = isMeant(was) ? inArabic(written) : null
    for (const { n, line, found, said } of lines) {
      const choices = right && said.length ? [...found, ...placesOf(line, right)] : found
      if (said.length >= choices.length) continue
      const names = nearest(said, choices)
      paragraphs[n] = found.filter(({ at }) => !names.has(at)).reduceRight((text, { at }) => `${text.slice(0, at + 1)}${SHIELD}${text.slice(at + 1)}`, line)
    }
  }
  return { ...kept, paragraphs }
}

export const unshielded = (kept: NovelTranslation): NovelTranslation =>
  ({ ...kept, paragraphs: Object.fromEntries(Object.entries(kept.paragraphs).map(([n, line]) => [n, line.replaceAll(SHIELD, '')])) })

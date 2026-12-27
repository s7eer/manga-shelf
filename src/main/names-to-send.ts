import { says } from '../shared/respell'
import { NAMES_SENT, type KnownName } from '../shared/translate'

/** Which names of a work go along with a request: a long one has thousands, and each of them costs. */

/** What the names book knows of a name beside how it is written. */
export interface Met extends KnownName {
  /** The person wrote it. */
  isOwn: boolean
  /** In how many answers it stood, and in which of them last. */
  times?: number
  last?: number
}

/** So many of those that stand in the most answers are the main characters. */
const MAIN = 50

/**
 * For pages nobody can say beforehand who is on them. So these go along: what the person wrote, the main characters, who stands
 * in the lines just `before`, and then whoever was met last. The first names of a book in which nothing was counted yet are its
 * main characters, and its last ones those that were met last.
 */
export function namesForPages<T extends Met>(names: readonly T[], before: readonly string[], most = NAMES_SENT): T[] {
  const text = before.join('\n')
  const main = [...names].sort((a, b) => (b.times ?? 0) - (a.times ?? 0)).slice(0, MAIN)
  const latest = [...names].reverse().sort((a, b) => (b.last ?? 0) - (a.last ?? 0))
  return [...new Set([...names.filter(({ isOwn }) => isOwn), ...main, ...names.filter(({ written }) => says(text, written)), ...latest])].slice(0, most)
}

/** Shorter words ("the", "of", "Sir") do not say which name is meant. */
const TELLING = 4
/** However a site writes its accents, its apostrophes and its hyphens. */
const plain = (text: string): string => text.normalize('NFKD').replace(/(?<=\p{Script=Latin})\p{M}+/gu, '').replace(/[‘’ʼ´`]/g, "'").replace(/[‐-―]/g, '-').toLowerCase()

/**
 * The names a text is about. Those that stand in it come first, then those of which one word does ("Harun" of
 * "Harun al-Rashid").
 */
export function namesIn(text: string, names: readonly KnownName[], most = NAMES_SENT): KnownName[] {
  const said = plain(text)
  const words = new Set(said.split(/[^\p{L}\p{N}]+/u))
  const whole: KnownName[] = []
  const partly: KnownName[] = []
  for (const entry of names) {
    const name = plain(entry.name)
    // "An" does not stand in "and".
    const isShort = name.length < TELLING && /^\p{Script=Latin}+$/u.test(name)
    if (isShort ? words.has(name) : said.includes(name)) whole.push(entry)
    else if (name.split(/[\s'-]+/).some((word) => word.length >= TELLING && said.includes(word))) partly.push(entry)
  }
  return [...whole, ...partly].slice(0, most)
}

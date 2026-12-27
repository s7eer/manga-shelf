import type { LanguageId } from './languages/index'
import { THE, bareWord, isAlsoWord, isMeant } from './ordinary-words'
import { nameKey } from './title-key'

/**
 * Two ways of writing one name in Arabic: whether one may be corrected into the other, and where.
 *
 * A name in Arabic letters ("توكيو" for Tokio) can be spelled in several ways, and all of them mean nothing but this name. One
 * that was translated ("السجل" for The Ledger) is a word like others: it stands elsewhere without being the name, it has forms
 * ("قائد", "قائدة") that are each right in their sentence, and what stands around it agrees with it.
 */

const LATIN = /\p{Script=Latin}/u
const BETWEEN = /[\s\-‐-―·・.,'’]+/u
/** They join a name and have no word of their own in Arabic. */
const JOINING = new Set(['the', 'of', 'and', 'a', 'an'])

/** The words of a name as it is written on the page. */
export const latinWords = (name: string): string[] => name.split(BETWEEN).filter((word) => nameKey(word) && !JOINING.has(nameKey(word)))
/** The words of a name in Arabic, and what stands between them. */
export const arabicWords = (arabic: string): string[] => arabic.split(/[\s\-‐-―]+/u)
const ARABIC_WORD = /[^\s\-‐-―]+/gu
/** A short word, or one that has a meaning, is not always the name when it stands alone: "هو" is Hu, and "he". */
export const saysEnough = (word: string): boolean => word.length > 2 && !isAlsoWord(word)

/**
 * How a word sounds, roughly and in the same letters for both alphabets: p is b, g and j are k, z and sh are s. Vowels say
 * nothing, for Arabic writes them or leaves them out.
 */
const once = (sounds: string): string => sounds.replace(/(.)\1+/g, '$1')
const latinSound = (name: string): string => once(name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/x(?=[iu])|sch|tch|[sczt]h|c(?=[eiy])|z/g, 's').replace(/ph|v/g, 'f').replace(/(?<=[bdgkrw])h|h$/g, '').replace(/x/g, 'ks').replace(/[cqgj]/g, 'k').replace(/p/g, 'b')
  .replace(/[^a-z]|[aeiouwy]/g, ''))
const ARABIC = new Map(Object.entries({ s: 'سشصزذظثچ', k: 'كقغجخگ', t: 'تط', d: 'دض', f: 'فڤ', b: 'بپ', l: 'ل', r: 'ر', m: 'م', n: 'ن', h: 'هح' }).flatMap(([sound, letters]) => [...letters].map((letter) => [letter, sound] as const)))
const arabicSound = (arabic: string): string => once([...bareWord(arabic).replace(/تش/g, 'ش').replace(/[ةه]$/, '')].map((letter) => ARABIC.get(letter) ?? '').join(''))

/** How many sounds have to change to make one of the other. */
function apart(one: string, other: string): number {
  let row = Array.from({ length: other.length + 1 }, (_, at) => at)
  for (const [at, sound] of [...one].entries()) {
    const next = [at + 1]
    for (let to = 1; to <= other.length; to++) next[to] = Math.min(next[to - 1] + 1, row[to] + 1, row[to - 1] + (sound === other[to - 1] ? 0 : 1))
    row = next
  }
  return row[other.length]
}

/** The same consonants alone can also be a word like سماء for Sama. */
export function soundsLike(name: string, arabic: string): boolean {
  if (!LATIN.test(name)) return false
  const wanted = latinSound(name)
  return [arabic, arabic.replace(THE, '')].map(arabicSound).some((sound) => apart(wanted, sound) <= Math.floor(Math.max(wanted.length, sound.length) / 3))
}

/** Is this Arabic the name itself, and not what it means? */
export const isInLetters = (name: string, arabic: string): boolean => !isMeant(arabic) && soundsLike(name, arabic)

/** A word of a name: as it is on the page, as it is written in Arabic, and as it should be. */
export type WordOfName = [name: string, from: string, to: string]

const SPACES = /[\s\-‐-―]+/u
const plainWords = (text: string): string[] => text.split(SPACES).filter(Boolean)

/** The words of a name that are in Arabic letters, each beside its own. None where one way of writing it has more words than the other. */
export function wordByWord(name: string, from: string, to: string, language: LanguageId = 'ar'): WordOfName[] {
  if (language !== 'ar') {
    const [words, now, right] = [name, from, to].map(plainWords)
    return words.length === now.length && now.length === right.length ? words.map((word, at): WordOfName => [word, now[at], right[at]]) : []
  }
  const [latin, now, right] = [latinWords(name), arabicWords(from), arabicWords(to)]
  if (latin.length !== now.length || now.length !== right.length) return []
  return latin.flatMap((word, at): WordOfName[] => (isInLetters(word, now[at]) && isInLetters(word, right[at]) ? [[word, now[at], right[at]]] : []))
}

/** A name with other words in it. `change` gets each one that is in Arabic letters, and how it is called. */
export function withWords(name: string, arabic: string, change: (word: string, written: string) => string, language: LanguageId = 'ar'): string {
  if (language !== 'ar') {
    const [words, written] = [plainWords(name), plainWords(arabic)]
    if (written.length !== words.length) return arabic
    let at = 0
    return arabic.replace(/[^\s\-‐-―]+/gu, (word) => change(words[at++], word))
  }
  const latin = latinWords(name)
  if (arabicWords(arabic).length !== latin.length) return arabic
  let at = 0
  return arabic.replace(ARABIC_WORD, (written) => { const word = latin[at++]; return isInLetters(word, written) ? change(word, written) : written })
}

export interface Difference {
  /** Only the spelling differs: right to correct on every page of the work. Otherwise only in the text that came with it. */
  everywhere: boolean
  /** What to correct: the words that differ, or the whole name. */
  words: WordOfName[]
}

const without = (arabic: string, ...ends: RegExp[]): string => arabicWords(arabic).map((word) => ends.reduce((left, end) => left.replace(end, ''), bareWord(word))).join(' ')
const ENDING = /(?<=.{2})(?:ات|ون|ين|ان|ية|[ةيىها])$/u
/** The same words, with "the" or without it, or with other ends: "سجل" and "السجل", "قائد" and "قائدة". */
export const isSameWord = (one: string, other: string): boolean => without(one, THE) === without(other, THE) || without(one, THE, ENDING) === without(other, THE, ENDING)
/** "ة" of a woman or a thing like one, or "ي" of whoever speaks: "أخي". What stands around a name agrees with its first word. */
const firstEnd = (arabic: string): string => /[ةي]?$/.exec(bareWord(arabicWords(arabic)[0]))![0]
/** It names something that everybody knows by then: "النقابة" is the guild, and "نقابة" any. */
const isDefinite = (arabic: string): boolean => arabicWords(arabic).length > 1 || THE.test(bareWord(arabic))

/** What to correct where a name is written `from` and should be `to`; null when both are right, or when nobody can say. */
export function difference(name: string, from: string, to: string, person = false, language: LanguageId = 'ar'): Difference | null {
  if (from === to) return null
  if (language !== 'ar') return { everywhere: true, words: [[name, from, to]] }
  const [now, right] = [arabicWords(from), arabicWords(to)]
  const whole = (everywhere: boolean): Difference => ({ everywhere: everywhere && (now.length > 1 || saysEnough(from)), words: [[name, from, to]] })
  if (without(from) === without(to)) return whole(true)
  if (without(from, THE) === without(to, THE)) return null
  const words = wordByWord(name, from, to).filter(([, one, other]) => one !== other)
  if (words.length && words.length === now.filter((word, at) => word !== right[at]).length) return words.every(([, word]) => saysEnough(word)) ? { everywhere: true, words } : whole(true)
  if (LATIN.test(name) ? isInLetters(name, from) && isInLetters(name, to) : person && arabicSound(from) === arabicSound(to)) return whole(true)
  // Other words for the same.
  if (isDefinite(from) && isDefinite(to)) return isSameWord(from, to) || firstEnd(from) !== firstEnd(to) ? null : whole(false)
  // A person who is called Rain, and once "مطر".
  return person && (isInLetters(name, from) || isInLetters(name, to)) ? whole(false) : null
}

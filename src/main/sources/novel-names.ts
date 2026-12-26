/**
 * What a chapter of a novel in Arabic is called. Its number is said once: translators write it into the name in every way there
 * is ("Chapter_099", "¹⁴¹", "الفصل التاسع والتسعون"), and often there is nothing else in it.
 */
import { latinDigits } from '../../shared/chapter-order'

/** Vowel signs, stretched letters ("الرابـــع") and letters nobody sees may stand between any two others. */
const loose = (word: string): string => [...word].map((letter) => `[${letter}${letter.toUpperCase()}][\\u0640\\p{M}\\p{Cf}]*`).join('')
const WORD = `(?:${['الفصل', 'فصل', 'الحلقة', 'التشابتر', 'chapter', 'episode', 'ch', 'ep'].map(loose).join('|')})(?!\\p{L})`
const SIGNS = '[\\s.:_#()<>[\\]\\-–—|،,/*~]*'
/** Every way a digit is written there: 1, ١, ۱ and ¹. */
const DIGITS = '[\\d٠-٩۰-۹⁰¹²³⁴-⁹]+'
const NUMBER = `(${DIGITS}(?:[.,]${DIGITS})?)`
const NOTHING = '[^\\p{L}\\p{N}]*'
/** "الفصل 12", "Ch-012": the word and its number. Then "12." and "12 -", for a number alone needs a sign after it. */
const WITH_WORD = new RegExp(`^${NOTHING}${WORD}${SIGNS}${NUMBER}`, 'u')
const ALONE = new RegExp(`^${NOTHING}${NUMBER}(?![.,]?${DIGITS})(?=\\s*(?:[.:_\\-–—|)>\\]،,/~]|${WORD}\\s*$|${NOTHING}$))`, 'u')
/** Nothing but the word, the number once more, or both: "(Ch-012)". */
const AGAIN = new RegExp(`^${NOTHING}(?:${WORD}(?:${SIGNS}${NUMBER})?|${NUMBER})${NOTHING}$`, 'u')

/** Letters as they are compared: no signs over them, no stretching, one form of alef. */
export const plainLetters = (text: string): string => latinDigits(text.normalize('NFKC')).toLowerCase()
  .replace(/[\u0640\p{M}\p{Cf}]/gu, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim()
export const lettersOf = (text: string): string => plainLetters(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const ONES = 'اول|اولي|حادي|حاديه|احدي|واحده?|اثنا|اثني|اثنان|ثانيه?|ثالثه?|ثلاثه?|رابعه?|اربعه?|خامسه?|خمسه?|سادسه?|سته?|سابعه?|سبعه?|ثامنه?|ثماني?ه?|تاسعه?|تسعه?|عاشره?|عشره?'
const TENS = '(?:عشر|ثلاث|اربع|خمس|ست|سبع|ثمان|تسع)(?:ون|ين)|(?:ثلاث|اربع|خمس|ست|سبع|ثمان|تسع)?(?:مئه|مائه|مايه)|(?:مئ|مائ)(?:تان|تين)'
/** "الفصل الخامس والعشرون", "الفصل مئتان وخمسة": a number in words, and nothing else. */
const IN_WORDS = new RegExp(`^(?:ال)?(?:فصل|حلقه|تشابتر)(?: و? ?(?:ال)?(?:${ONES}|${TENS}|بعد))+$`, 'u')

const FIRST_TEN = ['اول|اولي|واحد', 'ثاني|ثانيه', 'ثالث|ثالثه', 'رابع|رابعه', 'خامس|خامسه', 'سادس|سادسه', 'سابع|سابعه', 'ثامن|ثامنه', 'تاسع|تاسعه', 'عاشر|عاشره']
/** "الفصل الخامس" is chapter five. In a novel whose parts are counted through it is chapter 110 as well, and the words say more than the number. */
function isAnother(words: string, number: number | null): boolean {
  const said = / (?:ال)?(\p{L}+)$/u.exec(words)?.[1]
  const at = words.split(' ').length === 2 && said ? FIRST_TEN.findIndex((ways) => ways.split('|').includes(said)) : -1
  return at >= 0 && number !== null && Math.floor(number) !== at + 1
}

/**
 * What a line says besides the chapter's number: "" for "Chapter_099", ".99", "¹⁴¹" or "الفصل التاسع والتسعون", "قيمة (3)" for
 * "100 - قيمة (3)". Null when it does not say the number: "10 أيام" is not chapter ten.
 */
export function besidesNumber(line: string, number: number | null): string | null {
  const text = line.trim()
  const isIt = (digits: string | undefined): boolean => digits !== undefined && Number(latinDigits(digits.normalize('NFKC')).replace(',', '.')) === number
  const said = [WITH_WORD.exec(text), ALONE.exec(text)].find((found) => found && isIt(found[1]))
  if (said) {
    const rest = text.slice(said[0].length).replace(/^[\s.:_\-–—|،,/~>]+|_+$/g, '').trim()
    const again = AGAIN.exec(rest)
    const number = again?.[1] ?? again?.[2]
    return !/[\p{L}\p{N}]/u.test(rest) || (again && (number === undefined || isIt(number))) || IN_WORDS.test(lettersOf(rest)) ? '' : rest
  }
  // "الفصل الخامس: خطوة أولى": in words, and then a name.
  const [before, ...after] = text.replace(/\([\p{N}\s]+\)/gu, '').split(/\s*[:|–—-]\s*/)
  if (!IN_WORDS.test(lettersOf(before)) || isAnother(lettersOf(before), number)) return null
  const rest = after.join(' - ').trim()
  return /[\p{L}\p{N}]/u.test(rest) ? rest : ''
}

/** "الفصل 100: قيمة (3)": the number once, and the name where there is one. What stands before the first chapter goes by its name alone. */
export function novelName(number: number | null, title: string | null): string {
  const said = (title ?? '').replace(/\p{Cf}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim()
  if (number === null) return said || 'فصل خاص'
  const rest = besidesNumber(said, number) ?? said
  if (!rest) return `الفصل ${number}`
  return number === 0 ? rest : `الفصل ${number}: ${rest}`
}

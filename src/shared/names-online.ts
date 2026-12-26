/**
 * Names for lists that are online. AniList, Wikipedia and ComicVine know a work by its name in Latin letters; a folder may
 * be called "هجوم العمالقة", or both at once. Pure.
 */
import { soundOfName } from './typed-name'

/** A letter that is not a Latin one: ه, 巨, Д. */
const OTHER_LETTER = /[^\p{Script=Latin}\P{L}]/u
export const hasOtherLetters = (name: string): boolean => OTHER_LETTER.test(name)

/** Words that say what a work is, where it lies, or who made it ready, and never how it is called. */
const NO_NAME = new RegExp(`^(?:${[
  'manga|manhwa|manhua|webtoon|comics?|novel|raws?|v(?:ol(?:ume)?s?)?|ch(?:apters?)?|seasons?|parts?|ep|new|folder|downloads?',
  'arabic|ar|english|eng?|scans?|scanlations?|fansubs?|teams?|hd|hq|digital|official|colou?r(?:ed)?|full|complete',
  'مانجا|مانغا|مانهوا|مانها|ويبتون|كوميكس?|رواية|انمي|أنمي|مترجم[ةه]?|عربي|بالعربي[ةه]?|كامل[ةه]?|(?:ال)?فصول|(?:ال)?مجلدات|جديد|التنزيلات'
].join('|')})$`, 'iu')
/** "vol 2", "الفصل 1100". A part is a work of its own: "جوجو الجزء 7". */
const PLACE_IN_IT = /(?<!\p{L})(?:v(?:ol(?:ume)?)?|ch(?:apter)?|season|(?:ال)?(?:فصل|مجلد|موسم))[.\s]*[\d\u0660-\u0669]+(?![\p{L}\p{N}])/giu

const lettersOf = (word: string): string => word.replace(/[^\p{L}]/gu, '')
const isWord = (word: string): boolean => { const letters = lettersOf(word); return letters !== '' && !NO_NAME.test(letters) }
const wordsOf = (name: string): string[] => name.split(/[\s_]+/).filter(Boolean)
const saying = (words: readonly string[]): number => words.filter(isWord).map(lettersOf).join('').length

/** Without the tag of a group in front, years, chapters, and what stands in brackets but is no name: "[Copperline] ون بيس (2018)" is "ون بيس". */
const bare = (name: string): string[] => wordsOf(name.replace(/_/g, ' ').replace(/^\s*\[[^\]]*\]/, ' ').replace(PLACE_IN_IT, ' ')
  .replace(/\[[^\]]*\]|\([^)]*\)/g, (tag) => { const words = wordsOf(tag.slice(1, -1)); return words.every(isWord) ? ` ${words.join(' ')} ` : ' ' }))

/**
 * The name in Latin letters: "Attack on Titan" of "هجوم العمالقة - Attack on Titan". Null when there is none. A single word
 * behind an Arabic name is often a site or a team ("ون بيس Hazelwood"), unless it sounds like the name ("برسيرك | Berserk").
 */
export function latinPart(name: string): string | null {
  if (!hasOtherLetters(name)) return saying(wordsOf(name)) >= 2 ? name : null
  const runs: string[][] = [[]]
  const others: string[] = []
  for (const word of bare(name)) {
    if (!hasOtherLetters(word)) { runs.at(-1)!.push(word); continue }
    runs.push([])
    if (isWord(word)) others.push(word)
  }
  const best = runs.reduce((most, run) => (saying(run) > saying(most) ? run : most))
  if (saying(best) < 2) return null
  const found = best.join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}!?.]+$/gu, '')
  const isName = best === runs[0] || best.filter(isWord).length > 1 || !/\p{Script=Arabic}/u.test(name) || soundOfName(found) === soundOfName(others.join(' '))
  return isName ? found : null
}

/** The words of a name in other letters that are the name, to search by: "مانجا ون بيس Hazelwood" is "ون بيس". One in Latin letters stays as it is. */
export function searchWords(name: string): string {
  if (!hasOtherLetters(name)) return name
  const signs = latinPart(name) ? 0 : 2
  const words = bare(name).filter((word) => !NO_NAME.test(lettersOf(word)) && (hasOtherLetters(word) || !signs || lettersOf(word).length <= signs))
  return words.join(' ') || name
}

/** A name nobody at AniList, Wikipedia or ComicVine knows: there is nothing in it but other letters. */
export const isOnlyInOtherLetters = (name: string): boolean => hasOtherLetters(name) && !latinPart(name)

/** Chapters and works of a translation file in the words of the app: what came, what was left alone, and why. */
import { apart } from '../../../shared/apart'
import { languageOf, type LanguageId } from '../../../shared/languages/index'
import { inSentence } from '../../../shared/next-up'
import { splitNovelFile } from '../../../shared/novel'
import { nameKey } from '../../../shared/title-key'
import { chaptersInShort, MOST_OF_TEXT, type FileChapter, type TranslationFile } from '../../../shared/translation-file'
import { partsOf, siteAddress } from '../../../shared/translation-fit'
import type { Chapter } from '../../../shared/types'
import type { Addition, Misfit, Work } from './compare'

type Called = Pick<FileChapter, 'number' | 'name'>

/** The words the app itself gives to a file with a number. */
const GIVEN = /^(?:(?:Season|Volume) [\d.]+ )?(?:Chapter|Volume) [\d.]+[a-z]?$/i
/** What a chapter is called for somebody else. A file on this disk may be called by anything, so there its number has to do. */
export function nameForOthers({ web }: Pick<Work, 'web'>, { label, number, kind, file }: Chapter): string {
  const isOfFile = !web && (kind !== 'text' || nameKey(splitNovelFile(file)?.name ?? '').includes(nameKey(label)))
  return isOfFile && Number.isFinite(number) && !GIVEN.test(label) ? `Chapter ${number}` : label
}

/** A longer name does not fit into a notice. */
const LONG_NAME = 24
/** "chapter 307", "chapters 307-309, 312", "volume 3", "12 chapters", or the name of a special. */
export function chapterWords(chapters: readonly Called[]): string {
  const [{ number, name } = { number: null, name: '' }] = chapters
  if (chapters.length === 1) return number !== null && (name.length > LONG_NAME || !/\p{L}/u.test(name)) ? `chapter ${number}` : apart(inSentence(name))
  const short = chaptersInShort(chapters)
  return /^\d+ chapters$/.test(short) ? short : /^\d/.test(short) ? `chapters ${short}` : short.replace('Volumes', 'volumes')
}
/** The same at the beginning of a sentence. */
export const asStart = (words: string): string => words.replace(/^(?:a part|parts|chapters?|volumes?)(?= )/, (word) => word[0].toUpperCase() + word.slice(1))

/** What a chapter is called here. In a book its number only says where in the book it stands. */
function calledHere({ chapter, targets }: Addition): Called {
  const found = targets.find((target) => target.chapter)
  if (!found?.chapter) return chapter
  const { number, label } = found.chapter
  return { number: Number.isFinite(number) && (chapter.kind === 'pages' || !!found.work?.web) ? number : null, name: label }
}
export const chaptersHere = (additions: readonly Addition[]): string => chapterWords(additions.map(calledHere))

/** Somebody stopped on the way, and the rest of it is not here either. */
function isInPart({ chapter: { translation }, targets }: Addition): boolean {
  const all = 'pages' in translation ? translation.pageCount : translation.count * MOST_OF_TEXT
  return targets.every(({ own }) => new Set(Object.keys({ ...partsOf(translation), ...(own && partsOf(own)) })).size < all)
}
/** "chapters 1-3 are in Arabic now, chapter 2 only in part.", "a part of chapter 1 is in Arabic now." */
export function chaptersAdded(additions: readonly Addition[], language: LanguageId = 'ar'): string {
  const parts = additions.filter(isInPart)
  const isOne = additions.length === 1
  const what = `${parts.length < additions.length ? '' : isOne ? 'a part of ' : 'parts of '}${chaptersHere(additions)} ${isOne ? 'is' : 'are'} in ${languageOf(language).name} now`
  return parts.length && parts.length < additions.length ? `${what}, ${chaptersHere(parts)} only in part.` : `${what}.`
}

/** `busy`: it is being translated at this moment. */
export type LeftAlone = Misfit | (Omit<Misfit, 'why'> & { why: 'busy' })

function reasonOf({ why, here = 0, chapter }: LeftAlone, { site }: TranslationFile): string {
  switch (why) {
    case 'count': return `${here} page${here === 1 ? '' : 's'} here, ${chapter.kind === 'pages' ? chapter.translation.pageCount : 0} in the file`
    case 'shapes': return 'other pages here'
    case 'text': return 'another text here'
    case 'unknown': return 'its pages cannot be compared'
    case 'gone': return 'its file cannot be opened'
    case 'elsewhere': return 'open the chapter first, then this file'
    case 'site': return `only on ${siteAddress(site?.url ?? '')}, which is not one of your sites`
    case 'busy': return 'being translated now'
    default: return 'not in your library'
  }
}
/** With more numbers than this nobody compares them. */
const MOST_COUNTS = 4
/** Why chapters were left alone. Those with the same reason stand in one line. */
export function linesOf(leftAlone: readonly LeftAlone[], file: TranslationFile): { chapters: string; reason: string }[] {
  const lines = new Map<string, FileChapter[]>()
  const isLong = new Set(leftAlone.flatMap((entry) => (entry.why === 'count' ? [reasonOf(entry, file)] : []))).size > MOST_COUNTS
  for (const entry of leftAlone) {
    const reason = isLong && entry.why === 'count' ? 'another number of pages here' : reasonOf(entry, file)
    lines.set(reason, [...(lines.get(reason) ?? []), entry.chapter])
  }
  return [...lines].map(([reason, chapters]) => ({ reason, chapters: asStart(chapterWords(chapters)) }))
}

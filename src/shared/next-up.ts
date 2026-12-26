import { apart } from './apart'
import { calledNumber, FILE_ENDING, isOfBook } from './chapter-name'
import { splitNovelFile, volumeOfBook } from './novel'
import { chapterOfName, inReadingOrder } from './scan-rules'
import { strayNumbers } from './stray-numbers'
import type { Chapter, Progress, Series } from './types'
import { chapterPageCount } from './variants'

/**
 * What comes next in a work: the page reading stopped at, or the next chapter
 * once that one is finished. Every "Resume" in the app asks here.
 */
export interface NextUp {
  chapter: Chapter
  page: number
  /** How far down that page, in a chapter that is read downwards (see Progress). */
  share?: number
  variant: string | null
  /** start = nothing read yet; resume = in the middle of a chapter; next = the one after it; done = nothing is left but the last one again. */
  step: 'start' | 'resume' | 'next' | 'done'
}

export type Work = Pick<Series, 'chapters'> & Partial<Pick<Series, 'away' | 'title'>>

/** Two pages lie open at a time, and a scrolled chapter ends with its last page half in view. */
const NEARLY = 1
/** A strip can be one picture or a few, forty windows long each: then this much of it has to lie behind. */
const MOST = 0.6

/** How much of its chapter lies behind a place, 0 to 1. A page that is open counts whole, one that is read downwards as far as reading came. */
export const partRead = ({ page, share }: Pick<Progress, 'page' | 'share'>, pages: number | undefined): number =>
  pages ? Math.min(1, (share === undefined ? page : page - 1 + share) / pages) : 0

/** Was this chapter left at its end? A chapter that is being read again was not. */
function leftAtTheEnd(chapter: Chapter, place: Progress, read: ReadonlySet<string>): boolean {
  if (!read.has(chapter.key)) return false
  const pages = chapterPageCount(chapter, place.variant)
  if (pages === undefined) {
    // A key made from the old file name can survive a rename even when the page count did not.
    if (place.page <= 1 || chapter.kind === 'text' || /^https?:\/\//i.test(chapter.file) || Number.isFinite(Number(chapter.key))) return true
    if (chapter.key === chapter.file.replace(FILE_ENDING, '').replace(/\\/g, '/')) return true
    const old = chapterOfName({ file: chapter.key, kind: chapter.kind })
    const now = chapterOfName(chapter)
    return !old || old.chapter !== now?.chapter || old.volume !== now.volume
  }
  return place.page >= pages - NEARLY && (place.share === undefined || partRead(place, pages) >= MOST)
}

/** The numbers of these chapters never begin again. */
const rises = (chapters: readonly Chapter[]): boolean => {
  let last = Number.NEGATIVE_INFINITY
  return chapters.every(({ number }) => Number.isNaN(number) || (number >= last && ((last = number), true)))
}

/** A chapter whose file is gone (see away-chapters.ts), or that the new site of its work does not have: the place of the one that comes after it, -1 when none does. */
function afterGone({ chapters, away, title }: Work, key: string): number {
  const gone = away?.find((chapter) => chapter.key === key)
  if (!gone) return -1
  // The address of a chapter on a site says nothing of its place, its number does.
  if (/^https?:\/\//i.test(gone.file)) return rises(chapters) ? chapters.findIndex(({ number }) => number > gone.number) : -1
  // Without one of its books a novel is counted anew: the number the chapter had says nothing any more.
  if (gone.kind === 'text') return -1
  const order = inReadingOrder([...chapters, gone], title)
  return chapters.indexOf(order[order.indexOf(gone) + 1])
}

/** The chapter before or after this one, also when the file of this one was deleted while somebody reads it. */
export function besideChapter(work: Work, key: string, delta: 1 | -1): Chapter | undefined {
  const { chapters, away } = work
  const at = chapters.findIndex((chapter) => chapter.key === key)
  if (at >= 0) return chapters[at + delta]
  if (!away?.some((chapter) => chapter.key === key)) return undefined
  const after = afterGone(work, key)
  return chapters[delta > 0 ? after : (after < 0 ? chapters.length : after) - 1]
}

/** Numbers that are no place in the story, worked out once for each list. Where they count on (250, 251) the site only lacks the middle of it. */
const strays = new WeakMap<readonly Chapter[], ReadonlySet<Chapter>>()
function straysOf(chapters: readonly Chapter[]): ReadonlySet<Chapter> {
  let found = strays.get(chapters)
  if (!found) {
    const far = [...strayNumbers(chapters)]
    const countsOn = (chapter: Chapter): boolean => far.some((other) => other !== chapter && Math.abs(other.number - chapter.number) <= 1)
    strays.set(chapters, found = new Set(far.filter((chapter) => !countsOn(chapter))))
  }
  return found
}

/**
 * Where a work goes on after this chapter: the place of the one that follows, or -1 when nothing is left after `from`.
 * A notice or a side story is no part of the count and is often read out of turn. From there the story goes on where it
 * was left for it, and one that was read before is not offered again. (Marks are kept in the order they were made.)
 */
function following(chapters: readonly Chapter[], at: number, read: ReadonlySet<string>): { from: number; next: number } {
  const above = straysOf(chapters)
  const isExtra = (chapter: Chapter): boolean => !Number.isFinite(chapter.number) || above.has(chapter)
  const marks = [...read]
  const since = marks.indexOf(chapters[at].key)
  let from = at
  if (isExtra(chapters[at])) {
    // One that stands behind all chapters for good is come to again and again: there the last chapter that was read counts.
    const order = chapters.some((chapter, index) => index > at && !isExtra(chapter)) ? marks.slice(0, since) : marks
    const places = new Map(chapters.flatMap((chapter, index) => (isExtra(chapter) ? [] : [[chapter.key, index]])))
    from = places.get(order.findLast((key) => places.has(key)) ?? '') ?? at
  }
  const known = new Set(marks.slice(0, since + 1))
  return { from, next: chapters.findIndex((chapter, index) => index > from && !(isExtra(chapter) && known.has(chapter.key))) }
}

/** `place` is where reading stopped, when it ever began. */
export function nextUp(work: Work, place: Progress | undefined, read: ReadonlySet<string>): NextUp | null {
  const { chapters } = work
  if (!chapters.length) return null
  const open = (chapter: Chapter, step: NextUp['step']): NextUp => ({ chapter, page: 1, variant: null, step })
  let at = place ? chapters.findIndex((chapter) => chapter.key === place.chapterKey) : -1
  if (place && at >= 0 && !leftAtTheEnd(chapters[at], place, read)) {
    return { chapter: chapters[at], page: place.page, ...(place.share === undefined ? {} : { share: place.share }), variant: place.variant, step: 'resume' }
  }
  const after = place && at < 0 ? afterGone(work, place.chapterKey) : -1
  if (after >= 0) return open(chapters[after], 'next')
  // Marked as read by hand, never opened here: go on after the furthest of them.
  if (at < 0) at = chapters.findLastIndex((chapter) => read.has(chapter.key))
  if (at < 0) return open(chapters[0], 'start')
  const { from, next } = following(chapters, at, read)
  if (next >= 0) return open(chapters[next], 'next')
  return open(chapters[Number.isFinite(chapters[at].number) ? at : from], 'done')
}

/** "chapter 12", "chapters 1–10" and "volume 3" inside a sentence; a name of its own ("Extra: Rain") stays as it is. */
export const inSentence = (label: string): string => label.replace(/^(Chapters?|Volume)(?= \d)/, (word) => word.toLowerCase())

/** What fits on a button. The full name of a long one belongs in the list of chapters. */
const LONG_NAME = 24
export const inShort = (chapter: Chapter): string | null => {
  const { file, label, number } = chapter
  const called = calledNumber(chapter)
  // Every volume of a light novel begins with "Chapter 1": which one is said where the count has begun again.
  const volume = called !== null && called !== number && isOfBook(chapter) ? volumeOfBook(splitNovelFile(file)?.name ?? '') : null
  if (volume) return `volume ${volume}, chapter ${called}`
  if (label.length <= LONG_NAME) return apart(inSentence(label))
  if (called !== null) return `chapter ${called}`
  // "Prologue: The Night the Sea Went Quiet"
  const head = isOfBook(chapter) ? /^\S[^:–—]{1,22}\S(?=\s*[:–—])/.exec(label)?.[0] : undefined
  return head ? apart(inSentence(head)) : null
}
/** The same in a sentence, where a name without a number is said in full. */
export const calledInSentence = (chapter: Chapter): string => inShort(chapter) ?? apart(chapter.label)

/** The place in a line of a list: "Chapter 3 · Page 12", "Chapter 4 is next". */
export function placeWords(next: NextUp): string {
  const { chapter, page, step } = next
  const name = apart(chapter.label)
  if (step === 'resume') return `${name} · ${countsPages(next) ? `Page ${page}` : pageWords(next)}`
  return step === 'done' ? `${name} · finished` : `${name} is next`
}

/** The words of the button that goes there. */
export function nextUpWords({ step, chapter }: NextUp): string {
  const name = inShort(chapter)
  switch (step) {
    case 'resume': return `Resume ${name ?? 'reading'}`
    case 'done': return `Read ${name ?? 'the last chapter'} again`
    default: return `Read ${name ?? (step === 'next' ? 'the next chapter' : 'the first chapter')}`
  }
}

type Place = Pick<NextUp, 'chapter' | 'page' | 'share' | 'variant'>

/** So few pictures, read downwards, are long pieces of a strip and no pages to a person. */
const FEW = 5

/** Does a page number say where one is? Not in a novel, whose place is a paragraph, nor in a strip of a few long pictures. */
export const countsPages = ({ chapter, share, variant }: Place, total = chapterPageCount(chapter, variant)): boolean =>
  chapter.kind !== 'text' && (share === undefined || total === undefined || total >= FEW)

/** Where in the chapter: "Page 12 of 20", or "45% read" where pages are not counted. */
export function pageWords(place: Place, total = chapterPageCount(place.chapter, place.variant)): string {
  if (countsPages(place, total)) return total ? `Page ${place.page} of ${total}` : `Page ${place.page}`
  return total ? `${Math.round(partRead(place, total) * 100)}% read` : 'Started'
}

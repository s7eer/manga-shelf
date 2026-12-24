import { apart } from './apart'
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

type Work = Pick<Series, 'chapters'>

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
  return pages === undefined || (place.page >= pages - NEARLY && (place.share === undefined || partRead(place, pages) >= MOST))
}

/** `place` is where reading stopped, when it ever began. */
export function nextUp({ chapters }: Work, place: Progress | undefined, read: ReadonlySet<string>): NextUp | null {
  if (!chapters.length) return null
  const open = (chapter: Chapter, step: NextUp['step']): NextUp => ({ chapter, page: 1, variant: null, step })
  let at = place ? chapters.findIndex((chapter) => chapter.key === place.chapterKey) : -1
  if (place && at >= 0 && !leftAtTheEnd(chapters[at], place, read)) {
    return { chapter: chapters[at], page: place.page, ...(place.share === undefined ? {} : { share: place.share }), variant: place.variant, step: 'resume' }
  }
  // Marked as read by hand, never opened here: go on after the furthest of them.
  if (at < 0) at = chapters.findLastIndex((chapter) => read.has(chapter.key))
  if (at < 0) return open(chapters[0], 'start')
  return at < chapters.length - 1 ? open(chapters[at + 1], 'next') : open(chapters[at], 'done')
}

/** "chapter 12", "chapters 1–10" and "volume 3" inside a sentence; a name of its own ("Extra: Rain") stays as it is. */
export const inSentence = (label: string): string => label.replace(/^(Chapters?|Volume)(?= \d)/, (word) => word.toLowerCase())

/** What fits on a button. The full name of a long one belongs in the list of chapters. */
const LONG_NAME = 24
const inShort = ({ number, label }: Chapter): string | null =>
  label.length <= LONG_NAME ? apart(inSentence(label)) : Number.isFinite(number) ? `chapter ${number}` : null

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

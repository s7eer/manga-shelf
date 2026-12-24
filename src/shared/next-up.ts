import type { Chapter, Progress, Series } from './types'

/**
 * What comes next in a work: the page reading stopped at, or the next chapter
 * once that one is finished. Every "Resume" in the app asks here.
 */
export interface NextUp {
  chapter: Chapter
  page: number
  variant: string | null
  /** start = nothing read yet; resume = in the middle of a chapter; next = the one after it; done = nothing is left. */
  step: 'start' | 'resume' | 'next' | 'done'
}

type Work = Pick<Series, 'chapters'>

/** Two pages lie open at a time, and a scrolled chapter ends with its last page half in view. */
const NEARLY = 1

/** Was this chapter left at its end? A chapter that is being read again was not. */
function leftAtTheEnd(chapter: Chapter, place: Progress, read: ReadonlySet<string>): boolean {
  if (!read.has(chapter.key)) return false
  const pages = place.variant ? chapter.variants.find((variant) => variant.name === place.variant)?.pageCount : chapter.pageCount
  return pages === undefined || place.page >= pages - NEARLY
}

/** `place` is where reading stopped, when it ever began. */
export function nextUp({ chapters }: Work, place: Progress | undefined, read: ReadonlySet<string>): NextUp | null {
  if (!chapters.length) return null
  const first = (chapter: Chapter, step: NextUp['step']): NextUp => ({ chapter, page: 1, variant: null, step })
  let at = place ? chapters.findIndex((chapter) => chapter.key === place.chapterKey) : -1
  if (place && at >= 0 && !leftAtTheEnd(chapters[at], place, read)) {
    return { chapter: chapters[at], page: place.page, variant: place.variant, step: 'resume' }
  }
  // Marked as read by hand, never opened here: go on after the furthest of them.
  if (at < 0) at = chapters.findLastIndex((chapter) => read.has(chapter.key))
  if (at < 0) return first(chapters[0], 'start')
  if (at < chapters.length - 1) return first(chapters[at + 1], 'next')
  return { chapter: chapters[at], page: place?.chapterKey === chapters[at].key ? place.page : 1, variant: place?.variant ?? null, step: 'done' }
}

/** "chapter 12" inside a sentence; a name of its own ("Extra: Rain") stays as it is. */
export const inSentence = (label: string): string => label.replace(/^Chapter(?= \d)/, 'chapter')

/** The place in a line of a list: "Chapter 3 · Page 12", "Chapter 4 is next". */
export const placeWords = ({ chapter, page, step }: NextUp): string =>
  step === 'resume' ? `${chapter.label} · ${chapter.kind === 'text' ? pageWords({ chapter, page }) : `Page ${page}`}`
    : step === 'done' ? `${chapter.label} · finished` : `${chapter.label} is next`

/** The words of the button that goes there. */
export const nextUpWords = ({ step, chapter }: NextUp): string =>
  step === 'resume' ? `Resume ${inSentence(chapter.label)}` : step === 'done' ? `Read ${inSentence(chapter.label)} again` : `Read ${inSentence(chapter.label)}`

/** Where in the chapter: "Page 12 of 20", or the share of a novel's chapter, whose place is a paragraph nobody counts. */
export function pageWords({ chapter, page }: Pick<NextUp, 'chapter' | 'page'>, total = chapter.pageCount): string {
  if (chapter.kind === 'text') return total ? `${Math.min(100, Math.round((page / total) * 100))} % read` : 'Started'
  return total ? `Page ${page} of ${total}` : `Page ${page}`
}

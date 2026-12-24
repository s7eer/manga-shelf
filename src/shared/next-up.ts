import type { Chapter, Progress, Series } from './types'

/**
 * What comes next in a work: the page reading stopped at, or the next chapter
 * once that one is finished. Every "Resume" in the app asks here.
 */
export interface NextUp {
  chapter: Chapter
  page: number
  variant: string | null
  /** start = nothing read yet; resume = in the middle of a chapter; next = the one after it; done = nothing is left but the last one again. */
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
  const open = (chapter: Chapter, step: NextUp['step']): NextUp => ({ chapter, page: 1, variant: null, step })
  let at = place ? chapters.findIndex((chapter) => chapter.key === place.chapterKey) : -1
  if (place && at >= 0 && !leftAtTheEnd(chapters[at], place, read)) {
    return { chapter: chapters[at], page: place.page, variant: place.variant, step: 'resume' }
  }
  // Marked as read by hand, never opened here: go on after the furthest of them.
  if (at < 0) at = chapters.findLastIndex((chapter) => read.has(chapter.key))
  if (at < 0) return open(chapters[0], 'start')
  return at < chapters.length - 1 ? open(chapters[at + 1], 'next') : open(chapters[at], 'done')
}

/** "chapter 12" and "volume 3" inside a sentence; a name of its own ("Extra: Rain") stays as it is. */
export const inSentence = (label: string): string => label.replace(/^(Chapter|Volume)(?= \d)/, (word) => word.toLowerCase())

/** What fits on a button. The full name of a long one belongs in the list of chapters. */
const LONG_NAME = 24
const inShort = ({ number, label }: Chapter): string | null =>
  label.length <= LONG_NAME ? inSentence(label) : Number.isFinite(number) ? `chapter ${number}` : null

/** The place in a line of a list: "Chapter 3 · Page 12", "Chapter 4 is next". */
export const placeWords = ({ chapter, page, step }: NextUp): string =>
  step === 'resume' ? `${chapter.label} · ${chapter.kind === 'text' ? pageWords({ chapter, page }) : `Page ${page}`}`
    : step === 'done' ? `${chapter.label} · finished` : `${chapter.label} is next`

/** The words of the button that goes there. */
export function nextUpWords({ step, chapter }: NextUp): string {
  const name = inShort(chapter)
  switch (step) {
    case 'resume': return `Resume ${name ?? 'reading'}`
    case 'done': return `Read ${name ?? 'the last chapter'} again`
    default: return `Read ${name ?? (step === 'next' ? 'the next chapter' : 'the first chapter')}`
  }
}

/** Where in the chapter: "Page 12 of 20", or the share of a novel's chapter, whose place is a paragraph nobody counts. */
export function pageWords({ chapter, page }: Pick<NextUp, 'chapter' | 'page'>, total = chapter.pageCount): string {
  if (chapter.kind === 'text') return total ? `${Math.min(100, Math.round((page / total) * 100))} % read` : 'Started'
  return total ? `Page ${page} of ${total}` : `Page ${page}`
}

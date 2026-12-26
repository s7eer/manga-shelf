import { countsPages, inShort, nextUp, partRead, type Work } from './next-up'
import type { Spot } from './types'
import { chapterPageCount } from './variants'
import type { Manner } from './whereabouts'

/** Somewhere to go back to, and the words of the button that leads there. */
export interface WayBack extends Spot {
  /** "Back to chapter 818, page 4" */
  words: string
  /** "page 4" or "35%"; '' at the beginning of a chapter. */
  inside: string
}

/** What the reader shows now, and how much of its chapter lay behind the other place when that was on the screen. */
export interface OnScreen {
  chapterKey: string
  manner: Manner
  percent?: number
}

/** Where in its chapter, as the reader itself counts there; '' at its beginning, and when nobody knows. */
function inside(work: Work, spot: Spot, here: OnScreen | undefined): string {
  const chapter = work.chapters.find(({ key }) => key === spot.chapterKey)
  if (!chapter) return ''
  const manner = here?.manner
  const total = chapterPageCount(chapter, spot.variant)
  const { share, ...rest } = spot
  const strip = manner === 'strip' || share !== undefined
  if (manner ? manner === 'turned' || manner === 'scrolled' : countsPages({ chapter, ...rest, ...(share === undefined ? {} : { share }) }, total)) return `page ${spot.page}`
  const percent = here?.percent ?? Math.round(partRead(strip ? { page: spot.page, share: share ?? 0 } : rest, total) * 100)
  return percent ? `${percent}%` : ''
}

/**
 * "Back to chapter 818, page 4"; after a jump inside the chapter only "Back to page 4". A chapter that was finished
 * leads to the one after it. Null when nothing leads back. `here` is what the reader shows.
 */
export function wayBack(work: Work, to: Spot, read: ReadonlySet<string>, here?: OnScreen): WayBack | null {
  if (here?.chapterKey === to.chapterKey) {
    const where = inside(work, to, here)
    return { ...to, inside: where, words: `Back to ${where || 'where you were'}` }
  }
  // A chapter the work does not have any more, not even as one whose file is gone, leads nowhere.
  if (![...work.chapters, ...(work.away ?? [])].some(({ key }) => key === to.chapterKey)) return null
  const next = nextUp(work, { ...to, updatedAt: 0 }, read)
  // Nothing is left to read, or what comes next is the chapter that is open.
  if (!next || next.step === 'done' || next.step === 'start' || next.chapter.key === here?.chapterKey) return null
  const { chapter, page, share, variant, step } = next
  const spot: Spot = { chapterKey: chapter.key, page, ...(share === undefined ? {} : { share }), variant }
  const name = inShort(chapter)
  const where = step === 'resume' ? inside(work, spot, here) : ''
  return { ...spot, inside: where, words: name ? `Back to ${name}${where && `, ${where}`}` : 'Back to where you were' }
}

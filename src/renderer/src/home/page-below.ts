/** Which page lies under the one that lifts in the book on Home. Pure, no React and no pictures. */
import type { Box } from '../../../shared/translate'
import { TALL } from '../translate/pages'

export interface Shape { width: number; height: number }
/** A part of a page: half of a double page, or a stretch of a scroll comic's strip as high as a book page. */
export type Part = 'whole' | 'left' | 'right' | 'first' | 'second' | 'third'
export interface Place { page: number; part: Part }

/** Height of a book page next to its width. */
export const PAGE_SHAPE = 1.5

export const isStrip = ({ width, height }: Shape): boolean => height > width * TALL
export const isDouble = ({ width, height }: Shape): boolean => width > height
/** The half of a double page that is read last: the left one in a book read from right to left. */
export const lastHalf = (rtl: boolean): Part => (rtl ? 'left' : 'right')
/** What shows of a page that has just come up, on the side of the book that is read last. */
export const opening = (shape: Shape, rtl: boolean): Part => (isStrip(shape) ? 'first' : isDouble(shape) ? lastHalf(rtl) : 'whole')

/** Parts of a strip, counted from its top. */
const STRETCH: Partial<Record<Part, number>> = { first: 0, second: 1, third: 2 }

/** Where a part lies on its page: left, top, right and bottom, each as a share of the page. */
export function placeOf(part: Part, { width, height }: Shape): Box {
  const stretch = STRETCH[part]
  if (stretch === undefined) return [part === 'right' ? 0.5 : 0, 0, part === 'left' ? 0.5 : 1, 1]
  const high = Math.min(1, (width * PAGE_SHAPE) / height), top = Math.min(high * stretch, 1 - high)
  return [0, top, 1, top + high]
}

export interface OpenAt {
  /** The page read last: the one that lifts. */
  page: number
  count: number
  rtl: boolean
  /** Two pages are read at a time. */
  facing: boolean
}

/**
 * What would lie there in a printed book. With two pages at a time the very next page is on the back of the
 * leaf that lifts, and the one after it lies below: the same page a turn in the reader uncovers. Null at the
 * end of the chapter.
 */
export async function pageBelow({ page, count, rtl, facing }: OpenAt, shapeOf: (page: number) => Promise<Shape>): Promise<Place | null> {
  const here = await shapeOf(page)
  if (isStrip(here) && here.height > here.width * PAGE_SHAPE * 2.5) return { page, part: 'third' }
  if (page >= count) return null
  const next = await shapeOf(page + 1)
  const plain = (shape: Shape): boolean => !isStrip(shape) && !isDouble(shape)
  if (facing && plain(next) && page + 2 <= count && plain(await shapeOf(page + 2))) return { page: page + 2, part: 'whole' }
  return { page: page + 1, part: opening(next, rtl) }
}

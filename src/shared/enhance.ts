import type { Step } from './spreads'

/**
 * "Enhance while reading": pure planning shared by the reader and its tests.
 * The reader enhances the pages on screen first, then looks a little ahead in
 * reading order, and only when a page is shown larger than its own pixels.
 */

export const ENHANCE_MODEL = 'realesr-animevideov3' as const
export const ENHANCE_SCALE = 2 as const
/** Most pages one request may name (what is on screen plus the look-ahead). */
export const ENHANCE_MAX_PAGES = 8
/** Pages looked ahead in single-page and vertical mode. */
export const ENHANCE_LOOKAHEAD_PAGES = 3
/** Shown at least this much larger than native before the upscaler is worth running. */
export const ENHANCE_MIN_GAIN = 1.05

/** An enhanced page is a JPEG, which cannot be taller than this. */
const TALLEST_JPEG = 65_000
/** Pixels of the largest page worth enhancing: more than a double page has. Its copy has four times as many. */
const MOST_PIXELS = 12_000_000

/** Can this page be enhanced at all? A long piece of a strip cannot: twice its size is no picture any more. */
export const canEnhance = ({ width, height }: { width: number; height: number }): boolean =>
  height * ENHANCE_SCALE <= TALLEST_JPEG && width * height <= MOST_PIXELS

export interface EnhancePlan {
  /** Pages on screen, in reading order. */
  visible: number[]
  /** Pages to prepare next, in reading order. */
  ahead: number[]
}

/** True when a page drawn `displayPixelWidth` device pixels wide is larger than its native width. */
export function needsEnhance(nativeWidth: number, displayPixelWidth: number, minGain = ENHANCE_MIN_GAIN): boolean {
  if (!Number.isFinite(nativeWidth) || !Number.isFinite(displayPixelWidth) || nativeWidth <= 0 || displayPixelWidth <= 0) return false
  return displayPixelWidth > nativeWidth * minGain
}

/**
 * Pages to enhance for a paged reader (spread or single page): the step on
 * screen, then the next spread (spread mode, two pages; a lone wide page pulls in
 * one more step) or the next three pages (single page).
 */
export function planPaged(steps: Step[], stepIndex: number, mode: 'spread' | 'single', lookahead = ENHANCE_LOOKAHEAD_PAGES): EnhancePlan {
  const current = steps[stepIndex]
  const visible = current ? [...current.pages] : []
  const wanted = mode === 'spread' ? 2 : lookahead
  const ahead: number[] = []
  for (let index = stepIndex + 1; index < steps.length && ahead.length < wanted; index++) {
    for (const page of steps[index].pages) if (!visible.includes(page) && !ahead.includes(page)) ahead.push(page)
  }
  return { visible, ahead }
}

/** Vertical scroll: the page at the reading line and the one below it are on screen, then the next pages. */
export function planVertical(currentPage: number, pageCount: number, lookahead = ENHANCE_LOOKAHEAD_PAGES): EnhancePlan {
  if (pageCount <= 0 || currentPage > pageCount) return { visible: [], ahead: [] }
  const first = Math.max(1, currentPage)
  const visible = [first, first + 1].filter((page) => page <= pageCount)
  const ahead: number[] = []
  for (let page = first + 2; page <= pageCount && ahead.length < lookahead; page++) ahead.push(page)
  return { visible, ahead }
}

/**
 * Turn a plan into one request: visible pages first, at most ENHANCE_MAX_PAGES,
 * without pages that do not need (or already have) an enhanced copy.
 */
export function requestPages(plan: EnhancePlan, keep: (page: number) => boolean): { pages: number[]; visibleCount: number } {
  const visible = plan.visible.filter(keep)
  const ahead = plan.ahead.filter((page) => keep(page) && !visible.includes(page))
  const pages = [...visible, ...ahead].slice(0, ENHANCE_MAX_PAGES)
  return { pages, visibleCount: Math.min(visible.length, pages.length) }
}

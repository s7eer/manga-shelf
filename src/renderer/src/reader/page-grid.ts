/** Numbers for the slider and for the view of all pages. Pure, no page and no React. */
import { READING_LINE, throughChapter, topThrough, type StripChapter, type StripPage } from './strip-math'

/* ---------- the slider ---------- */

export interface Track {
  min: number
  max: number
  step?: number
  /** Its width on the screen. */
  width: number
  rtl: boolean
}

/** Half of its round handle: the first value is that far from the edge (page-slider.css). */
const EDGE = 6

/** The value under a point, counted from the left edge: the one the slider goes to when it is pressed there. */
export function valueOnTrack(x: number, { min, max, step = 1, width, rtl }: Track): number {
  const length = width - 2 * EDGE
  if (length <= 0 || max <= min) return min
  const part = Math.min(1, Math.max(0, (x - EDGE) / length))
  return min + Math.round((rtl ? 1 - part : part) * (max - min) / step) * step
}

/** How far from the left edge a value is. */
export function placeOnTrack(value: number, { min, max, width, rtl }: Track): number {
  const part = max > min ? (value - min) / (max - min) : 0
  return EDGE + (rtl ? 1 - part : part) * Math.max(0, width - 2 * EDGE)
}

/* ---------- a strip in parts ---------- */

export interface Stretch {
  top: number
  bottom: number
}

/** Height for width of a part: about that of a page. */
export const PART_SHAPE = 1.5
/** More than this nobody looks through; the parts become longer then. */
const MOST = 240
/** A rest smaller than this share of a part goes with the last one. */
const REST = 0.3

/**
 * A strip has no pages, for its pictures are cut anywhere: it is shown in parts of one size, and the last one has the
 * rest. They are counted from the beginning, so what is there stays where it is while pictures further down arrive.
 */
export function partsOf({ pages, bottom }: StripChapter): Stretch[] {
  if (!pages.length) return []
  const [{ top }] = pages
  const height = Math.max(Math.max(...pages.map((page) => page.width)) * PART_SHAPE, (bottom - top) / MOST)
  const count = Math.max(1, Math.ceil((bottom - top) / height - REST))
  return Array.from({ length: count }, (_, index) => ({ top: top + index * height, bottom: index + 1 < count ? top + (index + 1) * height : bottom }))
}

/** A picture in a part of the strip, in shares of that part. Only its own part of it is seen. */
export interface Piece {
  page: number
  top: number
  height: number
  width: number
}

export function piecesIn(pages: readonly StripPage[], top: number, bottom: number): Piece[] {
  const room = bottom - top
  const width = Math.max(...pages.map((page) => page.width))
  return pages.flatMap((at, index) => {
    // A picture that waits with its height hangs on the foot of its box or on its head.
    const height = at.own ?? at.height
    const from = at.own && at.hangs === 'foot' ? at.top + at.height - height : at.top
    return from < bottom && from + height > top ? [{ page: index + 1, top: (from - top) / room, height: height / room, width: at.width / width }] : []
  })
}

/** How much of the chapter has gone by with this at the top of a window so high. */
export const throughOf = (chapter: StripChapter, top: number, window: number): number =>
  chapter.bottom - chapter.pages[0].top > window ? throughChapter(chapter, top, window) : 0

/** The part that is being read, when so much of the chapter has gone by. */
export function partAt(chapter: StripChapter, parts: readonly Stretch[], through: number, window: number): number {
  if (through >= 1) return parts.length - 1
  const line = topThrough(chapter, through, window) + (through > 0 ? window * READING_LINE : 0)
  return Math.max(0, parts.findLastIndex(({ top }) => top <= line))
}

/* ---------- moving through a grid ---------- */

/** Width for height of a page nobody has seen yet. */
export const USUAL_SHAPE = 0.7

interface Box {
  left: number
  top: number
  width: number
  height: number
}

const middle = ({ left, width }: Box): number => left + width / 2

/** The cell a key leads to; null for a key that leads nowhere here. */
export function nextCell(cells: readonly Box[], from: number, key: string, rtl: boolean): number | null {
  const last = cells.length - 1
  if (key === 'Home') return 0
  if (key === 'End') return last
  if (key === 'ArrowLeft' || key === 'ArrowRight') return Math.min(last, Math.max(0, from + ((key === 'ArrowLeft') === rtl ? 1 : -1)))
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null
  const here = cells[from]
  const beyond = cells.filter(({ top }) => (key === 'ArrowDown' ? top > here.top + here.height / 2 : top < here.top - here.height / 2))
  if (!beyond.length) return from
  const row = key === 'ArrowDown' ? Math.min(...beyond.map(({ top }) => top)) : Math.max(...beyond.map(({ top }) => top))
  const [nearest] = beyond.filter(({ top }) => Math.abs(top - row) < here.height / 2).sort((a, b) => Math.abs(middle(a) - middle(here)) - Math.abs(middle(b) - middle(here)))
  return cells.indexOf(nearest)
}

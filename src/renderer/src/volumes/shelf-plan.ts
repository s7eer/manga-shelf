/** Where everything on the shelf of a work stands. All of it is worked out, so nothing has to be measured. Pure, no React. In px. */
import { clamp } from '../home/day-page'
import { LEAN } from '../home/framing'

/** Between two books, and the width of the red line: as in RedLine.tsx and lean-strip.css. */
export const GAP = 12
const LINE = 12
/** The others next to the one that is chosen. */
const SMALLER = 0.78

/** How high the chosen book stands in a window of this size. */
export const shelfHeight = (window: { wide: number; high: number }): number =>
  Math.round(clamp(220, window.high * 0.35, Math.max(372, window.wide * 0.19)))

/** The width of a printed volume next to its height. */
export const BOOK = 0.7
/** Slimmer than this is the first piece of a strip, and wider is a double page: both stand like a book, and a part of them is seen. */
const SLIMMEST = 0.56, WIDEST = 0.86
export const shapeOf = (width: number, height: number): number => {
  const shape = width / height
  return shape < SLIMMEST || !Number.isFinite(shape) ? BOOK : Number(Math.min(shape, WIDEST).toFixed(3))
}
/** What the covers of one work look like as a rule: a volume whose cover was never seen gets a place like the others. */
export function usualShape(shapes: readonly (number | null)[]): number {
  const seen = shapes.filter((shape): shape is number => shape !== null).sort((a, b) => a - b)
  return seen.length ? seen[seen.length >> 1] : BOOK
}

export interface PlannedBook { left: number; wide: number; high: number }
export interface ShelfPlan {
  books: PlannedBook[]
  /** The foot of the red line; null = the reader is in none of them. */
  line: number | null
  wide: number
}

/**
 * `shapes`: the width of each book next to its height. `here`: the red line stands before this one; the number of books = behind all of
 * them. The line leans, so at its head it keeps away from the book behind it.
 */
export function shelfPlan(shapes: readonly number[], chosen: number, here: number | null, high: number): ShelfPlan {
  const low = Math.round(high * SMALLER), books: PlannedBook[] = []
  let at = 0, line: number | null = null
  const drawLine = (): void => { line = at + (at ? GAP : 0); at = line + LINE + Math.round(high * LEAN) + 2 }
  shapes.forEach((shape, i) => {
    if (i === here) drawLine()
    const tall = i === chosen ? high : low, wide = Math.round(shape * tall)
    books.push({ left: at, wide, high: tall })
    at += wide + GAP
  })
  if (here !== null && here >= shapes.length) { drawLine(); at += GAP }
  return { books, line, wide: Math.max(0, at - GAP) }
}

/** How far the shelf can be moved: until its last book is in sight, with a whole book at the left edge there, too. */
const furthest = ({ books, line, wide }: ShelfPlan, view: number): number => {
  if (wide <= view) return 0
  const last = books.findIndex(({ left }) => left >= wide - view)
  // The red line is not cut off from the book behind it.
  return last < 0 ? wide - view : line !== null && last > 0 && line > books[last - 1].left && line < books[last].left && line >= wide - view ? line : books[last].left
}
/** So wide has to be what is moved. */
export const shelfWidth = (plan: ShelfPlan, view: number): number => Math.max(plan.wide, furthest(plan, view) + view)

/** How far the shelf is moved so that the chosen book stands a good third of the way in. */
export function shelfStart(plan: ShelfPlan, chosen: number, view: number): number {
  const { books, line } = plan, book = books[chosen]
  if (!book) return 0
  const wish = book.left - view * 0.37, at = books.findIndex(({ left }) => left >= wish), first = at > 0 ? books[at].left : 0
  // A red line right before that book stands there with it.
  const start = line !== null && at > 0 && line > books[at - 1].left && line < first ? line : first
  return clamp(0, start, furthest(plan, view))
}

/** A page of the shelf further on or back: the first book that is not wholly in sight comes to stand at the edge. */
export function shelfPage(plan: ShelfPlan, from: number, view: number, direction: 1 | -1): number {
  const { books } = plan, most = furthest(plan, view)
  const next = direction > 0
    ? books.find((book) => book.left + book.wide > from + view + 1 && book.left > from + 1)?.left ?? most
    : books.find((book) => book.left >= from - view)?.left ?? 0
  return clamp(0, next, most)
}

/**
 * On which side of the open book a page lay. Its margins tell: towards the fold the paper stays plain, and drawings run off
 * the outer edge. So a page that is plain along its left edge alone lay on the right. Pages with a frame all around, and
 * those that are full to all edges, say nothing.
 *
 * What was seen is kept with the chapter, one letter for each page.
 */

/** The left or the right page of two. */
export type PageSide = 'L' | 'R'
/** What the margins of a page say; "-" is nothing. */
export type PageSays = PageSide | '-'
/** Nobody has looked at this page. */
const UNSEEN = '?'

/** So much of an edge is looked at, in shares of the page: a line beside the edge, where scans often have a shadow, and the ends of the edge stay out. */
export const EDGE = { from: 1 / 300, to: 5 / 300, ends: 8 / 430 } as const
/** An edge is seen as so many rows. */
const ROWS = 414
/** The rows of a plain edge differ by no more than this, from 0 to 255. Its paper can be white, grey or black. */
const UNEVEN = 14
/** Nor is a shadow print: it has no step from one row to the next that is higher than this. */
const STEP = 12

/** The rows of a strip along an edge, from the top to the foot: how light each of them is. `pixels` are red, green, blue and alpha. */
export function rowsOfEdge(pixels: ArrayLike<number>, width: number, height: number): number[] {
  const count = Math.min(ROWS, height)
  const sums = new Array<number>(count).fill(0)
  const dots = new Array<number>(count).fill(0)
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y * count / height)
    for (let at = y * width * 4, end = at + width * 4; at < end; at += 4) sums[row] += pixels[at] * 0.299 + pixels[at + 1] * 0.587 + pixels[at + 2] * 0.114
    dots[row] += width
  }
  return sums.map((sum, row) => sum / dots[row])
}

/** Nothing is printed along this edge. */
export function isPlain(rows: readonly number[]): boolean {
  if (!rows.length) return false
  const mean = rows.reduce((sum, value) => sum + value, 0) / rows.length
  const uneven = Math.sqrt(rows.reduce((sum, value) => sum + (value - mean) ** 2, 0) / rows.length)
  return uneven < UNEVEN || rows.every((value, row) => !row || Math.abs(value - rows[row - 1]) <= STEP)
}

export const sideOf = (leftIsPlain: boolean, rightIsPlain: boolean): PageSays => (leftIsPlain === rightIsPlain ? '-' : leftIsPlain ? 'R' : 'L')

/* ---------- kept with a chapter ---------- */

/** Which side this page says it lay on; null when that is not known. */
export function sideAt(sides: string | undefined, page: number): PageSide | null {
  const says = sides?.[page - 1]
  return says === 'L' || says === 'R' ? says : null
}

/** Somebody has looked at this page. */
export const wasSeen = (sides: string | undefined, page: number): boolean => /^[LR-]$/.test(sides?.[page - 1] ?? '')

/** The same with what was seen since. Letters for another number of pages are about another file. */
export function withSides(sides: string | undefined, pageCount: number, seen: ReadonlyMap<number, PageSays>): string {
  const old = sides?.length === pageCount ? sides : ''
  return Array.from({ length: pageCount }, (_, index) => seen.get(index + 1) ?? (wasSeen(old, index + 1) ? old[index] : UNSEEN)).join('')
}

/** Read from a saved library: anything else than these letters is nothing. */
export const readSides = (raw: unknown): string | undefined => (typeof raw === 'string' && /^[LR?-]{1,20000}$/.test(raw) ? raw : undefined)

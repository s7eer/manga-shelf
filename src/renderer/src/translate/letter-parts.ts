import type { Part, Parts, Rect } from './cutout'

/** Measures of the parts of a cutout: what makes a letter, a dot or a line. */

/** Fewer letters than this are a cry. */
export const CRY = 8

export const wide = (part: Pick<Part, 'left' | 'right'>): number => part.right - part.left
export const high = (part: Pick<Part, 'top' | 'bottom'>): number => part.bottom - part.top
export const touches = (part: Part, [l, t, r, b]: Rect): boolean => part.left < r && part.right > l && part.top < b && part.bottom > t

/** How far two parts are from each other, along the page or down it. */
export const apart = (a: Part, b: Part): number => Math.max(0, a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom)
/** How much of their height two parts share, as if they stood in one row; less than 0 when they do not. */
export const sharedRow = (a: Part, b: Part): number => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)

/** The rectangle these parts fill, or `none` when there are none. */
export const blockOf = (parts: Part[], none: Rect): Rect => (!parts.length ? none :
  parts.reduce<Rect>(([l, t, r, b], one) => [Math.min(l, one.left), Math.min(t, one.top), Math.max(r, one.right), Math.max(b, one.bottom)], [Infinity, Infinity, 0, 0]))

/** The usual height of these parts, where large ones count for more: a page has as many dots as letters. */
export function tallOf(parts: Part[]): number {
  const sorted = [...parts].sort((a, b) => high(a) - high(b)), half = sorted.reduce((sum, part) => sum + wide(part) * high(part), 0) / 2
  let sum = 0
  for (const part of sorted) { sum += wide(part) * high(part); if (sum >= half) return high(part) }
  return 0
}

export const middleOf = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0

/** The share of a part that lies in a rectangle. */
export function within({ rows }: Parts, part: Part, width: number, [l, t, r, b]: Rect): number {
  if (!touches(part, [l, t, r, b])) return 0
  if (part.left >= l && part.right <= r && part.top >= t && part.bottom <= b) return 1
  let count = 0
  for (let row = part.from; row < part.to; row += 2) {
    const y = (rows[row] / width) | 0, from = y * width
    if (y >= t && y < b) count += Math.max(0, Math.min(rows[row + 1], from + r) - Math.max(rows[row], from + l))
  }
  return count / part.size
}

/** How thick the strokes of a part are: 0 for a line of one or two pixels, and more the more of its pixels have others on every side. */
export function thickness({ of, rows }: Parts, part: Part, width: number): number {
  let inside = 0
  for (let row = part.from; row < part.to; row += 2) for (let at = rows[row] + 1; at < rows[row + 1] - 1; at++) if (of[at - width] === part.number && of[at + width] === part.number) inside++
  return inside / part.size
}

/** Three pixels away, all round. */
const ROUND = [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2], [3, 1], [3, -1], [-3, 1], [-3, -1], [1, 3], [-1, 3], [1, -3], [-1, -3]]

/** The share of paper in what stands right round a part. `kind` says what a pixel is: paper, something else, or nothing that counts. */
export function paperRound({ of, rows }: Parts, part: Part, width: number, height: number, kind: (at: number) => 'paper' | 'other' | null): number {
  let good = 0, all = 0
  for (let row = part.from; row < part.to; row += 2) {
    const y = (rows[row] / width) | 0
    for (let at = rows[row]; at < rows[row + 1]; at++) for (const [dx, dy] of ROUND) {
      const nx = at - y * width + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || of[ny * width + nx] === part.number) continue
      const what = kind(ny * width + nx)
      if (what) all++
      if (what === 'paper') good++
    }
  }
  return all ? good / all : 0
}

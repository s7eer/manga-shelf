import { mark, partsOf, type Part, type Rect } from './cutout'
import type { LetterFinder } from './letter-finder'
import { high, tallOf, wide, within } from './letter-parts'

/**
 * Large drawn letters of which only the outline is ink. They overlap, and mostly touch the bubble as well, so that all of it is one part. What tells them is
 * the paper: they go round small pieces of it, and their strokes have that or the paper of the bubble on both sides.
 */

/** The letters found otherwise fill less of the box than this, and the pieces of paper in the outlines more than that. */
const FEW = 0.15
const HOLLOW = 0.1
/** So much of the box is at least the paper round them. */
const AROUND = 0.15
/** Between the strokes of a hatching there are pieces of paper as well, but thinner than this, in pixels. */
const THIN = 1.5
/** Their strokes are no thicker than this share of the smaller side of the box: they can have a shadow. */
const THICK = 0.22

export interface Hollow { letters: Part[]; tall: number; paper: number }

/** Takes them off the ink, or gives null when there are none. `paper` is a pixel of the paper round them. */
export function hollowLetters({ box, cut: { width, height }, colour, parts, ink, mask, filled }: LetterFinder): Hollow | null {
  const [l, t, r, b] = box, area = (r - l) * (b - t)
  // On black the outline is the white rim of black letters.
  if (filled > FEW || colour[1] < 128) return null
  const seen = new Uint32Array(parts.list.length)
  for (let y = t; y < b; y++) for (let at = y * width + l, end = y * width + r; at < end; at++) seen[parts.of[at]]++
  let around = -1
  for (const part of parts.list) if (!part.ink && (around < 0 || seen[part.number] > seen[around])) around = part.number
  if (around < 0 || seen[around] < area * AROUND || within(parts, parts.list[around], width, box) > 0.9) return null
  const inside = parts.list.filter((part) => !part.ink && !part.open && part.number !== around && part.size > 3 && part.size > THIN * Math.max(wide(part), high(part)) && within(parts, part, width, box) > 0.6), larger = inside.filter((part) => part.size > area * 0.002)
  if (larger.length < 2 || inside.reduce((sum, part) => sum + part.size, 0) < area * HOLLOW) return null
  const light = new Uint8Array(ink.length), most = Math.ceil(Math.min(r - l, b - t) * THICK), strokes = new Uint8Array(ink.length)
  mark(parts, parts.list[around], light)
  for (const part of inside) mark(parts, part, light)
  /** Along a row or a column: ink with this paper at both ends. */
  const along = (first: number, step: number, count: number): void => {
    let last = -1
    for (let one = 0, at = first; one < count; one++, at += step) {
      if (light[at]) { if (last >= 0 && one - last <= most + 1) for (let on = last + 1; on < one; on++) strokes[first + on * step] = 1; last = one } else if (!ink[at]) last = -1
    }
  }
  const reach = Math.round(most / 2), [x0, y0, x1, y1]: Rect = [Math.max(0, l - reach), Math.max(0, t - reach), Math.min(width, r + reach), Math.min(height, b + reach)]
  for (let y = y0; y < y1; y++) along(y * width + x0, 1, x1 - x0)
  for (let x = x0; x < x1; x++) along(y0 * width + x, width, y1 - y0)
  const pieces = partsOf(strokes, width, height), hollow = new Uint8Array(ink.length)
  for (const part of inside) mark(parts, part, hollow)
  /** It goes round one of the small pieces of paper. */
  const isRound = (piece: Part): boolean => {
    for (let row = piece.from; row < piece.to; row += 2) for (let at = pieces.rows[row]; at < pieces.rows[row + 1]; at++) if (hollow[at - 1] || hollow[at + 1] || hollow[at - width] || hollow[at + width]) return true
    return false
  }
  const letters = pieces.list.filter((piece) => piece.ink && within(pieces, piece, width, box) > 0.5 && isRound(piece))
  if (!letters.length) return null
  for (const piece of letters) { mark(pieces, piece, ink, 0); mark(pieces, piece, mask) }
  for (const part of inside) mark(parts, part, mask)
  // What is so thick that it was no stroke lies between letters all the same, like the middle of a round one.
  const rest = partsOf(ink, width, height)
  for (const part of rest.list) if (part.ink && !part.open && part.size < area * 0.01 && within(rest, part, width, box) > 0.9) { mark(rest, part, ink, 0); mark(rest, part, mask) }
  const { rows, from } = { rows: parts.rows, from: parts.list[around].from }
  return { letters, tall: Math.max(tallOf(larger), Math.min(...letters.map((one) => Math.max(high(one), wide(one))))), paper: rows[from] }
}

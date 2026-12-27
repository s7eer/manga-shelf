import { partsOf, type Part, type Parts, type Rect } from './cutout'
import type { LetterFinder } from './letter-finder'
import { high, paperRound, sharedRow, wide, within } from './letter-parts'

/** Letters that touch the outline of their bubble. They are one part with it, and with the drawing behind it. */

/** Ink that touches the outline only with its soft edge comes free when more is asked of a pixel. */
const STRICTER = [100, 140, 180]

/** A bent thin line that goes round hardly anything is a piece of an outline with gaps in it. A hollow letter is as thin, but it goes round its own paper. */
export function isOutline({ list }: Parts, piece: Part, tall: number): boolean {
  const w = wide(piece), h = high(piece), all = w * h
  // The line round a small bubble fills more of its place, but it is far longer than a letter.
  return Math.min(w, h) > tall * 0.4 && piece.size < all * (Math.max(w, h) > tall * 1.5 ? 0.16 : 0.1) && list.reduce((sum, part) => sum + (!part.ink && part.around === piece.number ? part.size : 0), 0) < 0.1 * all
}

/** A part of a cutout around the box, by itself. */
function region({ box, cut: { width, height } }: LetterFinder, reach: number) {
  const l = Math.max(0, box[0] - reach), t = Math.max(0, box[1] - reach), w = Math.min(width, box[2] + reach) - l, h = Math.min(height, box[3] + reach) - t
  return {
    l, t, w, h, inner: [box[0] - l, box[1] - t, box[2] - l, box[3] - t] as Rect,
    /** Where a pixel of the region lies in the cutout. */
    at: (small: number): number => { const y = (small / w) | 0; return (y + t) * width + small - y * w + l },
    /** A part of the region as a part of the cutout, as far as its place goes. */
    placed: (part: Part): Part => ({ ...part, left: part.left + l, right: part.right + l, top: part.top + t, bottom: part.bottom + t })
  }
}

/** Letters that hang on the outline by a soft edge. They are taken off the ink. */
export function hangingLetters(finder: LetterFinder): Part[] {
  const { cut: { far }, ink, mask, tall, unit, letters } = finder, { w, h, inner, at, placed } = region(finder, Math.round(Math.max(4, tall || 16 * unit)))
  if (!anyInk(ink, w * h, at)) return []
  for (const level of STRICTER) {
    const strict = new Uint8Array(w * h)
    for (let one = 0; one < w * h; one++) { const there = at(one); if (ink[there] && far[there] > level) strict[one] = 1 }
    const pieces = partsOf(strict, w, h)
    const taken = pieces.list.filter((piece) => {
      if (!piece.ink || piece.open || piece.size < 8 * unit * unit || (tall && isOutline(pieces, piece, tall))) return false
      if (high(piece) < (tall ? tall * 0.5 : 6 * unit) || high(piece) > (tall ? tall * 1.7 : h) || wide(piece) > (tall || h) * 5) return false
      const share = within(pieces, piece, w, inner), here = placed(piece)
      // The box can end in the middle of it. Then it stands in a row with a letter that is known.
      const isNext = (): boolean => letters.some((other) => high(other) > tall * 0.6 && Math.max(other.left - here.right, here.left - other.right) < tall * 0.6 && sharedRow(other, here) > Math.min(high(other), high(here)) * 0.6)
      if (share < 0.6 && !(share > 0.15 && isNext())) return false
      return paperRound(pieces, piece, w, h, (one) => { const there = at(one); return mask[there] ? null : finder.isPaper(there) ? 'paper' : 'other' }) >= (share < 0.35 ? 0.7 : 0.6)
    })
    if (!taken.length) continue
    // The soft pixels between them and the outline go to whatever is nearer.
    const owner = new Int8Array(w * h), mine = new Set(taken.map(({ number }) => number))
    let edge: number[] = []
    for (let one = 0; one < w * h; one++) if (strict[one]) { owner[one] = mine.has(pieces.of[one]) ? 1 : 2; edge.push(one) }
    for (let step = 0; step < 4; step++) {
      const next: number[] = []
      for (const one of edge) {
        const y = (one / w) | 0, x = one - y * w
        for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const near = ny * w + nx
          if (!owner[near] && ink[at(near)]) { owner[near] = owner[one]; next.push(near) }
        }
      }
      edge = next
    }
    for (let one = 0; one < w * h; one++) if (owner[one] === 1) { ink[at(one)] = 0; mask[at(one)] = 1 }
    return taken.map(placed)
  }
  return []
}

/**
 * Letters that are one with the outline: ink in the box with the paper of the bubble above and below it, or on both sides, no further away than a
 * letter is tall, and as large as a letter. They are taken off the ink. `pixels`: gets each pixel that is.
 */
export function stuckLetters(finder: LetterFinder, size: number, pixels: number[]): Part[] {
  const { box, cut: { width, height }, parts, paper, ink, mask, letters, isPaper } = finder, tall = size || Math.min(box[3] - box[1], box[2] - box[0])
  const { l, t, w, h, inner, at, placed } = region(finder, Math.round(tall * 0.3) + 2)
  if (!anyInk(ink, w * h, at)) return []
  const longest = Math.ceil(tall * 1.3)
  /** Corners of the paper which a stroke parts from the rest: they lie in the box as well. Behind an outline there can be white, too, so they count for less. */
  const corners = new Set(parts.list.filter((part) => !part.ink && !part.open && !paper.has(part.number) && part.size > 0.04 * tall * tall && within(parts, part, width, box) > 0.7).map(({ number }) => number))
  const strokes = new Uint8Array(width * height)
  /** Along a row or a column: ink with paper at both ends, no further apart than a letter is tall. */
  const along = (first: number, step: number, count: number): void => {
    // The last paper, as long as only ink came after it.
    let paperAt = -1
    for (let one = 0, there = first; one < count; one++, there += step) {
      if (isPaper(there) || corners.has(parts.of[there])) {
        if (paperAt >= 0 && one - paperAt <= longest) for (let on = paperAt + 1; on < one; on++) strokes[first + on * step] = 1
        paperAt = one
      } else if (!ink[there]) paperAt = -1
    }
  }
  for (let x = l; x < l + w; x++) along(x, width, height)
  for (let y = t; y < t + h; y++) along(y * width, 1, width)
  const between = new Uint8Array(w * h)
  for (let one = 0; one < w * h; one++) between[one] = strokes[at(one)]
  const pieces = partsOf(between, w, h)
  /** A letter that is known already ends at this piece: it is the rest of it. */
  const isRest = (piece: Part): boolean => {
    for (let row = piece.from; row < piece.to; row += 2) for (let one = pieces.rows[row]; one < pieces.rows[row + 1]; one++) {
      const there = at(one)
      if (mask[there - 1] || mask[there + 1] || mask[there - width] || mask[there + width]) return true
    }
    return false
  }
  const round = (piece: Part, known: (there: number) => boolean): number => paperRound(pieces, piece, w, h, (one) => { const there = at(one); return between[one] || mask[there] ? null : known(there) ? 'paper' : 'other' })
  const taken = pieces.list.filter((piece) => {
    // What is left of a letter where it stands on a rule: low, and the letter goes on above it.
    if (piece.ink && !piece.open && high(piece) < tall * 0.3 && wide(piece) < tall * 1.3 && piece.size > 3 && isRest(piece) && round(piece, isPaper) >= 0.25 && within(pieces, piece, w, [inner[0], inner[1], inner[2], inner[3] + tall * 0.3]) > 0.7) return true
    // An outline goes on beyond the box; a letter ends there, and it is no thin line.
    if (!piece.ink || piece.open || high(piece) > tall * 1.7 || isOutline(pieces, piece, finder.tall || tall) || within(pieces, piece, w, inner) < 0.7) return false
    const here = placed(piece), isLetter = piece.size >= 0.08 * tall * tall && high(piece) >= tall * 0.5 && wide(piece) >= tall * (high(piece) > tall * 0.7 ? 0.12 : 0.25)
    if (!isLetter && !(piece.size > 6 && isRest(piece))) return false
    if (letters.length && !letters.some((other) => {
      const dx = Math.max(other.left - here.right, here.left - other.right), row = sharedRow(here, other)
      return (row > 0.3 * Math.min(high(here), high(other)) && dx < tall * 0.7) || (dx < -0.3 * Math.min(wide(here), wide(other)) && row > -tall * 0.5)
    })) return false
    const share = round(piece, isPaper)
    if (share >= 0.65 || !corners.size || share <= 0.3) return share >= 0.65
    const inAll = round(piece, (there) => isPaper(there) || corners.has(parts.of[there]))
    // A rule closes the hollow of a letter that stands on it.
    return inAll >= 0.65 && (isRest(piece) || (share > 0.45 && inAll >= 0.75))
  })
  for (const piece of taken) for (let row = piece.from; row < piece.to; row += 2) for (let one = pieces.rows[row]; one < pieces.rows[row + 1]; one++) { const there = at(one); ink[there] = 0; mask[there] = 1; pixels.push(there) }
  return taken.map(placed)
}

function anyInk(ink: Uint8Array, size: number, at: (small: number) => number): boolean {
  for (let one = 0; one < size; one++) if (ink[at(one)]) return true
  return false
}

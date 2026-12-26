import type { Lettering, LetteringFont, LetteringSize } from '../../../shared/translate-prefs'
import { TALL } from './pages'
import { leastIn, spotsIn, type Axis, type Room, type Spot } from './room'
import { Measured } from './rows'

export type { Room } from './room'

/** Choosing the size of the lettering, its line breaks and the place of every row. No drawing here, so tests can use it. */

export interface Face {
  family: string
  weight: number
  /** Size next to the others, so every font looks equally large. */
  scale: number
  /** Line height, as a share of the size. */
  line: number
}

export const FACES: Record<LetteringFont, Face> = {
  baloo: { family: 'Baloo Bhaijaan 2', weight: 600, scale: 1.08, line: 1.25 },
  readex: { family: 'Readex Pro', weight: 500, scale: 1, line: 1.32 },
  playpen: { family: 'Playpen Sans Arabic', weight: 500, scale: 0.98, line: 1.5 },
  vazirmatn: { family: 'Vazirmatn', weight: 500, scale: 1, line: 1.4 },
  plex: { family: 'IBM Plex Sans Arabic', weight: 500, scale: 1, line: 1.4 }
}

const SIZES: Record<LetteringSize, number> = { small: 0.88, medium: 1, large: 1.16 }
/** The usual lettering on a page 1600 pixels tall. */
const USUAL = 27
/** A capital is about this tall, as a share of the size of its font. */
const CAPITAL = 0.7

/** How large a page's own pixels are next to a page 1600 tall. Sites differ: the same page can be 1087 or 1600. */
export const pageUnit = (width: number, height: number): number => (height > width * TALL ? width / 900 : height / 1600)

/** Old letters up to `EVEN` times the usual size count as usual, from `LOUD` times on they are as large as they are. */
const EVEN = 1.1
const LOUD = 1.5

/**
 * The size a line is to have. Usually it is the same everywhere: old letters are measured in whole pixels, so those of one size seem to differ a
 * little. Where they were larger, `tall` pixels, the new ones are too, and where they were far smaller, somewhat smaller.
 */
export function sizeFor({ font, size }: Lettering, unit: number, tall = 0): number {
  const chosen = FACES[font].scale * SIZES[size], usual = USUAL * unit, old = tall / CAPITAL / usual
  const share = old > EVEN ? Math.min(old, 1 + (old - EVEN) * (LOUD - 1) / (LOUD - EVEN)) : old && old * 1.35 < 1 ? Math.max(old * 1.35, 0.72) : 1
  return chosen * usual * share
}

export const fontOf = (font: LetteringFont, size: number): string =>
  `${FACES[font].weight} ${size}px "${FACES[font].family}", "Readex Pro", "Segoe UI", sans-serif`

/** The letters of a font, in shares of their size. */
export interface Letters {
  width(words: string): number
  /** How far they reach above and below the middle of their row. */
  up: number
  down: number
  /** From one row to the next. */
  line: number
}

export interface Row {
  text: string
  /** The middle of the row, in pixels of the page. */
  x: number
  y: number
}

export interface Words {
  size: number
  rows: Row[]
  /** They stand inside their room. */
  fits: boolean
}

interface Try { size: number; rows: Row[]; cost: number }

/** The air words should have to both sides of their room, and above and below, as shares of their size. With less they look squeezed in, and it costs. */
const BESIDE = 0.5
const ABOVE = 0.3

/** A row where it stands: from where to where, half its width, and the room to both sides of the middle. */
interface Placed { from: number; to: number; half: number; left: number; right: number }

/** Rows that come near one side move away from it, as far as there is room on the other one: `aside`. What air they lack after that is a cost. */
function airOf(axis: Axis, size: number, height: number, rows: Placed[]): { aside: number; missing: number } {
  const left = Math.min(...rows.map((row) => row.left - row.half)), right = Math.min(...rows.map((row) => row.right - row.half)), wanted = BESIDE * size
  const aside = Math.sign(right - left) * Math.min(Math.abs(right - left) / 2, Math.max(0, wanted - Math.min(left, right)))
  /** The share that is missing above a row, or below it. */
  const without = ({ from, to, half }: Placed, isAbove: boolean): number => {
    for (let part = 4; part > 0; part--) {
      const more = Math.round(ABOVE * size * part / 4), t = Math.round(from) - (isAbove ? more : 0), b = Math.round(to) + (isAbove ? 0 : more)
      if (t >= 0 && b < height && leastIn(axis.left, t, b) >= half - aside && leastIn(axis.right, t, b) >= half + aside) return 1 - part / 4
    }
    return 1
  }
  const beside = Math.max(0, 1 - Math.min(left + aside, right - aside) / wanted), above = Math.max(without(rows[0], true), without(rows[rows.length - 1], false))
  return { aside, missing: 0.35 * beside ** 2 + 0.4 * above ** 2 }
}

/**
 * Sets the words into their room: around the middle of the old lettering, every row as wide as the room is there. Of all ways that fit, the one
 * that is large, evenly filled, away from the edges, shaped like the old lettering and near its place. `largest` is the size wanted, `smallest` the
 * one below which nobody can read it: then the words reach over the edge of the room. `keep` holds them to the size of the old lettering.
 */
export function setWords(text: string, room: Room, letters: Letters, { largest, smallest, keep }: { largest: number; smallest: number; keep?: boolean }): Words {
  const said = new Measured(text, letters.width), { height, block: [bl, bt, br, bb] } = room, count = said.words.length
  const shape = Math.max(0.5, Math.min(8, (br - bl) / (bb - bt))), old = Math.max(br - bl, bb - bt, 1) / 2

  /**
   * The best rows of one size at one place, or null when they do not fit. `loose`: they do not touch the edge, `wider`: the room is taken for so much
   * wider than it is.
   */
  const at = (size: number, { axis, y, away }: Spot, loose = true, wider = 1): Try | null => {
    const share = size / largest, beside = loose ? 1 + size * 0.09 : 1, above = loose ? size * 0.03 : 0
    const step = size * letters.line, up = size * letters.up, down = size * letters.down
    let best: Try | null = null, first = 0
    for (let lines = 1; lines <= count && (!first || lines <= first + 5); lines++) {
      const tall = (lines - 1) * step + up + down, start = y - tall / 2 + up
      if (wider === 1 && (start - up < 0 || tall > height)) break
      const rooms: number[] = [], lefts: number[] = [], rights: number[] = []
      for (let line = 0; line < lines; line++) {
        const from = Math.round(start + line * step - up - above), to = Math.round(start + line * step + down + above), isIn = from >= 0 && to < height
        lefts.push(isIn ? leastIn(axis.left, from, to) : 0)
        rights.push(isIn ? leastIn(axis.right, from, to) : 0)
        rooms.push(Math.max(2 * (Math.min(lefts[line], rights[line]) - beside), (br - bl) * (wider - 1)) * wider / size)
      }
      if (!said.fill(rooms, Infinity)) continue
      first ||= lines
      // The narrowest that still holds them in so many rows, which also evens them out.
      let narrow = said.longest, wide = Math.max(...rooms)
      for (let half = 0; half < 7; half++) { const middle = (narrow + wide) / 2; if (said.fill(rooms, middle)) wide = middle; else narrow = middle }
      const held = rooms.map((one) => Math.min(one, wide * 1.04)), cuts = said.breaks(held)
      if (!cuts) continue
      const lengths = held.map((_, line) => said.length(cuts[line], cuts[line + 1])), long = Math.max(...lengths), even = said.all / held.reduce((sum, one) => sum + one, 0)
      const ragged = Math.sqrt(lengths.reduce((sum, one, line) => sum + (one / held[line] - even) ** 2, 0) / lines)
      // A row that ends badly counts each time, rows that end well count once for all of them: otherwise there would be a row for every comma.
      const ends = cuts.slice(1, -1).reduce((sum, cut) => sum + (said.ends(cut - 1) > 0 ? 0.08 : said.ends(cut - 1) * 0.12 / (lines - 1)), 0)
      const over = Math.max(0, (long * size) / (br - bl) - 1.05) + Math.max(0, tall / (bb - bt) - 1.05)
      const air = keep || wider > 1 ? { aside: 0, missing: 0 } : airOf(axis, size, height, lengths.map((one, line) => ({ from: start + line * step - up, to: start + line * step + down, half: one * size / 2, left: lefts[line], right: rights[line] })))
      // A little smaller is not seen, much smaller is. The weights are those with which the rows come out as a letterer would set them.
      const cost = (share > 0.85 ? 4 * (1 - share) ** 2 : 0.09 + 1.6 * (0.85 - share)) + (count > 1 ? 0.12 * Math.abs(Math.log((long * size) / (lines * step) / shape)) : 0) +
        0.5 * ragged + ends + 0.12 * (away + Math.abs(air.aside) / old) + over * (keep ? 0.8 : 0.05) + air.missing
      if (!best || cost < best.cost) best = { size, cost, rows: held.map((_, line) => ({ text: said.text(cuts[line], cuts[line + 1]), x: room.x + axis.x + air.aside, y: room.y + start + line * step })) }
    }
    return best
  }

  const spots = spotsIn(room)
  let best: Try | null = null, enough = smallest
  for (let size = largest; size >= enough; size = size > smallest && size * 0.96 < smallest ? smallest : size * 0.96) {
    for (const spot of spots) {
      const found = at(size, spot)
      if (!found || (best && found.cost >= best.cost)) continue
      // A little smaller can look better, much smaller cannot.
      if (!best) enough = Math.max(smallest, size * 0.84)
      best = found
    }
    if (size === smallest) break
  }
  // Close to the edge is better than over it.
  for (const spot of best ? [] : spots) { const found = at(smallest, spot, false); if (found && (!best || found.cost < best.cost)) best = found }
  if (best) return { size: best.size, rows: best.rows, fits: true }

  // It fits nowhere: it is written over the edge of its room, whole and large enough to be read, and no further over it than it has to be.
  for (let wider = 1.1; !best; wider *= 1.1) for (const spot of spots) {
    const found = at(smallest, spot, false, wider)
    if (found && (!best || found.cost < best.cost)) best = found
  }
  return { size: best.size, rows: best.rows, fits: false }
}

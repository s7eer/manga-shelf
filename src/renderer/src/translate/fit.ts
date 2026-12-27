import { languageOf, type LanguageId } from '../../../shared/languages/index'
import type { Lettering, LetteringFont, LetteringSize } from '../../../shared/translate-prefs'
import { TALL } from './pages'
import { leastIn, spotsIn, type Axis, type Room, type Spot } from './room'
import { Measured, type Parted } from './rows'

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

/** The faces of a language: Arabic's are `FACES`, English has its own scale and line in the table. */
export const facesOf = (language: LanguageId = 'ar'): Record<LetteringFont, Face> => languageOf(language).faces
export const faceOf = (font: LetteringFont, language: LanguageId = 'ar'): Face =>
  facesOf(language)[font] ?? facesOf(language)[languageOf(language).usualFont]

export const fontFamilyOf = (font: LetteringFont, language: LanguageId = 'ar'): string => {
  const face = faceOf(font, language)
  if (language === 'ar') return `"${face.family}", "Readex Pro", "Segoe UI", sans-serif`
  const other = languageOf(language).fonts.find((one) => one !== font)
  return `"${face.family}",${other ? ` "${faceOf(other, language).family}",` : ''} "Segoe UI", sans-serif`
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
export const LOUD = 1.5

/** The size in which our letters are as tall as the old ones, 0 when it is not known how tall those were. */
export const sizeOfOld = ({ font, size, language = 'ar' }: Lettering, tall: number): number => faceOf(font, language).scale * SIZES[size] * tall / CAPITAL

/**
 * The size a line is to have. Usually it is the same everywhere: old letters are measured in whole pixels, so those of one size seem to differ a
 * little. Where they were larger, `tall` pixels, the new ones are too, and where they were far smaller, somewhat smaller.
 */
export function sizeFor({ font, size, language = 'ar' }: Lettering, unit: number, tall = 0): number {
  const chosen = faceOf(font, language).scale * SIZES[size], usual = USUAL * unit, old = tall / CAPITAL / usual
  const share = old > EVEN ? Math.min(old, 1 + (old - EVEN) * (LOUD - 1) / (LOUD - EVEN)) : old && old * 1.35 < 1 ? Math.max(old * 1.35, 0.72) : 1
  return chosen * usual * share
}

export const fontOf = (font: LetteringFont, size: number, language: LanguageId = 'ar'): string =>
  `${faceOf(font, language).weight} ${size}px ${fontFamilyOf(font, language)}`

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

/** `holds`: at this size and place the words fit as well with the marks behind the last one beside it. */
interface Try { size: number; rows: Row[]; cost: number; holds: boolean }

/** The air words should have to both sides of their room, and above and below, as shares of their size. With less they look squeezed in, and it costs. */
const BESIDE = 0.5
const ABOVE = 0.3
/** What letters cost that are hard to read, for each share by which they are smaller than `EASY` times the size below which they are. */
const HARD = 1.2
const EASY = 1.2
/** So much wider than its room a line may be before its letters become hard to read. */
const OVER = 1.34
/** More rows than this go over the edge by a tenth at most. */
const FEW = 3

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

interface SetOptions {
  largest: number
  smallest: number
  small?: number
  keep?: boolean
  parted?: Parted
  language?: LanguageId
  names?: readonly string[]
  usual?: number
}

/**
 * Sets the words into their room: around the middle of the old lettering, every row as wide as the room is there. Of all ways that fit, the one
 * that is large, evenly filled, away from the edges, shaped like the old lettering and near its place. `largest` is the size wanted, `smallest` the
 * one below which nobody can read it: then the words reach over the edge of the room. Below `small` they are hard to read: a little over the edge is
 * better than that. `keep` holds them to the size of the old lettering, `parted` says which words may go on in the next row. In English a long
 * word may take a hyphen when the bubble would otherwise be small.
 */
export function setWords(text: string, room: Room, letters: Letters, options: SetOptions): Words {
  const plain = layOut(text, room, letters, options, false)
  const { language = 'ar', usual = options.largest } = options
  if (language === 'ar' || plain.size >= usual * 0.8) return plain
  const cut = layOut(text, room, letters, options, true)
  return cut.size >= plain.size * 1.2 ? cut : plain
}

function layOut(text: string, room: Room, letters: Letters, { largest, smallest, small = smallest, keep, parted, language = 'ar', names }: SetOptions, hyphenate: boolean): Words {
  const said = new Measured(text, letters.width, parted, { language, names, hyphenate }), { height, block: [bl, bt, br, bb] } = room, count = said.words.length
  const shape = Math.max(said.isCry ? 0.15 : 0.5, Math.min(8, (br - bl) / (bb - bt))), old = Math.max(br - bl, bb - bt, 1) / 2
  // Without any width there would be no end to making room.
  const span = Math.max(br - bl, 1)

  /**
   * The best rows of one size at one place, or null when they do not fit. `loose`: they do not touch the edge, `wider`: the room is taken for so much
   * wider than it is.
   */
  const at = (size: number, { axis, y, away }: Spot, loose = true, wider = 1): Try | null => {
    const share = size / largest, beside = loose ? 1 + size * 0.09 : 1, above = loose ? size * 0.03 : -Math.min(0.2, 0.6 * (wider - 1)) * size
    const step = size * letters.line, up = size * letters.up, down = size * letters.down
    let best: Try | null = null, first = 0, holds = false
    for (let lines = 1; lines <= count && (!first || lines <= first + 5); lines++) {
      const tall = (lines - 1) * step + up + down, start = y - tall / 2 + up
      if (wider === 1 && (start - up < 0 || tall > height)) break
      const rooms: number[] = [], lefts: number[] = [], rights: number[] = []
      for (let line = 0; line < lines; line++) {
        const from = Math.round(start + line * step - up - above), to = Math.round(start + line * step + down + above), isIn = from >= 0 && to < height
        lefts.push(isIn ? leastIn(axis.left, from, to) : 0)
        rights.push(isIn ? leastIn(axis.right, from, to) : 0)
        rooms.push(Math.max(2 * (Math.min(lefts[line], rights[line]) - beside), span * (wider - 1)) * wider / size)
      }
      if (!said.fill(rooms, Infinity)) continue
      first ||= lines
      // With the marks in a row of their own, and beside their word: which is better shows only when all of it is weighed.
      for (const together of said.hasMarks ? [false, true] : [false]) {
        if (together && !said.fill(rooms, Infinity, true)) continue
        // The narrowest that still holds them in so many rows, which also evens them out.
        let narrow = said.longest, wide = Math.max(...rooms)
        for (let half = 0; half < 7; half++) { const middle = (narrow + wide) / 2; if (said.fill(rooms, middle, together)) wide = middle; else narrow = middle }
        const held = rooms.map((one) => Math.min(one, wide * 1.04)), cuts = said.breaks(held, together)
        if (!cuts) continue
        const lengths = held.map((_, line) => said.length(cuts[line], cuts[line + 1])), long = Math.max(...lengths), even = said.all / held.reduce((sum, one) => sum + one, 0)
        // Marks in a row of their own are short anyway.
        const below = said.hasMarks && lines > 1 && cuts[lines - 1] === count - 1, worded = below ? lines - 1 : lines
        const ragged = Math.sqrt(lengths.slice(0, worded).reduce((sum, one, line) => sum + (one / held[line] - even) ** 2, 0) / worded)
        // A row that ends badly counts each time, rows that end well count once for all of them: otherwise there would be a row for every comma.
        const ends = cuts.slice(1, -1).reduce((sum, cut) => sum + (said.ends(cut - 1) > 0 ? 0.08 * said.ends(cut - 1) : said.ends(cut - 1) * 0.12 / (lines - 1)) + said.parts(cut), 0)
        const over = Math.max(0, (long * size) / (br - bl) - (keep ? 1 : 1.05)) + Math.max(0, tall / (bb - bt) - 1.05)
        const air = keep || wider > 1 ? { aside: 0, missing: 0 } : airOf(axis, size, height, lengths.map((one, line) => ({ from: start + line * step - up, to: start + line * step + down, half: one * size / 2, left: lefts[line], right: rights[line] })))
        // A little smaller is not seen, much smaller is. The weights are those with which the rows come out as a letterer would set them.
        const cost = (share > 0.85 ? 4 * (1 - share) ** 2 : 0.09 + 1.6 * (0.85 - share)) + (count > 1 ? (said.isCry ? 0.6 : 0.12) * Math.abs(Math.log((long * size) / (lines * step) / shape)) : 0) +
          0.5 * ragged + ends + 0.12 * (away + Math.abs(air.aside) / old) + over * (keep || wider > 1 ? 0.8 : 0.05) + air.missing + HARD * Math.max(0, 1 - size / (small * EASY))
        holds ||= !below
        if (!best || cost < best.cost) best = { size, cost, holds, rows: held.map((_, line) => ({ text: said.text(cuts[line], cuts[line + 1]), x: room.x + axis.x + air.aside, y: room.y + start + line * step })) }
      }
    }
    return best && { ...best, holds }
  }

  const spots = spotsIn(room)
  let best: Try | null = null, enough = 0
  for (let size = largest; size >= Math.max(enough, smallest); size = size > smallest && size * 0.96 < smallest ? smallest : size * 0.96) {
    for (const spot of spots) {
      const found = at(size, spot)
      // A little smaller can look better, much smaller cannot. With their marks below them the words have not shown yet how large they can be.
      if (found?.holds) enough ||= size * 0.84
      if (!found || (best && found.cost >= best.cost)) continue
      best = found
    }
    if (size === smallest) break
  }
  /** Close to the edge, or over it by so much. */
  const tight = (size: number, wider = 1): Try | null => spots.reduce<Try | null>((one, spot) => { const found = at(size, spot, false, wider); return found && (!one || found.cost < one.cost) ? found : one }, null)
  if (!best || best.size < small * 0.97) {
    const close = tight(small)
    if (close) return { size: small, rows: close.rows, fits: true }
    // Rows may go over the edge with their ends, many of them only a very little. A row that stands on the edge or beyond it is worse than small letters.
    const isInside = ({ x, y }: Row): boolean => room.free[Math.round(y - room.y) * room.width + Math.round(x - room.x)] === 1
    for (let wider = 1.1; wider < OVER; wider *= 1.1) { const over = tight(small, wider); if (over && (wider < 1.15 || over.rows.length <= FEW) && over.rows.every(isInside)) return { size: small, rows: over.rows, fits: false } }
  }
  best ??= tight(smallest)
  if (best) return { size: best.size, rows: best.rows, fits: true }

  // It fits nowhere: it is written over the edge of its room, whole and large enough to be read, and no further over it than it has to be.
  for (let wider = 1.1; !best; wider *= 1.1) best = tight(smallest, wider)
  return { size: best.size, rows: best.rows, fits: false }
}

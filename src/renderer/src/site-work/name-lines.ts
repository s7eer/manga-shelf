/**
 * The name over the page of a work, in the largest letters its room allows, broken where a reader would pause; and which
 * of its three shapes the head has. Pure, no React. Lengths are in px, the widths of letters in parts of their size.
 */
import { clamp, inkOf, isPlain, joined, wordsOf } from '../home/day-page'

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u
/** An Arabic name stands in another face than a Latin one, and needs more height for its tails. */
export const isRtlName = (name: string): boolean => RTL.test(name)

/** The letters stand a little closer than they are cut (.site-work-name). */
const CLOSER = 0.02
/** More words than this are the name of a light novel: the rest of them would only make the letters small. */
const MOST_WORDS = 26
const LEAST = 20

export interface NameRoom { wide: number; tall: number; most: number; lines: number }
export interface NameLines { size: number; lines: string[]; wide: number }

/** How high one line is, in its size. */
const lineHeight = (name: string): number => (isRtlName(name) ? 1.24 : isPlain(name) ? 1 : 1.12)

/**
 * The lines a name is broken into: first of all after a ":" or before a "-", then so that they come out even, and not with
 * a short word at the end of a line. `measure` gives the width of letters the table of the display face does not know.
 */
export function nameLines(name: string, { wide, tall, most, lines }: NameRoom, measure: (text: string) => number): NameLines {
  const all = wordsOf(name), words = all.length > MOST_WORDS ? [...all.slice(0, MOST_WORDS - 1), { text: `${all[MOST_WORDS - 1].text}…`, after: ' ' as const }] : all
  const known = new Map<string, number>()
  const widthOf = (line: string): number => {
    let width = known.get(line)
    if (width === undefined) known.set(line, width = isPlain(line) ? inkOf(line) - CLOSER * line.length : measure(line))
    return width
  }
  const high = lineHeight(name)
  let best: (NameLines & { worth: number }) | null = null
  const weigh = (rows: string[]): void => {
    // Where a name is broken at a dash, the new line says as much.
    const shown = rows.map((row, i) => (i ? row.replace(/^[–—-] +/, '') : row)), widths = shown.map(widthOf), widest = Math.max(...widths), size = Math.min(most, wide / widest, tall / (rows.length * high))
    let worth = size * (1 - 0.07 * (rows.length - 1)) * (0.88 + 0.12 * Math.min(...widths) / widest)
    // One good place counts: "Stories - Part 8 - Lanterns" is no name for three lines.
    let pauses = false
    rows.slice(0, -1).forEach((row, i) => {
      if (/[:,–—-]$/.test(row) || /^[–—-]/.test(rows[i + 1])) pauses = true
      else if (/(?:^| )\S{1,3}$/.test(row)) worth *= 0.93
    })
    if (pauses) worth *= 1.3
    // A letter or two alone are no line.
    if (rows.length > 1 && rows.at(-1)!.length < 3) worth *= 0.6
    if (!best || worth > best.worth) best = { size: Math.max(LEAST, size), lines: shown, wide: size * widest, worth }
  }
  const cut = (from: number, rows: string[]): void => {
    if (rows.length < lines - 1) for (let at = from + 1; at < words.length; at++) cut(at, [...rows, joined(words.slice(from, at))])
    weigh([...rows, joined(words.slice(from))])
  }
  cut(0, [])
  const { worth: _worth, ...found } = best!
  return found
}

/* ---------- the head ---------- */

/** `beside`: a short name with everything else at its side. `wide`: the name has the line to itself. `cover`: a work without key art, its cover at the end. */
export type HeadShape = 'beside' | 'wide' | 'cover'
export interface Head extends NameLines {
  shape: HeadShape
  /** The height of the cover, px. */
  cover: number
}
/**
 * `wide`: the width of the page; `window`: of the window, `high`: its height. `beside`: what stands beside a name in one line
 * needs so much of the width. `tall`: the cover is at least so high.
 */
export interface HeadRoom { wide: number; window: number; high: number; beside?: number; tall?: number }

/** Below this width everything stands under each other, and there is no cover. */
export const NARROW = 940
/** A name in one line takes so much of the width, and leaves so much of it that all plates stand in one row beside it, also with their ticks. */
const NAMES_PART = 0.56, BESIDE_NAME = 664
/** A name in smaller letters than these would look lost beside the rest, or in one line of its own. */
const LARGE_BESIDE = 118, LARGE_ALONE = 92
/** The shape of most covers, the slimmest and the widest place one gets, and the space before it. */
export const COVER_SHAPE = 0.69
const SLIMMEST = 0.6, WIDEST = 0.86
const BEFORE_COVER = 48
/** The shape of the place for a cover. `seen`: its own, once it is known; what is slimmer or wider stands whole in that place. */
export const coverShape = (seen: number | null): number => (seen === null ? COVER_SHAPE : clamp(SLIMMEST, seen, WIDEST))
/** What stands under the name beside a cover: the story, the facts, the plates. A name fills so much of the rest: the tails of its last line need room, too. */
const UNDER_NAME = 196, NAME_FILLS = 0.9

/** The sizes here are for a window of this width. In a wider one everything about a name grows with it, up to so much. */
const WINDOW = 1600, MOST_GROWN = 1.6

/** `coverAt`: there is a cover, or the shape of the place for it. */
export function headOf(name: string, { wide, window, high, beside: rest = BESIDE_NAME, tall = 0 }: HeadRoom, coverAt: boolean | number, measure: (text: string) => number): Head {
  const shape = coverAt === true ? COVER_SHAPE : coverAt
  const rtl = isRtlName(name), narrow = window <= NARROW, grown = clamp(1, window / WINDOW, MOST_GROWN)
  if (shape && !narrow) {
    // As high as the words beside it, and they get lower the less room it takes.
    let cover = Math.max(330, tall), found: NameLines | null = null
    for (let turn = 0; turn < 2; turn++) {
      found = nameLines(name, { wide: wide - cover * shape - BEFORE_COVER, tall: Math.max((rtl ? 190 : 230) * grown, (tall - UNDER_NAME) * NAME_FILLS), most: (tall ? rtl ? 150 : 180 : rtl ? 128 : 140) * grown, lines: 3 }, measure)
      cover = Math.round(clamp(Math.max(300, tall), found.lines.length * found.size * lineHeight(name) + UNDER_NAME, Math.max(440 * grown, tall)))
    }
    return { ...found!, shape: 'cover', cover }
  }
  const beside = narrow ? null : nameLines(name, { wide: Math.min(wide * NAMES_PART, wide - rest), tall: 190 * grown, most: 180 * grown, lines: 1 }, measure)
  if (beside && beside.size >= LARGE_BESIDE * grown) return { ...beside, shape: 'beside', cover: 0 }
  const most = (rtl ? 124 : 150) * grown, single = nameLines(name, { wide, tall: Infinity, most, lines: 1 }, measure)
  return { ...(single.size >= LARGE_ALONE * grown ? single : nameLines(name, { wide, tall: Math.min(280 * grown, high * 0.28), most, lines: narrow ? 4 : 3 }, measure)), shape: 'wide', cover: 0 }
}

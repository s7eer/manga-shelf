/**
 * How the front page of the day is set: how large a name can stand, which side of a picture its number is on, how
 * large each book is, and what a day is called. Pure, no React. Lengths are in parts of the page or the column.
 */
import type { Chapter } from '../../../shared/types'

export const clamp = (low: number, value: number, high: number): number => Math.min(high, Math.max(low, value))
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)

/* ---------- letters ---------- */

/** How wide the letters of Dela Gothic One are, in thousandths of their size, from the space on; and the digits that stand closer. */
const WIDTHS = [200, 309, 501, 924, 887, 889, 771, 294, 358, 358, 479, 572, 272, 490, 272, 499, 917, 588, 835, 881, 924, 884, 856, 777, 876, 856, 272, 272, 547, 617, 547, 764, 862, 943, 894, 943, 893, 867, 860, 919, 918, 661, 884, 916, 804, 1093, 919, 971, 889, 971, 883, 924, 939, 920, 903, 1096, 880, 943, 865, 360, 499, 360, 615, 530, 600, 741, 744, 707, 734, 725, 470, 744, 695, 348, 323, 746, 316, 1098, 695, 736, 734, 734, 577, 709, 513, 695, 698, 880, 683, 698, 671, 352, 250, 352, 800]
const CLOSER: Record<string, number> = { '07': 50, '10': 50, '12': 50, '13': 40, '14': 60, '16': 50, '17': 60, '27': 40, '47': 70, '64': 30, '67': 20, '70': 60, '72': 80, '73': 60, '75': 30, '76': 60, '97': 50 }

/** Letters the table does not know, Arabic for one, stand in another face: the window measures them (see letters.ts). */
let measured = (text: string): number => text.length * 0.6
export const measureWith = (measure: (text: string) => number): void => { measured = measure }
export const isPlain = (text: string): boolean => /^[ -~]*$/.test(text)

/** The width of a text in the display face, in its own size. */
export const widthOf = (text: string): number =>
  isPlain(text) ? [...text].reduce((all, letter, at, letters) => all + WIDTHS[letter.charCodeAt(0) - 32] - (CLOSER[letters[at - 1] + letter] ?? 0), 0) / 1000 : measured(text)
/** The same without the empty edges, .031 before the first letter and about as much after the last: what the eye sees. */
export const inkOf = (text: string): number => (isPlain(text) ? widthOf(text) - 0.062 : widthOf(text))

/** Every way to break words into so many lines; the one with the shortest longest line wins. */
function broken(words: readonly string[], lines: number): string[] {
  if (lines === 1) return [words.join(' ')]
  let best: { widest: number; way: string[] } | null = null
  for (let i = 1; i <= words.length - lines + 1; i++) {
    const way = [words.slice(0, i).join(' '), ...broken(words.slice(i), lines - 1)]
    const widest = Math.max(...way.map(widthOf))
    if (!best || widest < best.widest) best = { widest, way }
  }
  return best!.way
}

export interface SetName { size: number; lines: string[]; wide: number }
/** More words than this are the name of a light novel: broken by hand they would take a while. */
const MOST_WORDS = 14
/** The name in the largest letters that fit into `room` by `tall`: on one line, or on more where that makes it clearly bigger. */
export function setName(name: string, room: number, tall: number, most: number): SetName {
  const all = name.trim().split(/\s+/)
  const words = all.length > MOST_WORDS ? [...all.slice(0, MOST_WORDS - 1), `${all[MOST_WORDS - 1]}…`] : all
  let best: SetName = { size: 0, lines: [name], wide: 0 }
  for (let count = 1; count <= Math.min(4, words.length); count++) {
    const lines = broken(words, count)
    // The letters stand a little closer than they are cut (see .lead-name). Arabic ones need more height for their tails.
    const widest = Math.max(...lines.map((line) => inkOf(line) - (isPlain(line) ? 0.012 * line.length : 0)))
    const size = Math.min(most, room / widest, tall / count / (isPlain(name) ? 1 : 1.35))
    if (size > best.size * 1.15) best = { size, lines, wide: size * widest }
  }
  return best
}

/** "JoJo's Bizarre Adventure - Part 8 - Jojolion" is known as "Jojolion". Any other name stays whole: what is cut off may be what tells two works apart. */
export const shortTitle = (title: string): string => /[\s:][-–—:]?\s*Part \d+\s*[-–—:]\s*(\S.*)$/i.exec(title)?.[1] ?? title

/** What stands in large digits for a chapter: "73", "31.5", "0A". Null when it only has a name. */
export const shortNumber = ({ label, number }: Pick<Chapter, 'label' | 'number'>): string | null =>
  /^(?:Chapter )?(\d+[A-Z])\b/.exec(label)?.[1] ?? (Number.isFinite(number) ? String(number) : null)

/* ---------- the wall ---------- */

/** How tall a digit is, in its own size. */
const DIGIT = 0.734
/** The first picture has the shape of key art, so it is seen whole. */
const HIGH = 1 / 4.75
const LOW = HIGH * 0.8
const SIDE = 0.22
/** Between the number and the picture. */
export const APART = 0.016
/** Half a face, in the width of the key art. */
const FACE = 0.075
/** The slope of the app's one angle. */
const LEAN = 0.169

/** What has to be known of a picture to set a number beside its face. */
export interface Seen { x: number; ratio: number }
/** `flip`: the picture first and the number after it. `zoom`: how close the picture comes. */
export interface Side { zoom: number; flip: boolean }

/**
 * How close the picture has to come so that the black does not cover the face, with the number on the left and on the
 * right of it. Infinity where it does not go. All in widths of the place.
 */
function waysOf({ x, ratio }: Seen, wide: number, high: number, black: number): { left: number; right: number } {
  const lean = high * LEAN
  const free = wide - black - lean
  const ways = { left: Infinity, right: Infinity }
  // Closer than 1.65 times a picture is not brought only for this.
  for (let step = 0; step < 14; step++) {
    const zoom = 1 + step * 0.05
    const full = Math.max(wide, high * ratio) * zoom
    const half = Math.min(FACE * full, free / 2)
    const face = x / 100 * full
    // The nearest place the face can take in the free part, on the right of the number and on the left of it.
    const afterIt = clamp(wide - full, (black + lean / 2 + wide) / 2 - face, 0) + face
    const beforeIt = clamp(wide - full, (wide - black - lean / 2) / 2 - face, 0) + face
    if (ways.left === Infinity && afterIt - half >= black + lean - 0.001) ways.left = zoom
    if (ways.right === Infinity && beforeIt + half <= free + 0.001) ways.right = zoom
  }
  return ways
}
const sideAt = (ways: { left: number; right: number }, flip: boolean): Side => {
  const zoom = flip ? ways.right : ways.left
  // Nowhere to go: a little closer, so that some of the face is left.
  return { flip, zoom: zoom === Infinity ? 1.3 : zoom }
}

/** Which side the number stands on when nothing stands beside it: where the picture can stay as it is, and away from the face. */
export function sideOf(seen: Seen, wide: number, high: number, black: number): Side {
  const ways = waysOf(seen, wide, high, black)
  return sideAt(ways, ways.left === ways.right ? seen.x < 45 : ways.right < ways.left)
}

/**
 * The sides of two books that stand beside each other, the left one first. Two numbers that touch are read as one: 848 and
 * 73 were "84,873". Then the right one shows its picture first; only where that would cover a face does the left one turn.
 */
export function sidesOf(left: { seen: Seen; size: Size; black: number }, right: { seen: Seen; size: Size; black: number }): [Side, Side] {
  const [a, b] = [left, right].map(({ seen, size, black }) => ({ ways: waysOf(seen, size.wide, size.high, black), alone: sideOf(seen, size.wide, size.high, black) }))
  if (!a.alone.flip || b.alone.flip) return [a.alone, b.alone]
  if (b.ways.right === Infinity && a.ways.left < Infinity) return [sideAt(a.ways, false), b.alone]
  return [a.alone, sideAt(b.ways, true)]
}

export type Column = 'left' | 'pair' | 'right'
export interface Size { column: Column; wide: number; high: number; size: number }
const digits = (high: number, wide: number, text: string | null): number => (text ? Math.min(high / DIGIT, wide / inkOf(text)) : 0)

export interface Wall<T> {
  first: { one: T; size: Size } | null
  pair: { one: T; size: Size }[]
  beside: { one: T; size: Size }[]
}
/**
 * The other books: one large, two under it, and one or two beside them where the day brought little, so that nothing
 * stays empty. `lines` = how many lines the list of new chapters has.
 */
export function wallOf<T extends { no: string | null }>(all: readonly T[], lines: number): Wall<T> {
  const [first, ...rest] = all
  if (!first) return { first: null, pair: [], beside: [] }
  const below = lines ? 2 : Math.max(0, Math.min(2, rest.length - 1))
  const pair = rest.slice(0, below)
  const beside = rest.slice(below, below + (lines ? (lines < 3 ? 1 : 0) : 2))
  // Two books share the second line: the digits of both are the same size, and so are the pictures beside them.
  const inks = pair.map(({ no }) => (no ? inkOf(no) : 0))
  const all2 = sum(inks)
  const low = pair.length === 2 && all2 ? Math.min(LOW / DIGIT, (1 - 0.42 - 2 * APART) / all2) : digits(LOW, 0.5, pair[0]?.no ?? null)
  const shown = 1 - low * all2 - 2 * APART
  return {
    first: { one: first, size: { column: 'left', wide: 1, high: HIGH, size: digits(HIGH, 0.52, first.no) } },
    pair: pair.map((one, i) => ({ one, size: { column: 'pair', wide: pair.length === 1 ? 1 : low * inks[i] + APART + shown / 2, high: LOW, size: low } })),
    beside: beside.map((one) => ({ one, size: { column: 'right', wide: 1, high: SIDE, size: digits(SIDE, 0.5, one.no) } }))
  }
}

/* ---------- the library ---------- */

/** The longer ago a book was put down, the smaller it stands. */
export const nearness = (days: number): number => Math.max(0.5, 1 - 0.135 * Math.log2(Math.max(1, days)))

/** How many of the books, large to small, share the first row: all of them, as long as the smallest stays large enough to be read. */
export function frontRow(near: readonly number[], page: number): number {
  let count = near.length
  if (sum(near) + 0.5 > page * 0.85 / 176) while (count > 1 && sum(near.slice(0, count - 1)) > 5) count--
  return count
}
/** The name of the library in its corner, as wide as its letters are at this size. */
const NAME = 'Your library'
/** Do the small covers leave a corner over them that is wide enough for the name of the row? `room` = the width of the row, `size` = of the letters. */
export const hasCorner = (row: readonly number[], room: number, size: number): boolean =>
  row.length > 4 && sum(row.filter((one) => one <= 0.7)) / sum(row) * room > inkOf(NAME) * size * 1.06

/* ---------- days ---------- */

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0)
/** Whole days between two moments by the calendar: yesterday is 1, also at five past midnight. */
export const daysAgo = (time: number, now: number): number => Math.max(0, Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000))
/** "22:22" */
export const clockOf = (time: number): string => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
/** "Today", "Yesterday", "Monday", and "13 Dec" for a week ago and more. */
export function dayOf(time: number, now: number): string {
  const days = daysAgo(time, now)
  if (days < 2) return days ? 'Yesterday' : 'Today'
  return new Date(time).toLocaleDateString('en-GB', days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short' })
}
/** "You closed it yesterday at 22:22" */
export function closedAt(time: number, now: number): string {
  const day = dayOf(time, now)
  return `You closed it ${daysAgo(time, now) < 2 ? day.toLowerCase() : `on ${day}`}${daysAgo(time, now) < 7 ? ` at ${clockOf(time)}` : ''}`
}

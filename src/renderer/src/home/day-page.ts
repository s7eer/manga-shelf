/**
 * How the front page of the day is set: how large a name can stand, which side of a picture its number is on, how
 * large each book is, and what a day is called. Pure, no React. Lengths are in parts of the page or the column.
 */
import { calledNumber } from '../../../shared/chapter-name'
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

/** A piece of a name that stays in one, and what stands between it and the next one: a space, or nothing in Japanese. */
export interface Word { text: string; after: '' | ' ' }
/** Scripts that write their words without a space between them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u
/** Signs that open something go with what follows, all others with what they stand behind. */
const OPENS = /^[\p{Ps}\p{Pi}]+$/u
/** Where a name can be broken: at its spaces, and in a script without any between its words. */
export function wordsOf(name: string): Word[] {
  return name.trim().split(/\s+/).flatMap((part): Word[] => {
    if (!UNSPACED.test(part)) return [{ text: part, after: ' ' }]
    const pieces: string[] = []
    let opens = ''
    for (const { segment, isWordLike } of new Intl.Segmenter('ja', { granularity: 'word' }).segment(part)) {
      if (OPENS.test(segment)) opens += segment
      else if (isWordLike || opens || !pieces.length) { pieces.push(opens + segment); opens = '' }
      else pieces[pieces.length - 1] += segment
    }
    if (opens) pieces.push(opens)
    return pieces.map((text, at) => ({ text, after: at < pieces.length - 1 ? '' : ' ' }))
  })
}
export const joined = (words: readonly Word[]): string => words.map(({ text, after }, at) => (at < words.length - 1 ? text + after : text)).join('')

/** Breaks words into any number of lines, so that the longest one is as short as it can be. Each stretch of them is measured once. */
function breaker(words: readonly Word[]): (lines: number) => string[] {
  const widths = new Map<number, number>()
  const wide = (from: number, to: number): number => {
    const key = from * (words.length + 1) + to
    let width = widths.get(key)
    if (width === undefined) widths.set(key, width = widthOf(joined(words.slice(from, to))))
    return width
  }
  const ways = new Map<string, { widest: number; ends: number[] }>()
  /** The best way to set everything from this word on. */
  const from = (start: number, lines: number): { widest: number; ends: number[] } => {
    if (lines === 1) return { widest: wide(start, words.length), ends: [words.length] }
    const key = `${start} ${lines}`
    let best = ways.get(key)
    if (best) return best
    for (let end = start + 1; end <= words.length - lines + 1; end++) {
      const rest = from(end, lines - 1)
      const widest = Math.max(wide(start, end), rest.widest)
      if (!best || widest < best.widest) best = { widest, ends: [end, ...rest.ends] }
    }
    ways.set(key, best!)
    return best!
  }
  return (lines) => from(0, lines).ends.map((end, at, ends) => joined(words.slice(at ? ends[at - 1] : 0, end)))
}

export interface SetName { size: number; lines: string[]; wide: number }
/** More words than this are the name of a light novel: all of them would only make the letters small. Pieces of a name without spaces are shorter. */
const MOST_WORDS = 14
const MOST_PIECES = 40
/** The name in the largest letters that fit into `room` by `tall`: on one line, or on more where that makes it clearly bigger. */
export function setName(name: string, room: number, tall: number, most: number, { lines: mostLines = 4, words: mostWords = MOST_WORDS } = {}): SetName {
  const all = wordsOf(name)
  const enough = all.some(({ after }) => !after) ? Math.max(mostWords, MOST_PIECES) : mostWords
  const words = all.length > enough ? [...all.slice(0, enough - 1), { ...all[enough - 1], text: `${all[enough - 1].text}…` }] : all
  const lined = breaker(words)
  // Arabic letters need more height for their tails.
  const high = isPlain(name) ? 1 : UNSPACED.test(name) ? 1.1 : 1.35
  let best: SetName = { size: 0, lines: [name], wide: 0 }
  for (let count = 1; count <= Math.min(mostLines, words.length); count++) {
    const lines = lined(count)
    // The letters stand a little closer than they are cut (see .lead-name).
    const widest = Math.max(...lines.map((line) => inkOf(line) - (isPlain(line) ? 0.012 * line.length : 0)))
    const size = Math.min(most, room / widest, tall / count / high)
    if (size > best.size * 1.15) best = { size, lines, wide: size * widest }
  }
  return best
}

/** The name on a cover that has no picture: all of it, as large as the cover allows. In widths of the cover, so it is the same at every size. */
export const printedName = (name: string): SetName => setName(name, 0.84, (1 / BOOK - 0.18) / 1.2, 0.125, { lines: 9, words: 24 })

/** "JoJo's Bizarre Adventure - Part 8 - Jojolion" is known as "Jojolion". Any other name stays whole: what is cut off may be what tells two works apart. */
export const shortTitle = (title: string): string => /[\s:][-–—:]?\s*Part \d+\s*[-–—:]\s*(\S.*)$/i.exec(title)?.[1] ?? title

/** What stands in large digits for a chapter: "73", "31.5", "0A". Null when it only has a name. */
export const shortNumber = (chapter: Pick<Chapter, 'kind' | 'file' | 'label' | 'number'>): string | null =>
  /^(?:Chapter )?(\d+[A-Z])\b/.exec(chapter.label)?.[1] ?? calledNumber(chapter)?.toString() ?? null

/* ---------- the wall ---------- */

/** How tall a digit is, in its own size. */
export const DIGIT = 0.734
/** The first picture has the shape of key art, so it is seen whole. */
const HIGH = 1 / 4.75
const LOW = HIGH * 0.8
const SIDE = 0.22
/** Between the number and the picture. */
export const APART = 0.016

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

/** The shape of a book: its width next to its height. */
const BOOK = 0.68
/** A cover as wide as this is a double page, and stands no wider than a book. */
const WIDEST = 0.8
/** One that is slimmer is no cover, but the first piece of a strip: its head is seen, in the shape of a book. */
const SLIMMEST = 0.55
export const coverShape = (width: number, height: number): number => (width / height < SLIMMEST ? BOOK : Math.min(WIDEST, width / height))

/** The longer ago a book was put down, the smaller it stands. */
export const nearness = (days: number): number => Math.max(0.5, 1 - 0.135 * Math.log2(Math.max(1, days)))

/** How many of the books, large to small, share the first row: all of them, as long as the smallest stays large enough to be read. */
export function frontRow(near: readonly number[], page: number): number {
  let count = near.length
  if (sum(near) + 0.5 > page * 0.85 / 176) while (count > 1 && sum(near.slice(0, count - 1)) > 5) count--
  return count
}
/** The name of the library in its corner, as wide as its letters are at this size, and under it how many works there are, "Find" and their order. */
const NAME = 'Your library'
const TOOLS = { wide: 300, high: 40, apart: 12 }
/** As in library.css: the widest a book gets, the space between two, and how much of the page the corner may take. */
const [WIDEST_BOOK, BETWEEN, CORNER] = [0.164, 0.015, 0.46]

/**
 * Do the books leave a corner at the end of their row that takes the name of the library with its buttons? They share one floor, so over each
 * is as much room as the tallest one is taller, and behind the last one all of it is free. `page` = its width, `letters` = their size, in pixels.
 */
export function hasCorner(row: readonly number[], page: number, letters: number): boolean {
  if (row.length < 5 || page * CORNER < TOOLS.wide) return false
  const [room, between, tallest] = [page - 24 - clamp(20, page * 0.024, 44), page * BETWEEN, Math.max(...row)]
  const book = Math.min(page * WIDEST_BOOK, (room - between * (row.length - 1)) / sum(row))
  const from = room - Math.max(inkOf(NAME) * letters * 1.06, TOOLS.wide)
  let end = -between
  return row.every((one) => {
    end += between + one * book
    return end <= from || (tallest - one) * book / BOOK >= letters + TOOLS.high + 2 * TOOLS.apart
  })
}

/* ---------- days ---------- */

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0)
/** Whole days between two moments by the calendar: yesterday is 1, also at five past midnight. */
export const daysAgo = (time: number, now: number): number => Math.max(0, Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000))
/** "22:22" */
export const clockOf = (time: number): string => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
/** So long ago the same day of a later year could be meant. */
const LONG_AGO = 330
/** "Today", "Yesterday", "Monday", "13 Dec" for a week ago and more, and "13 Dec 2025" for about a year. */
export function dayOf(time: number, now: number): string {
  const days = daysAgo(time, now)
  if (days < 2) return days ? 'Yesterday' : 'Today'
  return new Date(time).toLocaleDateString('en-GB', days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short', ...(days >= LONG_AGO ? { year: 'numeric' as const } : {}) })
}
/** "You closed it yesterday at 22:22" */
export function closedAt(time: number, now: number): string {
  const day = dayOf(time, now)
  return `You closed it ${daysAgo(time, now) < 2 ? day.toLowerCase() : `on ${day}`}${daysAgo(time, now) < 7 ? ` at ${clockOf(time)}` : ''}`
}

/**
 * Which chapters are here, as strokes: a bar cut into as many strokes as fit, one for a few chapters or a few for one. What is missing
 * is only an outline, what was read is bright, and the red stroke is where the reader stands. A single chapter that is missing or
 * here never vanishes, however many there are. Pure, no React.
 */
import { clamp } from '../home/day-page'

export interface RulerChapter {
  /** What it is called in a few letters: "289", "10.5", "0A". */
  name: string
  /** What it is called in full, where "chapter" and that is not right: "Extra: Rain", "Volume 3". */
  label?: string
  /** It is here. What is not is only an outline. */
  here: boolean
  /** It was read. Where no chapter says so, all before the place count as read. */
  read?: boolean
  /** It is here but cannot be opened now, because its site does not answer. */
  waits?: boolean
}
/** The chapter somebody is in, by its index, and how much of it is read: 1 = all of it. */
export interface RulerPlace { index: number; inside?: number }
/** A volume and the indexes of its first and its last chapter. `isPart`: a few chapters that are in no book, called by the first of them. */
export interface RulerVolume { name: string; from: number; to: number; isPart?: boolean }

/* ---------- out of numbers ---------- */

export interface NumberedChapter extends RulerChapter { number: number }
/** A chapter by its number, or all from one to another. */
export type Span = number | readonly [from: number, to: number]
/** More whole numbers than this between two chapters are no gap: they are dates, or a site counts in another way. */
const MOST_MISSING = 3000
/** No work has more chapters than this. */
const MOST = 20_000

/**
 * The chapters of a work, out of the numbers a site has. Whole numbers that are missing in between, before the first and up to `last` are
 * there as not here; a half chapter is only known where a site has it.
 */
export function chaptersOf(has: readonly Span[], { first = 1, last = -Infinity }: { first?: number; last?: number } = {}): NumberedChapter[] {
  const here = new Set<number>()
  for (const span of has) {
    if (typeof span === 'number') { here.add(span); continue }
    for (let n = span[0]; n <= span[1] && here.size < MOST; n++) here.add(n)
    here.add(span[1])
  }
  const own = [...here].filter(Number.isFinite).sort((a, b) => a - b), all = new Set(own)
  const from = Math.ceil(Math.min(first, own[0] ?? first)), fill = (to: number, most: number): void => { if (to - from < most) for (let n = from; n <= to; n++) all.add(n) }
  fill(own.at(-1) ?? -Infinity, MOST_MISSING + own.length * 4)
  fill(last, MOST)
  return [...all].sort((a, b) => a - b).map((number) => ({ number, name: String(number), here: here.has(number) }))
}
/** Where a chapter stands among them, by its number: at it, or behind the last one before it. Null = before all of them. */
export function placeAt(chapters: readonly NumberedChapter[], number: number, inside?: number): RulerPlace | null {
  const index = chapters.findLastIndex((chapter) => chapter.number <= number)
  return index < 0 ? null : { index, ...(chapters[index].number === number && inside !== undefined ? { inside } : {}) }
}

/** What is here, in words: "All 327", "127 to 291", "Only 242". */
export function hereWords(chapters: readonly RulerChapter[]): string {
  const first = chapters.findIndex(({ here }) => here), last = chapters.findLastIndex(({ here }) => here)
  if (first < 0) return 'None'
  if (first === last) return `Only ${chapters[first].name}`
  return first === 0 && last === chapters.length - 1 && !missingIn(chapters).length ? `All ${chapters.length}` : `${chapters[first].name} to ${chapters[last].name}`
}
/** What is missing between the first and the last one that is here: "16 is missing", "12 are missing". */
export function missingWords(chapters: readonly RulerChapter[]): string | null {
  const missing = missingIn(chapters)
  return missing.length ? (missing.length === 1 ? `${missing[0].name} is missing` : `${missing.length} are missing`) : null
}
const missingIn = (chapters: readonly RulerChapter[]): RulerChapter[] =>
  chapters.slice(Math.max(0, chapters.findIndex(({ here }) => here)), chapters.findLastIndex(({ here }) => here) + 1).filter(({ here }) => !here)

/* ---------- strokes ---------- */

/** Strokes, from one up to another. */
export interface Piece { from: number; to: number }
export interface Strokes {
  count: number
  /** Nothing is here. */
  gone: Piece[]
  /** Only a part of these chapters is here: how much of it, in quarters. */
  holes: (Piece & { share: number })[]
  /** All of them are here. */
  here: Piece[]
  /** Not read yet. */
  ahead: Piece[]
  /** Here, but they cannot be opened now. */
  waits: Piece[]
  /** The red line stands before this stroke. */
  place: number | null
}

/** The chapters of one stroke, from one up to another. With few chapters several strokes are one of them. */
function chaptersIn(stroke: number, count: number, total: number): [from: number, to: number] {
  if (total <= count) { const own = Math.min(total - 1, Math.floor((stroke + 0.5) * total / count)); return [own, own + 1] }
  const edge = (at: number): number => Math.ceil(at * total / count - 0.5)
  return [edge(stroke), edge(stroke + 1)]
}
/** The strokes of one chapter. */
export function strokesIn(index: number, count: number, total: number): Piece {
  if (total > count) { const own = Math.min(count - 1, Math.floor((index + 0.5) * count / total)); return { from: own, to: own + 1 } }
  const edge = (at: number): number => Math.ceil(at * count / total - 0.5)
  return { from: edge(index), to: edge(index + 1) }
}

/** Strokes that say the same stand together. */
function pieces<T>(count: number, of: (stroke: number) => T | null): (Piece & { value: T })[] {
  const all: (Piece & { value: T })[] = []
  for (let stroke = 0; stroke < count; stroke++) {
    const value = of(stroke), last = all.at(-1)
    if (value === null) continue
    if (last?.to === stroke && last.value === value) last.to++
    else all.push({ from: stroke, to: stroke + 1, value })
  }
  return all
}
const plain = (list: Piece[]): Piece[] => list.map(({ from, to }) => ({ from, to }))
const inQuarters = (share: number): number => clamp(0.25, Math.round(share * 4) / 4, 0.75)

/** The red line stands before this stroke. In a chapter that has several of them only those count that were read whole. */
function strokeAt({ index, inside = 1 }: RulerPlace, count: number, total: number): number {
  const part = clamp(0, inside, 1)
  if (total > count) return Math.round(clamp(0, index + part, total) * count / total)
  const { from, to } = strokesIn(index, count, total)
  return from + Math.floor(part * (to - from))
}

export function strokesOf(chapters: readonly RulerChapter[], count: number, place: RulerPlace | null): Strokes {
  const total = chapters.length
  if (!total || count < 1) return { count: Math.max(0, count), gone: [], holes: [], here: [], ahead: [], waits: [], place: null }
  const inside = (stroke: number): RulerChapter[] => chapters.slice(...chaptersIn(stroke, count, total))
  const shares = Array.from({ length: count }, (_, stroke) => { const own = inside(stroke); return own.filter(({ here }) => here).length / own.length })
  /** One long stretch ends in this stroke and another begins: it goes to the one that has more of it. Everything else keeps its hole. */
  const share = (stroke: number): number => {
    const own = shares[stroke]
    if (own === 0 || own === 1) return own
    const [left, right] = [shares[stroke - 1], shares[stroke + 1]], list = inside(stroke)
    const turns = list.filter(({ here }, i) => i > 0 && here !== list[i - 1].here).length
    return turns === 1 && left === Number(list[0].here) && right === Number(list.at(-1)!.here) ? Math.round(own) : own
  }
  const drawn = shares.map((_, stroke) => share(stroke))
  const stands = place && strokeAt(place, count, total)
  const marked = chapters.some(({ read }) => read !== undefined)
  const isAhead = (stroke: number): boolean => {
    if (!drawn[stroke]) return false
    if (!marked) return stands !== null && stroke >= stands
    // The chapter somebody is in is bright up to the red line.
    if (place && total <= count && stroke < stands! && chaptersIn(stroke, count, total)[0] === place.index) return false
    const own = inside(stroke).filter(({ here }) => here)
    return own.filter(({ read }) => read).length * 2 < own.length
  }
  return {
    count,
    gone: plain(pieces(count, (stroke) => (drawn[stroke] === 0 ? true : null))),
    holes: pieces(count, (stroke) => (drawn[stroke] > 0 && drawn[stroke] < 1 ? inQuarters(drawn[stroke]) : null)).map(({ from, to, value }) => ({ from, to, share: value })),
    here: plain(pieces(count, (stroke) => (drawn[stroke] === 1 ? true : null))),
    ahead: plain(pieces(count, (stroke) => (isAhead(stroke) ? true : null))),
    waits: plain(pieces(count, (stroke) => (drawn[stroke] && inside(stroke).every(({ here, waits }) => !here || waits) ? true : null))),
    place: stands
  }
}

/** The chapter at a place of the ruler, 0 at its beginning and 1 at its end. Where a stroke stands for several, one that is here comes first. */
export function chapterAt(chapters: readonly RulerChapter[], count: number, at: number): number {
  const total = chapters.length, [from, to] = chaptersIn(clamp(0, Math.floor(at * count), count - 1), count, total)
  const own = clamp(from, Math.floor(at * total), to - 1)
  if (chapters[own].here) return own
  let best = own
  for (let i = from; i < to; i++) if (chapters[i].here && (best === own || Math.abs(i - own) < Math.abs(best - own))) best = i
  return best
}

/* ---------- flags ---------- */

/** Something that is known of the place behind a chapter, such as that the anime stops there. With a word it is a flag, else a small stroke. */
export interface RulerFlag {
  index: number
  /** Said when one points at it: "The anime stops here, Season 3". */
  says: string
  /** What stands on its cloth. */
  word?: string
  /** A dark cloth. */
  isQuiet?: boolean
}
export interface StandingFlag extends RulerFlag {
  /** The foot of its pole, px. */
  left: number
  /** Its cloth flies to the left. */
  isBack: boolean
}
interface FlagRoom {
  total: number
  count: number
  /** A stroke and the space behind it, px. */
  step: number
  /** The stroke the red line stands before, and from where to where it goes, px from there. */
  place: number | null
  red: readonly [from: number, to: number]
  /** The length of a cloth, px. */
  cloth: number
}
/** A pole is so wide and stands so far before the next stroke, which is in the space between two of them; and so far from the red line, px. */
const POLE = 3, IN_GAP = 2, FROM_RED = 2

/**
 * Where flags stand: in the space behind their chapter, beside the red line where both belong there. A cloth flies on over the next chapters,
 * and back where it would leave the ruler or lie on the red line. Of two that fall into one space the one with a word stands there, else the last.
 */
export function flagsOn(flags: readonly RulerFlag[], { total, count, step, place, red: [from, to], cloth }: FlagRoom): StandingFlag[] {
  if (count < 1) return []
  const standing = new Map<number, StandingFlag>(), line = place === null ? null : place * step
  const isFree = (left: number, right: number): boolean => line === null || right <= line + from || left >= line + to
  for (const flag of flags) {
    if (flag.index < 0 || flag.index >= total) continue
    const stroke = strokeAt({ index: flag.index }, count, total), long = flag.word ? cloth : POLE
    if (standing.get(stroke)?.word && !flag.word) continue
    const left = stroke === place ? line! + to + FROM_RED : stroke * step - IN_GAP, back = stroke === place ? line! + from - FROM_RED - POLE : left
    // To stay on the ruler matters more than the red line, which lies over a cloth.
    const fits = left + long <= count * step, turns = back - long >= 0, isBack = turns && (!fits || (!isFree(left, left + long) && isFree(back - long, back + POLE)))
    standing.set(stroke, { ...flag, left: isBack ? back : left, isBack })
  }
  return [...standing.values()]
}
/** Whoever points at a stroke that stands for several chapters means the one with a flag. */
export function flaggedNear(flags: readonly RulerFlag[], own: number, count: number, total: number): number {
  const stroke = strokesIn(own, count, total).from, all = flags.filter(({ index }) => strokesIn(index, count, total).from === stroke)
  return (all.find(({ word }) => word) ?? all.at(-1))?.index ?? own
}

/* ---------- the numbers under it ---------- */

export interface Mark {
  /** Where it stands, px. */
  at: number
  text: string
  /** Its text begins there, or ends there. */
  side: 'from' | 'to'
  isPlace?: boolean
}
/** A letter of these words is about so wide, and two of them are kept so far apart, px. */
const LETTER = 6.6, APART = 14
/** Volumes are named one by one only where they are at least so wide, else every second, fifth or tenth. */
const ROOMY = 90
/** The words at the red line keep this much from it. */
const BESIDE = 8

/**
 * The numbers under a ruler `wide` px wide: the first chapter, where the reader is, the last one, and where stretches begin and end; or
 * the volumes. What would stand on another one is left out; the reader's place comes first. `end`: what the end says instead of its number.
 */
export function marksOf(chapters: readonly RulerChapter[], wide: number, place: RulerPlace | null, { volumes, end }: { volumes?: readonly RulerVolume[]; end?: string } = {}): Mark[] {
  const total = chapters.length
  if (!total) return []
  // An extra or a notice has no number: it is not what a work ends with.
  const isNumbered = ({ name }: RulerChapter): boolean => /^\d/.test(name), numbered = chapters.findLast(isNumbered)
  const marks: Mark[] = [], at = (index: number): number => index / total * wide, last = (numbered ?? chapters[total - 1]).name
  /** Numbers the words at the place say already. */
  let said: string[] = []
  const boxOf = ({ at: x, text, side }: Mark): [number, number] => { const long = text.length * LETTER; return side === 'from' ? [x, x + long] : [x - long, x] }
  const put = (mark: Mark): boolean => {
    if (!mark.isPlace && (said.includes(mark.text) || (!numbered && !volumes?.length))) return false
    const [from, to] = boxOf(mark)
    if (from < -1 || to > wide + 1 || marks.some((other) => { const [left, right] = boxOf(other); return from < right + APART && to > left - APART })) return false
    marks.push(mark)
    return true
  }
  if (place && !volumes?.length) {
    const x = at(place.index + clamp(0, place.inside ?? 1, 1)), near = (total - place.index - 1) / total < 0.06 && !end
    const own = chapters[place.index], words = isNumbered(own) ? `You are at ${own.name}` : 'You are here', withLast = near && numbered && isNumbered(own), text = withLast && last !== own.name ? `${words} of ${last}` : words
    const before: Mark = { at: x - BESIDE, text, side: 'to', isPlace: true }, behind: Mark = { at: x + BESIDE, text, side: 'from', isPlace: true }
    // On the side of the chapter, or on the other one where there is no room.
    const [one, other] = (place.inside ?? 1) < 0.5 ? [behind, before] : [before, behind]
    if (put(one) || put(other)) said = [own.name, ...(withLast ? [last] : [])]
  }
  const first: Mark = { at: volumes?.length ? at(volumes[0].from) : 0, text: volumes?.length ? (/^\d/.test(volumes[0].name) ? `${volumes[0].isPart ? 'Chapter' : 'Volume'} ${volumes[0].name}` : volumes[0].name) : chapters[0].name, side: 'from' }
  put(first)
  const every = volumes?.length ? [1, 2, 5, 10, 20, 50, 100].find((step) => wide / volumes.length * step >= ROOMY) ?? 200 : 1
  // By their numbers: some may be missing here.
  const named = (volumes ?? []).filter(({ name, isPart }, i) => i && (isPart ? i : Number(name) || i + 1) % every === 0)
  // Where each file is a volume the last one says already where it ends.
  if (total > 1 && (end || named.at(-1)?.name !== last)) put({ at: wide, text: end ?? last, side: 'to' })
  if (volumes?.length) {
    for (const { name, from } of named) put({ at: at(from), text: name, side: 'from' })
  } else {
    const runs = pieces(total, (index) => (chapters[index].here ? (chapters[index].waits ? 'waits' : 'here') : null))
    // The longest stretches first, of what can be opened now: where they begin and end says the most.
    for (const { from, to } of runs.sort((a, b) => Number(a.value === 'waits') - Number(b.value === 'waits') || b.to - b.from - a.to + a.from).slice(0, 12)) {
      const begins = { at: at(from), text: chapters[from].name }
      if (from && !put({ ...begins, side: 'from' }) && !chapters[from].waits) put({ ...begins, side: 'to' })
      // Where what can be opened begins, that is the number to know.
      if (to < total && to - from > 1 && !(chapters[from].waits && chapters[to].here)) put({ at: at(to), text: chapters[to - 1].name, side: 'to' })
    }
  }
  return marks.sort((a, b) => a.at - b.at)
}

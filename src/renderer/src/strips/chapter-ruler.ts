/**
 * Which chapters are here, as strokes: one for each chapter, or for 2, 5, 10 and so on where a work has more than have room. What is
 * missing is only an outline, what was read is bright, and the red stroke is where the reader stands. A single chapter that is missing
 * or here never vanishes, however many there are. Pure, no React.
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

/** Strokes, from one up to another. A broad one can be cut where the reader is. */
export interface Piece { from: number; to: number }
export interface Strokes {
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
  /** The red line stands behind so many strokes. */
  place: number | null
}

/** How a ruler is cut: every stroke is the same number of whole chapters, and only the last one may hold fewer. */
export interface Ruling {
  total: number
  /** So many chapters are one stroke. */
  per: number
  /** So many strokes. They fill the whole width. */
  count: number
  /** A stroke and the gap behind it, and the gap alone, px. */
  step: number
  gap: number
}
/** The numbers of chapters a stroke can stand for. Those above a hundred are only needed for thousands of chapters in a narrow line. */
const PER = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]
/** A stroke and its gap are at least so wide, px. */
const LEAST = 7
/** From here on a stroke is a slice of the picture: the red line stands inside it, where the reader is in the chapter. */
export const BROAD = 40

/** `gaps`: the narrowest and the widest gap, px. It grows with the strokes. */
export function rulingOf(total: number, wide: number, [least, most]: readonly [least: number, most: number]): Ruling {
  if (!total || wide <= 0) return { total, per: 1, count: 0, step: 0, gap: least }
  const room = wide + least, per = PER.find((many) => room / Math.ceil(total / many) >= LEAST) ?? Math.ceil(total * LEAST / room)
  const count = Math.ceil(total / per), gap = clamp(least, room / count / 10, most)
  return { total, per, count, step: (wide + gap) / count, gap }
}
/** The chapters of one stroke, from one up to another. */
export const chaptersIn = (stroke: number, { total, per }: Ruling): [from: number, to: number] => [stroke * per, Math.min(total, (stroke + 1) * per)]
export const strokeOf = (index: number, { per }: Ruling): number => Math.floor(index / per)
/** Where a chapter begins, in strokes. */
export function edgeOf(index: number, ruling: Ruling): number {
  if (index >= ruling.total) return ruling.count
  const stroke = strokeOf(index, ruling), [from, to] = chaptersIn(stroke, ruling)
  return stroke + (index - from) / (to - from)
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

/** Where the red line stands, in strokes: inside a broad one, else in a gap. A chapter that was only begun does not count as read there. */
function standsAt({ index, inside = 1 }: RulerPlace, ruling: Ruling): number {
  const part = clamp(0, inside, 1), from = edgeOf(index, ruling), at = part === 1 ? edgeOf(index + 1, ruling) : from + part * (edgeOf(index + 1, ruling) - from)
  return ruling.step >= BROAD ? at : ruling.per === 1 ? Math.floor(at) : Math.round(at)
}
/** The same without what lies between two places. */
const without = (list: Piece[], from: number, to: number): Piece[] =>
  to <= from ? list : list.flatMap((piece) => [{ from: piece.from, to: Math.min(piece.to, from) }, { from: Math.max(piece.from, to), to: piece.to }].filter((rest) => rest.to > rest.from))

export function strokesOf(chapters: readonly RulerChapter[], ruling: Ruling, place: RulerPlace | null): Strokes {
  const { count } = ruling
  if (!count) return { gone: [], holes: [], here: [], ahead: [], waits: [], place: null }
  const inside = (stroke: number): RulerChapter[] => chapters.slice(...chaptersIn(stroke, ruling))
  const shares = Array.from({ length: count }, (_, stroke) => { const own = inside(stroke); return own.filter(({ here }) => here).length / own.length })
  /** One long stretch ends in this stroke and another begins: it goes to the one that has more of it. Everything else keeps its hole, also a short one across two strokes. */
  const share = (stroke: number): number => {
    const own = shares[stroke]
    if (own === 0 || own === 1) return own
    const [left, right] = [Math.round(shares[stroke - 1]), Math.round(shares[stroke + 1])], list = inside(stroke)
    const turns = list.filter(({ here }, i) => i > 0 && here !== list[i - 1].here).length
    return turns === 1 && left === Number(list[0].here) && right === Number(list.at(-1)!.here) ? Math.round(own) : own
  }
  const drawn = shares.map((_, stroke) => share(stroke))
  const stands = place && standsAt(place, ruling), own = place && strokeOf(place.index, ruling)
  const marked = chapters.some(({ read }) => read !== undefined)
  const isAhead = (stroke: number): boolean => {
    if (!drawn[stroke]) return false
    if (!marked) return stands !== null && stroke + 1 > stands
    // What the reader is in is bright up to the red line.
    if (stroke === own && stroke + 1 <= stands!) return false
    const here = inside(stroke).filter((chapter) => chapter.here)
    return here.filter(({ read }) => read).length * 2 <= here.length
  }
  const ahead = plain(pieces(count, (stroke) => (isAhead(stroke) ? true : null)))
  return {
    gone: plain(pieces(count, (stroke) => (drawn[stroke] === 0 ? true : null))),
    holes: pieces(count, (stroke) => (drawn[stroke] > 0 && drawn[stroke] < 1 ? inQuarters(drawn[stroke]) : null)).map(({ from, to, value }) => ({ from, to, share: value })),
    here: plain(pieces(count, (stroke) => (drawn[stroke] === 1 ? true : null))),
    ahead: own === null ? ahead : without(ahead, own, stands!),
    waits: plain(pieces(count, (stroke) => (drawn[stroke] && inside(stroke).every(({ here, waits }) => !here || waits) ? true : null))),
    place: stands
  }
}

/** The stroke at a place of the ruler, 0 at its beginning and 1 at its end. */
export const strokeAt = (at: number, { count }: Ruling): number => clamp(0, Math.floor(at * count), count - 1)
/** Where a press on a stroke leads: to its first chapter that is here, or to the first one that was not read where others of it were. */
export function chapterOf(chapters: readonly RulerChapter[], stroke: number, ruling: Ruling, place: RulerPlace | null): number {
  const [from, to] = chaptersIn(stroke, ruling), here = Array.from({ length: to - from }, (_, i) => from + i).filter((index) => chapters[index].here)
  const isRead = (index: number): boolean => chapters[index].read ?? (!!place && index < place.index + Number((place.inside ?? 1) >= 1))
  const unread = here.filter((index) => !isRead(index))
  return unread[0] ?? here[0] ?? from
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
  /** Where the red line stands, in strokes, and how wide it is, px. */
  place: number | null
  red: number
  /** The length of a cloth, px. */
  cloth: number
}
/** A pole is so wide, and stands so far from the red line, px. */
const POLE = 3, FROM_RED = 2
/** What belongs behind so many strokes stands in the middle of the gap there. `wide`: its own width, px. */
export const inGap = (strokes: number, { step, gap }: Ruling, wide: number): number => strokes * step - (gap + wide) / 2

/**
 * Where flags stand: in the space behind their chapter, beside the red line where both belong there. A cloth flies on over the next chapters,
 * and back where it would leave the ruler or lie on the red line. Of two that fall into one space the one with a word stands there, else the last.
 */
export function flagsOn(flags: readonly RulerFlag[], ruling: Ruling, { place, red, cloth }: FlagRoom): StandingFlag[] {
  const { total, count, step } = ruling
  if (!count) return []
  const standing = new Map<number, StandingFlag>(), line = place === null ? null : inGap(place, ruling, red)
  const isFree = (left: number, right: number): boolean => line === null || right <= line || left >= line + red
  for (const flag of flags) {
    if (flag.index < 0 || flag.index >= total) continue
    const edge = Math.round(edgeOf(flag.index + 1, ruling)), long = flag.word ? cloth : POLE, own = inGap(edge, ruling, POLE)
    if (standing.get(edge)?.word && !flag.word) continue
    const isBeside = !isFree(own, own + POLE), before = isBeside ? line! - FROM_RED - POLE : own, behind = isBeside && edge >= place! ? line! + red + FROM_RED : before
    // To stay on the ruler matters more than the red line, which lies over a cloth.
    const fits = behind + long <= count * step, turns = before + POLE - long >= 0, isBack = turns && (!fits || (!isFree(behind, behind + long) && isFree(before + POLE - long, before + POLE)))
    standing.set(edge, { ...flag, left: isBack ? before : behind, isBack })
  }
  return [...standing.values()]
}
/** Whoever points at a stroke that has a flag means the chapter of the flag. */
export function flaggedIn(flags: readonly RulerFlag[], stroke: number, ruling: Ruling): number | null {
  const all = flags.filter(({ index }) => strokeOf(index, ruling) === stroke)
  return (all.find(({ word }) => word) ?? all.at(-1))?.index ?? null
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
 * The numbers under a ruler: the first chapter, where the reader is, the last one, and where stretches begin and end; or
 * the volumes. What would stand on another one is left out; the reader's place comes first. `end`: what the end says instead of its number.
 */
export function marksOf(chapters: readonly RulerChapter[], ruling: Ruling, place: RulerPlace | null, { volumes, end }: { volumes?: readonly RulerVolume[]; end?: string } = {}): Mark[] {
  const { total, count, step, gap } = ruling, wide = count * step - gap
  if (!count) return []
  // An extra or a notice has no number: it is not what a work ends with.
  const isNumbered = ({ name }: RulerChapter): boolean => /^\d/.test(name), numbered = chapters.findLast(isNumbered)
  const marks: Mark[] = [], at = (index: number): number => edgeOf(index, ruling) * step, last = (numbered ?? chapters[total - 1]).name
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
    const x = standsAt(place, ruling) * step, near = (total - place.index - 1) / total < 0.06 && !end
    const own = chapters[place.index], words = isNumbered(own) ? `You are at ${own.name}` : 'You are here', withLast = near && numbered && isNumbered(own), text = withLast && last !== own.name ? `${words} of ${last}` : words
    const before: Mark = { at: x - BESIDE, text, side: 'to', isPlace: true }, behind: Mark = { at: x + BESIDE, text, side: 'from', isPlace: true }
    // On the side of the chapter, or on the other one where there is no room.
    const [one, other] = (place.inside ?? 1) < 0.5 ? [behind, before] : [before, behind]
    if (put(one) || put(other)) said = [own.name, ...(withLast ? [last] : [])]
  }
  const first: Mark = { at: volumes?.length ? at(volumes[0].from) : 0, text: volumes?.length ? (/^\d/.test(volumes[0].name) ? `${volumes[0].isPart ? 'Chapter' : 'Volume'} ${volumes[0].name}` : volumes[0].name) : chapters[0].name, side: 'from' }
  put(first)
  const every = volumes?.length ? [1, 2, 5, 10, 20, 50, 100].find((many) => wide / volumes.length * many >= ROOMY) ?? 200 : 1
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

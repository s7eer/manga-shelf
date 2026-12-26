/**
 * The chapters of a work on a site in one line, as they are read, with the ones its site does not have in between. The ruler
 * draws this line and the list walks along it, so a place in one is the same place in the other. Pure, no React.
 */
import { PROLOGUE } from '../../../shared/chapter-name'
import { nextUp, pageWords, partRead, type NextUp } from '../../../shared/next-up'
import type { SourceChapter } from '../../../shared/sources'
import { strayNumbers } from '../../../shared/stray-numbers'
import type { Progress, Series } from '../../../shared/types'
import { chapterPageCount } from '../../../shared/variants'
import { shortNumber } from '../home/day-page'
import { chaptersOf, hereWords, type NumberedChapter, type RulerChapter, type RulerPlace, type Span } from '../strips/chapter-ruler'

export interface LineChapter extends RulerChapter {
  /** Null for one that has only a name. */
  number: number | null
  /** What the site has; null = it does not have this one. */
  chapter: SourceChapter | null
}

/** More whole numbers than this between two chapters are no gap: they are dates, or the site counts in another way. */
const MOST_MISSING = 3000

/** "289", "10.5", "0A"; one without a number says only what it is, its name can tell too much. */
function nameOf({ url, title, number }: SourceChapter): string {
  return shortNumber({ file: url, label: title.trim(), number: number ?? Number.NaN }) ?? (PROLOGUE.test(title) ? 'Prologue' : 'Extra')
}

/** Do the numbers go up all along? Where a site counts anew in every season, nothing is known to be missing. */
export function countsUp(ascending: readonly Pick<SourceChapter, 'number'>[]): boolean {
  let last = Number.NEGATIVE_INFINITY, numbers = 0
  return ascending.every(({ number }) => number === null || (numbers++, number >= last && ((last = number), true))) && numbers > 0
}

/** A chapter that is there in pieces (21.1, 21.2) is not missing. With 10.5 alone the 10 is. */
const isThere = (number: number): boolean => number % 1 < 0.45

export interface LineFacts {
  /** The last chapter anywhere. */
  last?: number
  /** Addresses of the chapters that were read. */
  read?: ReadonlySet<string>
  /** Can it be opened now? Its site may be silent, or sell it. */
  opens?(chapter: SourceChapter): boolean
}

/** `ascending`: the chapters of the site, the oldest first. */
export function lineOf(ascending: readonly SourceChapter[], { last = 0, read, opens }: LineFacts = {}): LineChapter[] {
  const strays = strayNumbers(ascending)
  const own = ascending.map((chapter): LineChapter => ({
    name: nameOf(chapter), number: strays.has(chapter) ? null : chapter.number, chapter, here: true,
    ...(read?.has(chapter.url) ? { read: true } : {}), ...(opens && !opens(chapter) ? { waits: true } : {})
  }))
  if (!countsUp(own)) return own
  const numbers = own.flatMap(({ number }) => (number === null ? [] : [number])), have = new Set(numbers.filter(isThere).map(Math.floor))
  const end = Math.floor(Math.max(numbers.at(-1)!, last)), missing = end - [...have].filter((number) => number > 0).length
  if (missing <= 0 || missing > MOST_MISSING + own.length * 4) return own
  const line: LineChapter[] = []
  let next = 1
  const fill = (to: number): void => { for (; next < to; next++) if (!have.has(next)) line.push({ name: String(next), number: next, chapter: null, here: false }) }
  for (const entry of own) {
    if (entry.number !== null) fill(Math.ceil(entry.number))
    line.push(entry)
  }
  fill(end + 1)
  return line
}

/* ---------- where somebody is ---------- */

/** A work as the page needs it: the library's own, or how it would be if it were read on this site. */
export interface Reader {
  series: Pick<Series, 'chapters' | 'away' | 'title'>
  progress: Progress | undefined
  /** Keys of the chapters that were read to the end. */
  read: ReadonlySet<string>
}
export interface Standing {
  next: NextUp
  /** The place in the line; null before anything was read. */
  place: RulerPlace | null
  /** "Page 2 of 19", in a chapter that was begun. */
  inside: string | null
}

export function standingOf({ series, progress, read }: Reader, line: readonly LineChapter[]): Standing | null {
  const next = nextUp(series, progress, read)
  if (!next) return null
  const indexOf = (file: string | undefined): number => line.findIndex(({ chapter }) => chapter !== null && chapter.url === file)
  const at = indexOf(next.chapter.file)
  if (next.step === 'start' || at < 0) return { next, place: null, inside: null }
  if (next.step === 'done') return { next, place: { index: at }, inside: null }
  if (next.step === 'resume') {
    const pages = chapterPageCount(next.chapter, next.variant)
    return { next, place: { index: at, inside: partRead(next, pages) }, inside: pageWords(next) }
  }
  // Behind the chapter that was read last; an extra that was skipped lies between it and the next one.
  const left = indexOf(series.chapters.find(({ key }) => key === progress?.chapterKey)?.file)
  const index = left >= 0 && left < at ? left : at - 1
  return { next, place: index < 0 ? null : { index }, inside: null }
}

/**
 * On the page of another site than the one it is read on: the place there may be in a chapter this one does not have. Then it
 * stands where its number would be. `number`: of the chapter that is read there.
 */
export function standingFrom(reader: Reader, line: readonly LineChapter[], number: number): Standing | null {
  const standing = standingOf(reader, line), key = reader.progress?.chapterKey
  if (!standing || standing.next.step === 'start' || !Number.isFinite(number) || reader.series.chapters.some((chapter) => chapter.key === key)) return standing
  const index = line.findLastIndex((entry) => entry.number !== null && entry.number <= number)
  return { ...standing, place: index < 0 ? null : { index } }
}

/** For the ruler: what lies before the place counts as read. Whoever is at 289 has read the others somewhere. */
export const readUpTo = (line: readonly LineChapter[], place: RulerPlace | null): readonly LineChapter[] =>
  (place ? line.map((entry, index) => (entry.here && !entry.read && (index < place.index || (index === place.index && (place.inside ?? 1) >= 1)) ? { ...entry, read: true } : entry.here && !entry.read ? { ...entry, read: false } : entry)) : line)

/* ---------- what a site has, in a few numbers ---------- */

/** Chapters that stand between others are named one by one, but not without end. */
const MOST_HALVES = 60

/** [[1, 15], [17, 291], 10.5]: short enough to be kept. Null where the site counts anew in every season. */
export function spansOf(ascending: readonly SourceChapter[]): Span[] | null {
  const strays = strayNumbers(ascending), numbers = ascending.filter((chapter) => !strays.has(chapter) && chapter.number !== null)
  if (!countsUp(numbers)) return null
  const spans: [number, number][] = [], halves: number[] = []
  for (const { number } of numbers) {
    if (!Number.isInteger(number)) { if (halves.length < MOST_HALVES) halves.push(number!); continue }
    const last = spans.at(-1)
    if (last && number! <= last[1] + 1) last[1] = number!
    else spans.push([number!, number!])
  }
  return [...spans, ...halves]
}

/**
 * Its chapters on the line of the whole work, which ends at `last`. From 1 on and by whole numbers: every site counts a prologue and the
 * extras in its own way, and the strokes of all sites stand below each other.
 */
export function chaptersThere(has: readonly Span[], last: number): NumberedChapter[] {
  const all = chaptersOf(has, { last }).filter(({ number }) => number <= Math.max(last, 1)), whole = all.filter(({ number }) => Number.isInteger(number) && number > 0)
  return whole.some(({ here }) => here) ? whole : all
}
/** That in words: "All 386", "127 to 291", "Only 242". */
export function siteWords(chapters: readonly NumberedChapter[]): string {
  const words = hereWords(chapters)
  return words.startsWith('All') ? `All ${chapters.at(-1)!.name}` : words
}

/** The number of the last chapter it has. */
export const lastOf = (has: readonly Span[]): number => has.reduce<number>((top, span) => Math.max(top, typeof span === 'number' ? span : span[1]), 0)
export const hasNumber = (has: readonly Span[], number: number): boolean => has.some((span) => (typeof span === 'number' ? span === number : number >= span[0] && number <= span[1] && Number.isInteger(number)))

/** So much further on may one site be alone: it had the new chapters first. */
const AHEAD_ALONE = 3
/** Nearly every chapter up to its last one, and nearly as many chapters as another site. */
const WHOLE = 0.9, AS_MANY = 0.96
/**
 * The last chapter of the work, out of the last one of each site and how many it has. A site that goes on where the others stopped has
 * more chapters than they do. One that only counts in another way (every half chapter as one of its own) has as many: it is not believed.
 */
export function lastAnywhere(sites: readonly { last: number; count: number }[]): number {
  const all = [...sites].sort((a, b) => b.last - a.last)
  return all.find((site) => {
    const isAlone = all.every((other) => other === site || Math.abs(other.last - site.last) > AHEAD_ALONE)
    return !isAlone || site.count < site.last * WHOLE || !all.some((other) => other.last < site.last && other.count >= site.count * AS_MANY)
  })?.last ?? 0
}

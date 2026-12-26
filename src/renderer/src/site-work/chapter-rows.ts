/**
 * What the list of chapters shows: a few around the place of the reader, or around one that was asked for, or all of them; and
 * the words over it. A stretch that the site lacks is one row, wherever it stands. Pure, no React.
 */
import { releaseTime } from '../../../shared/release-time'
import type { SourceChapter } from '../../../shared/sources'
import type { AnimeMark, AnimeMarks } from '../anime/anime-marks'
import { daysAgo } from '../home/day-page'
import { fold } from '../novel/search'
import { chapterName } from '../reader/chapter-name'
import type { LineChapter, Standing } from './chapter-line'

export interface ChapterRow {
  kind: 'chapter'
  /** Its place in the line. */
  index: number
  chapter: SourceChapter
  /** In large digits: "289". Null = its name stands there. */
  number: string | null
  /** What it is called besides that. */
  name: string | null
  isRead: boolean
  /** Reading goes on here. */
  isNext: boolean
  /** Its name can tell too much: it is covered until somebody points at it. */
  isCovered: boolean
}
/** Chapters the site does not have, from one place in the line to another. */
export interface GapRow { kind: 'gap'; index: number; to: number; first: string; last: string }
/** The red line. */
export interface PlaceRow { kind: 'place' }
export interface VolumeRow { kind: 'volume'; name: string; index: number; first: string; last: string }
/** The anime, or a season of it, ends with the chapter before. */
export interface AnimeRow { kind: 'anime'; mark: AnimeMark }
export type ListRow = ChapterRow | GapRow | PlaceRow | VolumeRow | AnimeRow

/** Of a work that nobody opened, or with the place of its reader. */
export interface ListFacts {
  line: readonly LineChapter[]
  standing: Standing | null
  /** The place is one on another site: the red line says so. */
  isElsewhere?: boolean
  /** Where the anime stops, by the addresses of the chapters. */
  anime?: AnimeMarks
}

/** So many that were read stand before the place, and so many behind it when there are too many to show all of them. */
const BEFORE = 3, AFTER = 7, ALL_AHEAD = 12
/** The beginning of a work nobody opened. Their names say no more than its first pages do. */
const FIRST = 8
/** A list that is no longer than this is shown whole. */
const SHORT = 14
const isOwn = ({ chapter }: LineChapter): boolean => chapter !== null

/** The next chapter to read, by its place in the line; -1 before anything was read. */
export function nextIndexOf({ line, standing }: ListFacts): number {
  return standing && standing.next.step !== 'start' ? line.findIndex(({ chapter }) => chapter !== null && chapter.url === standing.next.chapter.file) : -1
}

/** Inside the first chapter that can be read here: "You are at the beginning". */
const isAtBeginning = ({ line, standing }: ListFacts, next: number): boolean => standing?.next.step === 'resume' && !line.slice(0, next).some(isOwn)

function chapterRow({ line, standing }: ListFacts, index: number, next: number, own: number): ChapterRow {
  const { chapter, name, read } = line[index], numbered = chapter!.number !== null
  const isNext = index === next && standing!.next.step !== 'done', said = numbered ? chapterName(chapter!, `Chapter ${chapter!.number}`) : chapter!.title.trim()
  const ahead = next >= 0 ? index > next && standing!.next.step !== 'done' : own >= FIRST
  return { kind: 'chapter', index, chapter: chapter!, number: numbered ? name : null, name: said, isRead: read === true && !isNext, isNext, isCovered: ahead && read !== true && said !== null }
}

/** The rows from one place in the line up to another. */
function rowsOf(facts: ListFacts, from: number, to: number, withVolumes = false): ListRow[] {
  const { line, standing } = facts, next = nextIndexOf(facts), rows: ListRow[] = []
  // Inside a chapter that was begun the line stands over it, else behind the one that was read last. At the beginning the heading says it.
  const place = !standing?.place || (isAtBeginning(facts, next) && !facts.isElsewhere) ? -1 : standing.next.step === 'resume' ? standing.place.index : standing.place.index + 1
  let own = line.slice(0, from).filter(isOwn).length, volume: string | undefined
  for (let index = from; index < to; index++) {
    if (index === place) rows.push({ kind: 'place' })
    if (!isOwn(line[index])) {
      const last = rows.at(-1)
      if (last?.kind === 'gap' && last.to === index) { last.to++; last.last = line[index].name } else rows.push({ kind: 'gap', index, to: index + 1, first: line[index].name, last: line[index].name })
      continue
    }
    const { chapter } = line[index]
    if (withVolumes && chapter!.volume && chapter!.volume !== volume) {
      volume = chapter!.volume
      const end = line.findLastIndex((entry) => entry.chapter?.volume === volume)
      rows.push({ kind: 'volume', name: volume, index, first: line[index].name, last: line[end].name })
    }
    rows.push(chapterRow(facts, index, next, own++))
    const mark = facts.anime?.get(chapter!.url)
    if (mark) rows.push({ kind: 'anime', mark })
  }
  if (place === to && to === line.length) rows.push({ kind: 'place' })
  return rows
}

export interface ListView {
  rows: ListRow[]
  /** Chapters the site has that are not shown. */
  hidden: { before: number; after: number }
}

/** So many of the site's own chapters from here on, and where that ends. A gap at the very end belongs to the last one. */
function walk(line: readonly LineChapter[], from: number, step: 1 | -1, most: number): number {
  let at = from, left = most
  while (at >= 0 && at < line.length && left > 0) { if (isOwn(line[at])) left--; at += step }
  const edge = step > 0 ? line.slice(at) : line.slice(0, at + 1)
  return edge.every((entry) => !isOwn(entry)) ? (step > 0 ? line.length : -1) : at
}

/** A few chapters: around `center` when somebody asked for one, else from `first` on, else around the place, else the beginning. */
export function rowsAround(facts: ListFacts, center: number | null, first = -1): ListView {
  const { line, standing } = facts, next = nextIndexOf(facts)
  let from: number, to: number
  if (center !== null) {
    // Of a gap the whole of it is one row.
    let [start, end] = [center, center + 1]
    if (!isOwn(line[center])) { while (start > 0 && !isOwn(line[start - 1])) start--; while (end < line.length && !isOwn(line[end])) end++ }
    from = walk(line, start - 1, -1, BEFORE) + 1
    to = walk(line, end, 1, AFTER - 1)
  } else if (first >= 0) {
    from = first
    to = walk(line, first, 1, ALL_AHEAD)
  } else if (line.filter(isOwn).length <= SHORT) {
    from = 0
    to = line.length
  } else if (next >= 0) {
    const ahead = line.slice(next).filter(isOwn).length
    from = walk(line, next - 1, -1, standing!.next.step === 'done' ? BEFORE - 1 : BEFORE) + 1
    to = walk(line, next, 1, ahead > ALL_AHEAD ? AFTER : ALL_AHEAD)
  } else {
    from = 0
    to = walk(line, 0, 1, FIRST)
  }
  // One or two that are left are no reason for a button.
  const count = (list: readonly LineChapter[]): number => list.filter(isOwn).length
  if (count(line.slice(to)) <= 1) to = line.length
  return { rows: rowsOf(facts, from, to), hidden: { before: count(line.slice(0, from)), after: count(line.slice(to)) } }
}

/** Every chapter, by the volumes the site names. */
export const allRows = (facts: ListFacts, newestFirst = false): ListRow[] => {
  const rows = rowsOf(facts, 0, facts.line.length, true)
  if (!newestFirst) return rows
  // Turned round, a volume still stands over its chapters.
  const turned: ListRow[] = []
  let volume: VolumeRow | null = null, block: ListRow[] = []
  const put = (): void => { turned.unshift(...(volume ? [volume] : []), ...block.reverse()); block = [] }
  for (const row of rows) if (row.kind === 'volume') { put(); volume = row } else block.push(row)
  put()
  return turned
}

/* ---------- looking for one ---------- */

const MOST_FOUND = 60
const VOLUME = /^(?:v|vol|vols|volume|volumes|المجلد|مجلد|الجزء|جزء)\.?\s*(\d+)$/i

/** What was typed: a number, a volume, or a part of a name. The very number comes first. */
export function rowsFound(facts: ListFacts, typed: string): ListRow[] {
  const query = typed.trim(), wanted = fold(query), rows = allRows(facts), volume = VOLUME.exec(query)?.[1]
  if (!wanted) return []
  if (volume) return rows.filter((row) => row.kind === 'volume' && /\d+/.exec(row.name)?.[0] === volume)
  const chapters = rows.filter((row): row is ChapterRow => row.kind === 'chapter')
  if (/^[\d.]+$/.test(wanted)) {
    const exact = rows.filter((row) => (row.kind === 'chapter' ? row.number === wanted : row.kind === 'gap' && Number(row.first) <= Number(wanted) && Number(row.last) >= Number(wanted)))
    return [...exact, ...chapters.filter(({ number }) => number !== null && number !== wanted && number.startsWith(wanted))].slice(0, MOST_FOUND)
  }
  return [...rows.filter((row) => row.kind === 'volume' && fold(row.name).includes(wanted)), ...chapters.filter(({ name }) => name !== null && fold(name).includes(wanted))].slice(0, MOST_FOUND)
}

/* ---------- the words ---------- */

const MONTHS = { day: 'numeric', month: 'short' } as const
/** So long ago the same day of another year could be meant. */
const LONG_AGO = 330
const dated = (time: number, options: Intl.DateTimeFormatOptions): string => new Date(time).toLocaleDateString('en-GB', options)

/** "Today", "Yesterday", "3 days ago", "9 Dec", "21 Nov 2024"; what the site says where nobody can read it. */
export function dayOfChapter({ dateText }: Pick<SourceChapter, 'dateText'>, now: number): string {
  const time = releaseTime(dateText, now)
  if (time === null) return dateText?.trim() ?? ''
  const days = daysAgo(time, now)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? `${days} days ago` : dated(time, { ...MONTHS, ...(days >= LONG_AGO ? { year: 'numeric' } : {}) })
}
function cameWhen(time: number, now: number): string {
  const days = daysAgo(time, now)
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 7 ? `${days} days ago` : days < LONG_AGO ? `on ${dated(time, MONTHS)}` : `in ${dated(time, { month: 'short', year: 'numeric' })}`
}

export interface HeadingFacts extends ListFacts {
  /** Addresses that opened since they were told, for sites without dates. */
  news: ReadonlySet<string>
  /** When the reader was there last. */
  readAt: number
  now: number
}
export interface Heading { title: string; small: string | null }

/** "2 new for you", with "291 came 2 days ago" beside it. A chapter that is locked is no news, nor is one nobody dates. */
export function headingOf(facts: HeadingFacts): Heading {
  const { line, standing, news, readAt, now } = facts
  const own = line.filter(isOwn), open = own.filter(({ chapter }) => !chapter!.locked)
  if (!own.length) return { title: 'No chapters yet', small: null }
  const newest = open.findLast(({ number }) => number !== null), time = newest ? releaseTime(newest.chapter!.dateText, now) : null
  const came = newest && time !== null ? `${newest.name} came ${cameWhen(time, now)}` : null
  if (!standing || standing.next.step === 'start') return { title: `${own.length} chapter${own.length === 1 ? '' : 's'}`, small: came }
  const { next: { step, chapter: at }, inside } = standing, here = line.findIndex(({ chapter }) => chapter !== null && chapter.url === at.file)
  if (isAtBeginning(facts, here)) return { title: 'You are at the beginning', small: [line[here] && (/^\d/.test(line[here].name) ? `Chapter ${line[here].name}` : line[here].name), inside?.replace(/^Page/, 'page')].filter(Boolean).join(', ') }
  const ahead = step === 'done' ? [] : line.slice(step === 'resume' ? here + 1 : here).filter((entry) => isOwn(entry) && !entry.chapter!.locked && entry.read !== true)
  if (!ahead.length) return { title: step === 'resume' ? 'You are at the newest' : 'All read', small: came }
  const isFresh = ({ chapter }: LineChapter): boolean => { const out = releaseTime(chapter!.dateText, now); return out === null ? news.has(chapter!.url) : daysAgo(out, now) <= daysAgo(readAt, now) }
  return { title: `${ahead.length} ${ahead.every(isFresh) ? 'new for you' : 'ahead of you'}`, small: came }
}

/**
 * What is no part of a novel's count, put where it came out: sites list a notice
 * numbered 3000, or an extra without a number, above every chapter there will be.
 * Only for novels, whose chapters come out in their order. A comic can have its last
 * chapter years before the ones in between, and that one stays at the end.
 */
import { PROLOGUE } from '../../shared/chapter-name'
import { countsAnew, orderChapters, seasonOf } from '../../shared/chapter-order'
import { releaseTime } from '../../shared/release-time'
import type { SourceChapter } from '../../shared/sources'
import { strayNumbers } from '../../shared/stray-numbers'

/** Where to put what is older than the whole work: behind all chapters, or after the first one. */
type Oldest = 'end' | 'start'

/**
 * Chapters with these among them, newest first: each right after the chapter that
 * was the newest one then. One without a day stays behind the others.
 */
export function inPlace(ordered: readonly SourceChapter[], extras: readonly SourceChapter[], oldest: Oldest): SourceChapter[] {
  const list = [...ordered]
  const time = (chapter: SourceChapter): number => releaseTime(chapter.dateText) ?? 0
  for (const extra of [...extras].sort((a, b) => time(a) - time(b))) {
    const at = list.findIndex((chapter) => time(chapter) <= time(extra))
    list.splice(at >= 0 ? at : oldest === 'end' || !time(extra) ? 0 : list.length - 1, 0, extra)
  }
  return list
}

/**
 * A novel's list, newest first, without numbers that are none (see stray-numbers.ts). A notice from before the first
 * chapter (its translator put everything up anew) is met after that one: at the end it would follow every new chapter.
 */
export function withStraysInPlace(chapters: SourceChapter[]): SourceChapter[] {
  const strays = strayNumbers(chapters)
  if (!strays.size) return chapters
  return inPlace(chapters.filter((chapter) => !strays.has(chapter)), [...strays].map((chapter) => ({ ...chapter, number: null })), 'start')
}

/**
 * Some sites put every chapter without a number behind all others. They are read where they came out. One that seems older than
 * the whole work was put up with others, years ago: it stays behind them, because before the first chapter it would tell what
 * is to come. Only a prologue says itself where it belongs.
 */
export function withSpecialsInPlace(chapters: SourceChapter[]): SourceChapter[] {
  const specials = chapters.filter(({ number }) => number === null)
  const counted = chapters.filter(({ number }) => number !== null)
  const isBehind = specials.length > 0 && counted.length > 0 && chapters.slice(counted.length).every(({ number }) => number === null)
  if (!isBehind || specials.some(({ dateText }) => releaseTime(dateText) === null)) return chapters
  const first = Math.min(...counted.map(({ dateText }) => releaseTime(dateText) ?? Infinity))
  const older = specials.filter(({ dateText }) => releaseTime(dateText)! < first)
  const begins = older.filter(({ title }) => PROLOGUE.test(title))
  return [...older.filter((chapter) => !begins.includes(chapter)), ...inPlace(counted, specials.filter((chapter) => !older.includes(chapter)), 'end'), ...begins]
}

/**
 * Newest first, like every other site, whatever order a page has them in. What has no number stays beside the chapter it came
 * after. Where numbers begin anew in every season the site's own order counts.
 */
export function newestFirst(chapters: SourceChapter[]): SourceChapter[] {
  if (chapters.filter(({ number }) => number !== null).length <= chapters.length * 0.8) return chapters
  const steps = (list: SourceChapter[]): number[] => { const numbers = list.flatMap(({ number }) => (number === null ? [] : [number])); return numbers.slice(1).map((number, index) => Math.sign(number - numbers[index])) }
  const list = steps(chapters).reduce((sum, step) => sum + step, 0) > 0 ? [...chapters].reverse() : chapters
  const rises = steps(list).filter((step) => step > 0).length
  if (!rises || (countsAnew(list) && rises < new Set(list.map(({ title }) => seasonOf(title))).size)) return list
  let below = -1
  const placed = list.map((chapter, index) => ({ chapter, index, at: -1, isExtra: chapter.number === null })).reverse()
  for (const entry of placed) entry.at = entry.isExtra ? below : (below = entry.chapter.number!)
  return placed.sort((a, b) => b.at - a.at || Number(b.isExtra) - Number(a.isExtra) || a.index - b.index).map(({ chapter }) => chapter)
}

/** The newest chapter of a list. What stands on top can be an extra that is older than the chapters below it. */
export function newestOf(chapters: readonly SourceChapter[]): SourceChapter | undefined {
  const [top] = chapters
  const counted = chapters.find(({ number }) => number !== null)
  return top?.number === null && counted && (releaseTime(top.dateText) ?? 0) < (releaseTime(counted.dateText) ?? 0) ? counted : top
}

/**
 * A novel that counts anew in every volume, newest first: volume by volume, and each name says which one it is. Null for
 * every other list. `listed` stands as the site has it, whichever end it begins with.
 */
export function byVolumes(listed: readonly SourceChapter[]): SourceChapter[] | null {
  if (!listed.some(({ volume }) => volume) || !countsAnew(listed)) return null
  return orderChapters(listed, { novel: true }).map(({ chapter }) => (chapter.volume ? { ...chapter, title: `${chapter.volume} - ${chapter.title}` } : chapter)).reverse()
}

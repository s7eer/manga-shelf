import { isWithin } from './last-read'
import type { Chapter, Library, Series } from './types'

/**
 * Which chapters are "new": the ones that arrived after the work did.
 *
 * A downloader writes a work chapter by chapter, and a folder that is being
 * copied fills slowly. Until 1.9.3 only the chapters that were there in the
 * first second counted as the work, so 90 of 93 were called new. What arrives
 * in a work's own folder on its first day is the work itself.
 */

const FIRST_DAY_MS = 24 * 60 * 60_000

const folderKey = (path: string): string => path.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()

/** Does this chapter lie in the work's own folder? (One without a path of its own always does.) */
const inOwnFolder = (series: Pick<Series, 'rootPath'>, path: string | undefined): boolean =>
  !path || folderKey(path).startsWith(`${folderKey(series.rootPath)}/`)

/** Of the chapters that just arrived in this series, the ones that are news. */
export function newsAmong(series: Pick<Series, 'rootPath' | 'addedAt'>, arrived: readonly Pick<Chapter, 'key' | 'absolutePath'>[], now = Date.now()): string[] {
  const firstDay = isWithin(series.addedAt, FIRST_DAY_MS, now)
  return arrived.filter((chapter) => !(firstDay && inOwnFolder(series, chapter.absolutePath))).map((chapter) => chapter.key)
}

/** How many chapters are new. A mark stays while its chapter's file is away, and counts again when it is back. */
export function newCount({ chapters, newChapters }: Pick<Series, 'chapters' | 'newChapters'>): number {
  if (!newChapters?.length) return 0
  const marked = new Set(newChapters)
  return chapters.filter(({ key }) => marked.has(key)).length
}

/** The series with these marks too, in reading order; those of chapters that are away stand at the end. */
export function withMarks(series: Series, keys: readonly string[]): Series {
  if (!keys.length) return series
  const marked = new Set([...(series.newChapters ?? []), ...keys])
  const here = series.chapters.flatMap(({ key }) => (marked.delete(key) ? [key] : []))
  return { ...series, newChapters: [...here, ...marked] }
}

/** The series with chapters that arrived now and are news. */
export const withNews = (series: Series, keys: readonly string[], now = Date.now()): Series =>
  keys.length ? { ...withMarks(series, keys), chaptersAt: now } : series

/**
 * The series with a fresh list of chapters. Those that were not there before, under any name, are marked
 * when they are news. One that was only away (see away-chapters.ts) is none: a folder whose files are
 * replaced by better ones fills one by one, and called the whole work new.
 */
export function withChapters(series: Series, chapters: Chapter[], now = Date.now()): Series {
  const known = new Set([...series.chapters, ...(series.away ?? [])].flatMap(({ key, file }) => [key, file]))
  const arrived = chapters.filter(({ key, file }) => !known.has(key) && !known.has(file))
  return withNews({ ...series, chapters }, newsAmong(series, arrived, now), now)
}

/** The series without these marks: the chapters were opened, or marked as read. */
export function withoutNews(series: Series, keys: ReadonlySet<string>): Series {
  if (!series.newChapters?.some((key) => keys.has(key))) return series
  const { newChapters, ...rest } = series
  const left = newChapters.filter((key) => !keys.has(key))
  return left.length ? { ...rest, newChapters: left } : rest
}

/** What was read is never new, wherever it comes from. */
export const withoutReadNews = (series: Series, read: readonly string[] = []): Series =>
  series.newChapters && read.length ? withoutNews(series, new Set(read)) : series

/**
 * Marks without `chaptersAt` were made by 1.9.3 or before. They came with the
 * first import when they cover most of the work, or when most of the work
 * arrived in its own folder one by one. Nobody can tell a real one among them.
 */
function fromFirstImport(series: Series): boolean {
  if (series.chaptersAt !== undefined || !series.newChapters) return false
  const oneByOne = series.chapters.filter((chapter) => chapter.absolutePath && inOwnFolder(series, chapter.absolutePath)).length
  return Math.max(series.newChapters.length, oneByOne) * 2 > series.chapters.length
}

/** A library as it was opened, with only honest marks. The same object when nothing has to change. */
export function withHonestNews(library: Library): Library {
  let changed = false
  const series = library.series.map((entry) => {
    if (!entry.newChapters?.length) return entry
    const known = new Set([...entry.chapters, ...(entry.away ?? [])].map(({ key }) => key))
    const empty = fromFirstImport(entry) ? entry.newChapters : entry.newChapters.filter((key) => !known.has(key))
    const next = withoutReadNews(withoutNews(entry, new Set(empty)), library.read[entry.id])
    changed ||= next !== entry
    return next
  })
  return changed ? { ...library, series } : library
}

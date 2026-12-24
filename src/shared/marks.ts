import { withoutNews } from './news'
import type { Chapter, Library, Progress } from './types'

/** Marking chapters as read, or not read, by hand. Pure: the library state applies the result. */

/** A place in another chapter, last read when the old one was. */
const moved = ({ updatedAt }: Progress, chapter: Chapter, page: number): Progress => ({ chapterKey: chapter.key, page, variant: null, updatedAt })

/**
 * The library with these chapters marked. The place moves along when it lies among
 * them: past the last one that is now read, or to the start of the first one that is
 * not. A chapter that is read is no longer new.
 */
export function markChapters(library: Library, seriesId: string, keys: readonly string[], read: boolean): Library {
  const series = library.series.find((entry) => entry.id === seriesId)
  const marked = new Set(keys)
  const chapters = series?.chapters.filter((chapter) => marked.has(chapter.key)) ?? []
  if (!series || !chapters.length) return library

  const old = library.read[seriesId] ?? []
  const known = new Set(old)
  const list = read ? [...old, ...chapters.flatMap(({ key }) => (known.has(key) ? [] : [key]))] : old.filter((key) => !marked.has(key))
  const { [seriesId]: _, ...others } = library.read

  const place = library.progress[seriesId]
  const moves = place && marked.has(place.chapterKey)
  return {
    ...library,
    read: list.length ? { ...others, [seriesId]: list } : others,
    // The end of a chapter nobody opened here is not known: read and at page 1 counts as its end (see next-up.ts).
    ...(moves ? { progress: { ...library.progress, [seriesId]: read ? moved(place, chapters[chapters.length - 1], chapters[chapters.length - 1].pageCount ?? 1) : moved(place, chapters[0], 1) } } : {}),
    ...(read ? { series: library.series.map((entry) => (entry === series ? withoutNews(entry, marked) : entry)) } : {})
  }
}

/** Take marks back: `before` and `after` are the library on either side of them. A page read since then stays. */
export function unmarkChapters(library: Library, seriesId: string, before: Library, after: Library): Library {
  const read = { ...library.read }
  if (before.read[seriesId]) read[seriesId] = before.read[seriesId]
  else delete read[seriesId]
  const news = before.series.find((entry) => entry.id === seriesId)?.newChapters
  return {
    ...library,
    read,
    ...(library.progress[seriesId] === after.progress[seriesId] && before.progress[seriesId]
      ? { progress: { ...library.progress, [seriesId]: before.progress[seriesId] } } : {}),
    series: library.series.map((entry) => (entry.id === seriesId && news ? { ...entry, newChapters: news } : entry))
  }
}

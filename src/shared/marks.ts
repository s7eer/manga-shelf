import { newsAbout, withOpened } from './new-chapters'
import { withMarks, withoutNews, withoutReadNews } from './news'
import type { Library, Progress, Series, Spot } from './types'

/** Marking chapters as read, or not read, by hand. Pure: the library state applies the result. */

/** Places that marks have set, and nobody reading: only these are taken back with them. */
const setByMarks = new WeakSet<Progress>()

/**
 * The library with these chapters marked. The place moves along when it lies among
 * them: past the last one that is now read, or to the start of the first one that is
 * not. So does the other place beside it, for as long as it leads somewhere else. A
 * chapter that is read is no longer new.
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
  // The end of a chapter nobody opened here is not known: read and at page 1 counts as its end (see next-up.ts).
  const edge = read ? chapters[chapters.length - 1] : chapters[0]
  const moved = (spot: Spot): Spot => (marked.has(spot.chapterKey) ? { chapterKey: edge.key, page: read ? edge.pageCount ?? 1 : 1, variant: null } : spot)
  return {
    ...library,
    read: list.length ? { ...others, [seriesId]: list } : others,
    ...(place && [place, place.other].some((spot) => spot && marked.has(spot.chapterKey)) ? { progress: { ...library.progress, [seriesId]: placeAfter(series, place, moved) } } : {}),
    ...(read ? { series: library.series.map((entry) => (entry === series ? withoutNews(entry, marked) : entry)) } : {}),
    ...(read ? { news: withOpened(library.news, newsAbout(library.news, series, chapters)) } : {})
  }
}

/** The place and the other one moved, last read when the old one was. */
function placeAfter({ chapters }: Series, { other, ...place }: Progress, moved: (spot: Spot) => Spot): Progress {
  const at = ({ chapterKey }: Spot): number => chapters.findIndex(({ key }) => key === chapterKey)
  const isAfter = (a: Spot, b: Spot): boolean => (at(a) !== at(b) ? at(a) > at(b) : a.page > b.page)
  const here = moved(place)
  const beside = other && moved(other)
  // One that lies behind stays only when it did before, and no mark was set on it.
  const stays = beside && (isAfter(beside, here) || (beside === other && isAfter(place, other)))
  const next = { ...(here === place ? place : { ...here, updatedAt: place.updatedAt }), ...(stays ? { other: beside } : {}) }
  setByMarks.add(next)
  return next
}

const without = (keys: readonly string[] = [], others: readonly string[] = []): string[] => {
  const out = new Set(others)
  return keys.filter((key) => !out.has(key))
}

/**
 * Take marks back: `before` and `after` are the library on either side of them. Only what they
 * changed goes back. A chapter that was finished or arrived since then stays as it is, and two
 * markings can be taken back in any order.
 */
export function unmarkChapters(library: Library, seriesId: string, before: Library, after: Library): Library {
  if (!library.series.some(({ id }) => id === seriesId)) return library
  const [old, marked, now] = [before, after, library].map((state) => state.read[seriesId] ?? [])
  const left = without(now, without(marked, old))
  const list = [...left, ...without(without(old, marked), left)]
  const { [seriesId]: _, ...others } = library.read
  const [oldNews, news] = [before, after].map((state) => state.series.find((entry) => entry.id === seriesId)?.newChapters)
  const place = before.progress[seriesId]
  const waited = new Set(before.news.flatMap((entry) => (entry.opened ? [] : [entry.url])))
  return {
    ...library,
    news: withOpened(library.news, after.news.flatMap((entry) => (entry.opened && waited.has(entry.url) ? [entry.url] : [])), false),
    read: list.length ? { ...others, [seriesId]: list } : others,
    ...(place && place !== after.progress[seriesId] && setByMarks.has(library.progress[seriesId]) ? { progress: { ...library.progress, [seriesId]: place } } : {}),
    series: library.series.map((entry) => (entry.id === seriesId ? withoutReadNews(withMarks(entry, without(oldNews, news)), list) : entry))
  }
}

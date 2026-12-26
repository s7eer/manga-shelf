/** The reader's own works on the page of sites: those with new chapters, and those they are in the middle of. Pure. */
import { readChapterName } from '../../../shared/chapter-name'
import type { FeedWork } from '../../../shared/feed'
import { kindOf, type WorkKind } from '../../../shared/kinds'
import { currentNews, newsDay, newsTime, type NewChapter } from '../../../shared/new-chapters'
import { nextUp, pageWords, type NextUp } from '../../../shared/next-up'
import type { SourceId } from '../../../shared/sources'
import type { Library, Series } from '../../../shared/types'
import { isOffHome } from '../../../shared/web-series'
import { shortNumber } from '../home/day-page'

export interface OwnNews {
  /** Chapters that were not opened yet, in reading order, and when the newest came. */
  chapters: NewChapter[]
  number: string | null
  time: number
}
export interface OwnWork {
  /** Its page on the site: one work, whether it is followed, read or both. */
  url: string
  sourceId: SourceId
  title: string
  thumbnail: string | null
  kind: WorkKind
  series: Series | null
  /** Where reading goes on, and the number of the chapter it stopped in. */
  next: NextUp | null
  at: string | null
  news: OwnNews | null
}

type Shelf = Pick<Library, 'series' | 'followed' | 'progress' | 'read' | 'news'>
const numberOf = (title: string): string | null => { const { number } = readChapterName(title); return number === null ? null : String(number) }

/** What waits for the reader, by the page of its work. */
function newsByWork(library: Shelf, now: number): Map<string, OwnNews> {
  const works = new Map<string, NewChapter[]>()
  for (const entry of [...currentNews(library)].sort((a, b) => a.seenAt - b.seenAt)) if (!entry.opened && newsDay(entry, now)) works.set(entry.work, [...(works.get(entry.work) ?? []), entry])
  return new Map([...works].map(([url, chapters]) => [url, { chapters, number: numberOf(chapters.at(-1)!.title), time: Math.max(...chapters.map((entry) => newsTime(entry, now))) }]))
}

export interface OwnWorks {
  /** With new chapters, the newest first. */
  fresh: OwnWork[]
  /** Begun and not at the end, the one that was read last first. */
  going: OwnWork[]
  /** One of them by its page, whatever has become of it. */
  of(url: string): OwnWork | null
  /** The chapter the reader is in, of any work on the page: also of one that the library has from files. */
  at(work: Pick<FeedWork, 'places' | 'seriesId'>): string | null
}

/** So many of the works that are being read are looked at: the row has room for a few. */
const MOST_GOING = 8

export function ownWorks(library: Shelf, now: number): OwnWorks {
  const news = newsByWork(library, now)
  const byId = new Map(library.series.map((series) => [series.id, series]))
  const stopOf = (series: Series | null | undefined): string | null => {
    const place = series && library.progress[series.id], chapter = place && series.chapters.find(({ key }) => key === place.chapterKey)
    return chapter ? shortNumber(chapter) : null
  }
  const bySite = new Map(library.series.flatMap((series) => (series.web ? [[series.web.url, series] as const] : []))), followed = new Map(library.followed.map((work) => [work.url, work]))
  const of = (url: string): OwnWork | null => {
    const series = bySite.get(url) ?? null, follow = followed.get(url), own = news.get(url) ?? null, newest = own?.chapters.at(-1)
    const sourceId = series?.web?.sourceId ?? follow?.sourceId ?? newest?.sourceId
    if (!sourceId) return null
    const place = series ? library.progress[series.id] : undefined
    // The library knows its chapters by their numbers, a site only by what it writes.
    const known = newest && series?.chapters.find(({ file }) => file === newest.url)
    return {
      url, sourceId, title: series?.title ?? follow?.title ?? newest!.workTitle, thumbnail: series?.web?.thumbnail ?? follow?.thumbnail ?? newest?.thumbnail ?? null,
      kind: series ? kindOf(series) : follow?.kind ?? (newest?.novel ? 'novel' : 'manga'), series,
      next: series && place ? nextUp(series, place, new Set(library.read[series.id])) : null, at: stopOf(series),
      news: own && { ...own, number: known ? shortNumber(known) : own.number }
    }
  }
  const fresh = [...news.keys()].flatMap((url) => of(url) ?? []).sort((a, b) => b.news!.time - a.news!.time)
  const going: OwnWork[] = []
  const read = library.series.filter((series) => series.web && library.progress[series.id] && !news.has(series.web.url) && !isOffHome(series, library.progress[series.id]))
  for (const series of read.sort((a, b) => library.progress[b.id].updatedAt - library.progress[a.id].updatedAt)) {
    if (going.length >= MOST_GOING) break
    const own = of(series.web!.url)
    if (own?.next && own.next.step !== 'done') going.push(own)
  }
  return { fresh, going, of, at: ({ places, seriesId }) => places.map(({ url }) => of(url)?.at).find(Boolean) ?? stopOf(byId.get(seriesId ?? '')) }
}

/** When something was read on a site last: the red line stands there as long as nobody noted a visit. */
export const lastRead = ({ series, progress }: Pick<Library, 'series' | 'progress'>): number | null => {
  const times = series.flatMap(({ id, web }) => (web && progress[id] ? [progress[id].updatedAt] : []))
  return times.length ? Math.max(...times) : null
}

/** "2 new, you are at 289" */
export const newWords = ({ news, at }: OwnWork): string => `${news!.chapters.length} new${at ? `, you are at ${at}` : ''}`
/** "Page 4 of 16", "Next" */
export const placeIn = (next: NextUp): string => (next.step === 'resume' ? pageWords(next) : next.step === 'done' ? 'Read' : 'Next')

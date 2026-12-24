/** What came out in the last seven days, one line for each work: from the sites, and from folders new files arrive in. Pure, no React. */
import { currentNews, newsDay, newsTime, type NewChapter } from '../../../shared/new-chapters'
import type { NextUp } from '../../../shared/next-up'
import type { SourceId } from '../../../shared/sources'
import type { Chapter, Library, Series } from '../../../shared/types'
import { isShelved } from '../../../shared/web-series'
import { daysAgo, shortNumber } from './day-page'

export interface HomeNews {
  key: string
  /** The work in the library. Null for one that is only followed. */
  series: Series | null
  title: string
  /** Its page on a site. */
  page: { sourceId: SourceId; url: string } | null
  thumbnail: string | null
  /** The newest chapter: its number in large digits, or its name when it has none. */
  no: string | null
  label: string
  /** How many are new. */
  count: number
  time: number
  /** The new chapters of a work in the library. */
  chapters: ReadonlySet<Chapter>
}

const WEEK_DAYS = 7
/** A site writes "Chapter 1190", "1190 - The King" or "الفصل ١١٩٠"; the first number is the chapter's. */
const numberIn = (title: string): string | null => /\d+(?:\.\d+)?[A-Z]?\b/.exec(title.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)))?.[0] ?? null

function fromSite(entries: readonly NewChapter[], library: Library, now: number): HomeNews {
  // Chapters that were found together stand in reading order already.
  const newest = entries[entries.length - 1]
  const series = library.series.find((one) => one.web?.url === newest.work) ?? null
  const urls = new Set(entries.map((entry) => entry.url))
  const chapters = new Set(series?.chapters.filter((chapter) => urls.has(chapter.file)))
  const known = [...chapters].at(-1)
  return {
    key: newest.work, series, title: series?.title ?? newest.workTitle, page: { sourceId: newest.sourceId, url: newest.work }, thumbnail: newest.thumbnail,
    no: known ? shortNumber(known) : numberIn(newest.title), label: known?.label ?? newest.title,
    count: entries.length, time: Math.max(...entries.map((entry) => newsTime(entry, now))), chapters
  }
}

function fromFolder(series: Series, now: number): HomeNews | null {
  if (series.web || !isShelved(series) || !series.newChapters?.length || !series.chaptersAt || daysAgo(series.chaptersAt, now) >= WEEK_DAYS) return null
  const marked = new Set(series.newChapters)
  const chapters = series.chapters.filter(({ key }) => marked.has(key))
  const newest = chapters.at(-1)
  if (!newest) return null
  return { key: series.id, series, title: series.title, page: null, thumbnail: null, no: shortNumber(newest), label: newest.label, count: chapters.length, time: series.chaptersAt, chapters: new Set(chapters) }
}

/** The newest first. */
export function homeNews(library: Library, now: number): HomeNews[] {
  const works = new Map<string, NewChapter[]>()
  for (const entry of [...currentNews(library)].sort((a, b) => a.seenAt - b.seenAt)) {
    if (!entry.opened && newsDay(entry, now)) works.set(entry.work, [...(works.get(entry.work) ?? []), entry])
  }
  return [...[...works.values()].map((entries) => fromSite(entries, library, now)), ...library.series.flatMap((series) => fromFolder(series, now) ?? [])]
    .sort((a, b) => b.time - a.time)
}

/** Everything before it was read, so one of the new chapters can be read now. */
export const isOpenNow = (news: HomeNews, next: NextUp | null): boolean => !!next && next.step !== 'done' && news.chapters.has(next.chapter)

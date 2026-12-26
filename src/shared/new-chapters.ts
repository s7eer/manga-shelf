/**
 * New chapters of the works that are followed or on the shelf: what counts as new,
 * what is kept, and how it is shown by day. Pure rules, no network and no React.
 */
import { apart } from './apart'
import { readChapterName } from './chapter-name'
import { orderOf, seasonOf, unlocked } from './chapter-order'
import { workKey } from './download-folders'
import type { WorkKind } from './kinds'
import { believable, isWithin } from './last-read'
import { releaseTime } from './release-time'
import { isSourceId, type FollowedWork, type SourceChapter, type SourceId } from './sources'
import { strayNumbers } from './stray-numbers'
import { textHash } from './text-hash'
import type { Chapter, Library, Series } from './types'

/** A chapter that was not there when its work was looked at before. */
export interface NewChapter {
  sourceId: SourceId
  /** The work's page, its name and its cover. */
  work: string
  workTitle: string
  thumbnail: string | null
  /** The chapter's page and what it is called. */
  url: string
  title: string
  /** When the app saw it first. */
  seenAt: number
  /** When the site says it came out, when it says so. */
  releasedAt?: number
  /** It was opened, or the user said they know. */
  opened?: true
  novel?: true
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Kept in the library file: enough for "This week", never a growing pile. */
const MAX_ENTRIES = 400
const KEEP_MS = 14 * DAY
/** How many of a work's newest chapters are remembered to tell what is new. */
const MAX_SEEN = 40
/** A work that suddenly has this many new chapters was uploaded anew; the newest are enough. */
const MAX_PER_LOOK = 60

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const isAddress = (value: unknown): value is string => typeof value === 'string' && value.length <= 2000 && /^https?:\/\//i.test(value)

/** Read from a saved library: anything that is not a whole entry is left out. */
export function readNews(raw: unknown): NewChapter[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, MAX_ENTRIES * 2).flatMap((item): NewChapter[] => {
    if (!isObject(item) || !isSourceId(item.sourceId) || !isAddress(item.work) || !isAddress(item.url) || !isTime(item.seenAt)) return []
    if (typeof item.workTitle !== 'string' || !item.workTitle || typeof item.title !== 'string') return []
    return [{
      sourceId: item.sourceId, work: item.work, workTitle: item.workTitle.slice(0, 300), thumbnail: isAddress(item.thumbnail) ? item.thumbnail : null,
      url: item.url, title: item.title.slice(0, 300), seenAt: item.seenAt,
      ...(isTime(item.releasedAt) ? { releasedAt: item.releasedAt } : {}),
      ...(item.opened === true ? { opened: true as const } : {}),
      ...(item.novel === true ? { novel: true as const } : {})
    }]
  }).slice(0, MAX_ENTRIES)
}

/** The marks a followed work keeps, read from a saved library. */
export const readSeen = (raw: unknown): string[] | undefined =>
  Array.isArray(raw) ? raw.filter((mark): mark is string => typeof mark === 'string' && /^[0-9a-z]{1,10}$/.test(mark)).slice(0, MAX_SEEN) : undefined

/** Short marks of a work's newest chapters, the newest first. A locked one was not seen: it is news on the day it opens. */
export const seenMarks = (chapters: readonly SourceChapter[]): string[] =>
  orderOf(unlocked(chapters)).slice(-MAX_SEEN).reverse().map((entry) => textHash(entry.chapter.url))

/** What a look at a work says: `seen` when its own page was read, nothing when the site's list settled it. */
export interface Look {
  url: string
  seen?: string[]
  completed?: boolean
  kind?: WorkKind
  /** Addresses of chapters that are locked now. Told as new by an earlier version, they are taken off the list until they open. */
  locked?: string[]
}

/** A followed work after a look at it. A page without a single chapter is a site in trouble: what was seen before is kept, so that the next new chapter is still told. */
export function lookedAt(entry: FollowedWork, look: Look, now: number): FollowedWork {
  const { completed: before, ...rest } = entry
  return { ...rest, checkedAt: now, ...(look.seen?.length ? { seen: look.seen } : {}), ...(look.kind ? { kind: look.kind } : {}), ...(look.completed ?? before ? { completed: true as const } : {}) }
}

/** How far back the first look at a work goes: longer ago is no news. */
const FIRST_LOOK_MS = 7 * DAY

/**
 * What came after the chapters seen last time, oldest first. The first look has
 * nothing to compare with: there only what the site dates after `since` is new,
 * and only of the last days.
 */
export function newSince(chapters: readonly SourceChapter[], seen: readonly string[] | undefined, since: number, now: number): SourceChapter[] {
  const newestFirst = [...orderOf(unlocked(chapters))].reverse().map((entry) => entry.chapter)
  if (seen?.length) {
    const known = new Set(seen)
    const isKnown = (chapter: SourceChapter): boolean => known.has(textHash(chapter.url))
    // An extra can stand behind the newest chapter for good, and so can a notice called chapter 3000: only a known chapter with a number of its own ends the new ones.
    const strays = strayNumbers(chapters, now)
    let end = newestFirst.findIndex((chapter) => isKnown(chapter) && chapter.number !== null && !strays.has(chapter))
    if (end < 0) end = newestFirst.findIndex(isKnown)
    // None of them is known: the site gave every chapter a new address. That is a new start, not news.
    return end < 0 ? [] : newestFirst.slice(0, end).filter((chapter) => !isKnown(chapter)).slice(0, MAX_PER_LOOK).reverse()
  }
  const from = Math.max(since, now - FIRST_LOOK_MS)
  const end = newestFirst.findIndex((chapter) => (releaseTime(chapter.dateText, now) ?? 0) <= from)
  return newestFirst.slice(0, Math.min(Math.max(0, end), MAX_PER_LOOK)).reverse()
}

/** Entries for chapters that were found on a work's page. */
export const newsOf = (work: { sourceId: SourceId; url: string; title: string; thumbnail: string | null; kind?: string }, chapters: readonly SourceChapter[], now: number): NewChapter[] =>
  chapters.map((chapter) => {
    const releasedAt = releaseTime(chapter.dateText, now)
    return {
      sourceId: work.sourceId, work: work.url, workTitle: work.title, thumbnail: work.thumbnail, url: chapter.url,
      title: /^\d+(?:\.\d+)?$/.test(chapter.title.trim()) ? `Chapter ${chapter.title.trim()}` : chapter.title.trim() || 'New chapter',
      seenAt: now, ...(releasedAt ? { releasedAt } : {}), ...(work.kind === 'novel' ? { novel: true as const } : {})
    }
  })

/** When the app saw it, or, where the clock stood ahead then, when it came out. 0 = nobody knows. */
const seenWhen = ({ seenAt, releasedAt = 0 }: NewChapter, now: number): number => believable(seenAt, now) || believable(releasedAt, now)

/** Add what was found; a chapter that is in the list already stays as it is, and old entries leave. One that lies ahead can be right, and the clock wrong now. */
export function addNews(list: readonly NewChapter[], found: readonly NewChapter[], now: number): NewChapter[] {
  const known = new Set(list.map((entry) => entry.url))
  const all = [...list, ...found.filter((entry) => !known.has(entry.url) && known.add(entry.url))]
  return all.filter((entry) => now - entry.seenAt < KEEP_MS).sort((a, b) => seenWhen(b, now) - seenWhen(a, now)).slice(0, MAX_ENTRIES)
}

/**
 * Addresses of the new chapters that are these chapters of a work in the library. A followed work can lie here as a folder,
 * too, which knows its chapters by their number alone.
 */
export function newsAbout(news: readonly NewChapter[], { title, aliases = [], web }: Pick<Series, 'title' | 'aliases' | 'web'>, chapters: readonly Pick<Chapter, 'file' | 'number'>[]): string[] {
  const waiting = news.filter((entry) => !entry.opened)
  if (!waiting.length) return []
  const files = new Set(chapters.map(({ file }) => file))
  if (web) return waiting.flatMap(({ url }) => (files.has(url) ? [url] : []))
  const names = new Set([title, ...aliases].map(workKey))
  const numbers = new Set(chapters.flatMap(({ number }) => (Number.isFinite(number) ? [number] : [])))
  return waiting.flatMap((entry) => {
    const { number } = readChapterName(entry.title)
    return !entry.novel && number !== null && numbers.has(number) && seasonOf(entry.title) === null && names.has(workKey(entry.workTitle)) ? [entry.url] : []
  })
}

/** The list with these marked as opened, or with `opened` = false as waiting again; the same one when nothing changes. */
export function withOpened(news: NewChapter[], urls: readonly string[], opened = true): NewChapter[] {
  const meant = new Set(urls)
  if (!news.some((entry) => meant.has(entry.url) && !!entry.opened !== opened)) return news
  return news.map(({ opened: before, ...entry }) => ((meant.has(entry.url) ? opened : before) ? { ...entry, opened: true as const } : entry))
}

export type NewsDay = 'today' | 'yesterday' | 'week'

const startOfDay = (time: number): number => { const day = new Date(time); day.setHours(0, 0, 0, 0); return day.getTime() }

/** The time an entry stands under: when it came out, or when it was seen if that was long before. */
export const newsTime = (entry: NewChapter, now: number): number =>
  entry.releasedAt && entry.releasedAt >= startOfDay(now) - 6 * DAY ? Math.min(entry.releasedAt, seenWhen(entry, now)) : seenWhen(entry, now)

export function newsDay(entry: NewChapter, now: number): NewsDay | null {
  const today = startOfDay(now)
  const time = newsTime(entry, now)
  if (time >= today) return 'today'
  // A day of 23 or 25 hours: midnight is asked for again, not subtracted.
  if (time >= startOfDay(today - HOUR)) return 'yesterday'
  return time >= startOfDay(today - 6 * DAY) ? 'week' : null
}

/** The new chapters of one work on one day, oldest first. */
export interface NewsRow {
  sourceId: SourceId
  work: string
  workTitle: string
  thumbnail: string | null
  novel: boolean
  chapters: NewChapter[]
  /** Pressing the row opens this one: the first that was not opened yet. */
  next: NewChapter
  /** Chapters not opened yet. */
  waiting: number
  time: number
}

/** The list as shown: by day, one row for each work, the newest first. Days without anything are left out. */
export function newsByDay(list: readonly NewChapter[], now: number): { day: NewsDay; rows: NewsRow[] }[] {
  return (['today', 'yesterday', 'week'] as const).flatMap((day) => {
    const works = new Map<string, NewChapter[]>()
    for (const entry of list) if (newsDay(entry, now) === day) works.set(entry.work, [...(works.get(entry.work) ?? []), entry])
    const rows = [...works.values()].map((found): NewsRow => {
      // Chapters found together stand in reading order already, and stay so.
      const chapters = [...found].sort((a, b) => a.seenAt - b.seenAt)
      const { sourceId, work, workTitle, thumbnail, novel } = chapters[chapters.length - 1]
      return {
        sourceId, work, workTitle, thumbnail, novel: novel === true, chapters,
        next: chapters.find((entry) => !entry.opened) ?? chapters[0],
        waiting: chapters.filter((entry) => !entry.opened).length,
        time: Math.max(...chapters.map((entry) => newsTime(entry, now)))
      }
    }).sort((a, b) => Number(b.waiting > 0) - Number(a.waiting > 0) || b.time - a.time)
    return rows.length ? [{ day, rows }] : []
  })
}

/** Whether a chapter is in this list still: by its address, or by its number when its site gave it another one. */
function listedIn({ chapters }: Pick<Series, 'chapters'>): (entry: NewChapter) => boolean {
  const files = new Set(chapters.map(({ file }) => file)), numbers = new Set(chapters.map(({ number }) => number))
  return ({ url, title }) => {
    if (files.has(url)) return true
    const { number } = readChapterName(title)
    return number === null || numbers.has(number)
  }
}

/**
 * The news of works that are still watched: of one that was unfollowed or removed nobody wants to hear. Nor of a chapter
 * its site took back.
 */
export function currentNews(library: Pick<Library, 'news' | 'followed' | 'series' | 'progress'>): NewChapter[] {
  if (!library.news.length) return []
  const watched = new Set(watchedWorks(library).map((work) => work.url)), told = new Set(library.news.map((entry) => entry.work))
  const lists = new Map(library.series.flatMap((series) => (series.web && told.has(series.web.url) ? [[series.web.url, listedIn(series)] as const] : [])))
  return library.news.filter((entry) => watched.has(entry.work) && lists.get(entry.work)?.(entry) !== false)
}

/** New chapters that are shown and were not opened yet: the number on the side rail. */
export const waitingNews = (list: readonly NewChapter[], now: number): number =>
  list.filter((entry) => !entry.opened && newsDay(entry, now) !== null).length

/** "Chapter 101", or "Chapter 101 and 3 more" for several. */
export const newsLabel = (row: NewsRow): string => {
  const waiting = row.chapters.filter((entry) => !entry.opened)
  const shown = waiting.length ? waiting : row.chapters
  const first = apart(shown[0].title)
  return shown.length === 1 ? first : `${first} and ${shown.length - 1} more`
}

/** "4 hours ago", as shown beside a chapter. */
export function agoText(time: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - time) / 60_000))
  const say = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'} ago`
  if (minutes < 1) return 'just now'
  if (minutes < 60) return say(minutes, 'minute')
  if (minutes < 24 * 60) return say(Math.floor(minutes / 60), 'hour')
  const days = Math.floor(minutes / (24 * 60))
  return days < 60 ? say(days, 'day') : days < 730 ? say(Math.floor(days / 30), 'month') : say(Math.floor(days / 365), 'year')
}

/* ---------- when a work is looked at ---------- */

const USUAL_MS = 6 * HOUR
/** Somebody asked to be told of its next chapter. */
const BELL_MS = HOUR
/** Finished on its site: a last extra chapter is all that can come. */
const COMPLETED_MS = 7 * DAY
/** Not opened for two months: still followed, but looked at every other day. */
const UNTOUCHED_MS = 60 * DAY
const RARELY_MS = 2 * DAY

export interface WatchedWork {
  sourceId: SourceId
  url: string
  checkedAt: number
  completed: boolean
  /** When the user last did something with it: followed, shelved or read. */
  touchedAt: number
  /** A bell waits for its next chapter. */
  bell?: true
}

/** Every work that is watched, once: followed ones, and works on the shelf that are read on a site. `bells`: the pages of those with a bell. */
export function watchedWorks(library: Pick<Library, 'followed' | 'series' | 'progress'>, bells: ReadonlySet<string> = new Set()): WatchedWork[] {
  const works = new Map<string, WatchedWork>()
  for (const entry of library.followed) {
    works.set(entry.url, { sourceId: entry.sourceId, url: entry.url, checkedAt: entry.checkedAt ?? 0, completed: entry.completed === true, touchedAt: entry.followedAt })
  }
  for (const series of library.series) {
    const known = series.web && works.get(series.web.url)
    if (!series.web || (!series.web.shelved && !known)) continue
    const read = library.progress[series.id]?.updatedAt ?? 0
    works.set(series.web.url, {
      sourceId: series.web.sourceId, url: series.web.url,
      // A followed work that is only read has a list of its own to compare with.
      checkedAt: series.web.shelved ? Math.min(series.web.checkedAt, known?.checkedAt ?? Infinity) : known!.checkedAt,
      completed: series.web.completed ?? known?.completed ?? false, touchedAt: Math.max(read, series.addedAt, known?.touchedAt ?? 0)
    })
  }
  return [...works.values()].map((work) => (bells.has(work.url) ? { ...work, bell: true } : work))
}

/** With a bell it does not matter how long ago a work was opened, and one that is finished on its site has not said its last word. */
export const checkEvery = (work: WatchedWork, now: number): number =>
  work.bell ? (work.completed ? USUAL_MS : BELL_MS) : work.completed ? COMPLETED_MS : now - work.touchedAt > UNTOUCHED_MS ? RARELY_MS : USUAL_MS

/** Read a moment ago: the main process keeps the page of a work as long. */
export const JUST_NOW_MS = 5 * MINUTE
/**
 * A last look that lies ahead comes from a clock that was set back: it says nothing. `isStart`: the app was opened just now, and
 * whoever has a bell is told what came in the meantime.
 */
export const isDue = (work: WatchedWork, now: number, isStart = false): boolean =>
  work.checkedAt > now + HOUR || now - work.checkedAt >= (isStart && work.bell ? JUST_NOW_MS : checkEvery(work, now))

/** A list can leave a work out, or know it under a new address: its own page is read once in this time all the same. */
const PAGE_MS = 7 * DAY
/** Sites pin older works to their list: a fifth of it may stand where it does for another reason than its time. */
const PINNED = 0.2

/** How many of these times are left when all are taken out that do not run from the newest to the oldest. */
function inOrder(times: readonly number[]): number {
  /** For each length the latest time a row of that length can end with, so that the most can follow. */
  const ends: number[] = []
  for (const time of times) {
    const at = ends.findIndex((end) => end < time)
    ends[at < 0 ? ends.length : at] = time
  }
  return ends.length
}

/**
 * What a site's own list of newest chapters settles without asking for a work's
 * page. `quiet` works have nothing new; the others have to be asked for.
 * `pageReadAt` says when a work's own page was read last. A look that lies ahead
 * comes from a clock that was set back, and settles nothing.
 */
export function settleByList(
  works: readonly WatchedWork[],
  listing: readonly { url: string; latestAt?: number; latestBy?: number }[],
  pageReadAt: (url: string) => number = () => Date.now(),
  now = Date.now()
): { quiet: WatchedWork[]; ask: WatchedWork[] } {
  // "18 December" can be the evening of that day: only the latest moment it can mean proves that nothing came since.
  const timed = listing.flatMap(({ url, latestAt, latestBy = latestAt }) => (latestBy === undefined ? [] : [{ url, by: latestBy }]))
  // Without times on (nearly) every entry the list proves nothing.
  if (timed.length < 5 || timed.length < listing.length * 0.8) return { quiet: [], ask: [...works] }
  const newest = new Map(timed.map((item) => [bareAddress(item.url), item.by]))
  // The list goes back to here: a work that is not on it had nothing since. Its oldest fifth does not count (pinned works);
  // clocks differ a little, hence the hour. That is only true of a list in order of time: one that puts chapters that opened
  // for everybody among the new ones speaks only for the works that are on it.
  const enough = Math.floor(timed.length * (1 - PINNED))
  const reaches = inOrder(timed.map((item) => item.by)) < enough ? Number.POSITIVE_INFINITY : timed.map((item) => item.by).sort((a, b) => b - a)[enough - 1] + HOUR
  const quiet: WatchedWork[] = []
  const ask: WatchedWork[] = []
  for (const work of works) {
    const at = newest.get(bareAddress(work.url))
    const nothing = at !== undefined ? at + HOUR < work.checkedAt : reaches < work.checkedAt
    ;(nothing && work.checkedAt <= now + HOUR && isWithin(pageReadAt(work.url), PAGE_MS, now) ? quiet : ask).push(work)
  }
  return { quiet, ask }
}

const bareAddress = (url: string): string => { try { const at = new URL(url); return `${at.host.replace(/^www\./, '')}${decodeURI(at.pathname).replace(/\/$/, '')}` } catch { return url } }

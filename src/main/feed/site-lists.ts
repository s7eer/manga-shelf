/**
 * What one site lists: its newest works page after page, and what is read most there. Pure: a page that came is put to the
 * ones before it, and every work gets the time of its newest chapter, also on a site that prints none.
 */
import { readChapterName } from '../../shared/chapter-name'
import type { SourceId, SourceListing, SourceMangaSummary } from '../../shared/sources'

/** A work as a site lists it. */
export interface Listed extends SourceMangaSummary {
  /** When its newest chapter came: said by the site, or concluded from its place in the list. Absent = only known as read much. */
  time?: number
  /** Its site names no times, but the look before found an earlier chapter: this one came between the two. */
  sure?: true
}

export interface SiteList {
  /** The site's address when it was read: a site that moved is read anew. */
  base: string
  /** When its first page came last. */
  at: number
  /** So many pages are here without a hole, and `whole` works stand on them. What follows is from before. */
  pages: number
  whole: number
  hasMore: boolean
  items: Listed[]
  /** What is read most there, the first of them first. */
  mostRead: Listed[]
}

export const emptyList = (base: string): SiteList => ({ base, at: 0, pages: 0, whole: 0, hasMore: false, items: [], mostRead: [] })

const HOUR = 3_600_000
/** A page of a site that prints no times reaches back about this far, as those of the others do. */
const PAGE_REACH = 48 * HOUR
/** Works kept of each site. */
export const MOST_KEPT = 400
/** Of its most read works, down to this place. Further down nobody can say that they are read much. */
export const MOST_READ = 40
const MOST_NAMES = 10
const MOST_GENRES = 30
const cut = (texts: string[] | undefined, most: number, length: number): string[] | undefined => {
  const kept = (texts ?? []).filter((text) => typeof text === 'string' && text.trim() && text.length <= length).slice(0, most)
  return kept.length ? kept : undefined
}

/** Only what the page needs, and nothing of any length: it is kept on the disk and handed to the window. */
export function listed(item: Listed, sourceId: SourceId): Listed | null {
  if (typeof item.url !== 'string' || !/^https?:\/\//i.test(item.url) || item.url.length > 1000 || typeof item.title !== 'string') return null
  // Some sites put a sign for the direction of the letters before a name.
  const title = item.title.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  if (!title) return null
  // Where every chapter that is named is sold, their time says nothing about what can be read.
  const latestChapter = item.latestChapter?.trim().slice(0, 120) || null
  const names = cut(item.names, MOST_NAMES, 200)
  const genres = cut(item.genres, MOST_GENRES, 40)
  return {
    sourceId, url: item.url, title: title.slice(0, 300), thumbnail: item.thumbnail && item.thumbnail.length <= 1000 ? item.thumbnail : null,
    latestChapter, ...(item.latestAt && (latestChapter || !item.sold) ? { latestAt: item.latestAt } : {}), ...(item.sold ? { sold: true as const } : {}), ...(item.kind ? { kind: item.kind } : {}),
    ...(names ? { names } : {}), ...(genres ? { genres } : {}), ...(item.adult ? { adult: true as const } : {}), ...(item.rating ? { rating: item.rating } : {}),
    // Of all its languages only the two that can be chosen count.
    ...(Array.isArray(item.languages) ? { languages: item.languages.filter((one) => one === 'ar' || one === 'en') } : {}), ...(item.time ? { time: item.time } : {}),
    ...(item.sure ? { sure: true as const } : {}), ...(item.atLeast ? { atLeast: item.atLeast } : {})
  }
}
const FACTS = ['kind', 'genres', 'names', 'adult', 'rating', 'languages'] as const
/** What a site said of a work holds when its list says less one day: without its genres nobody could tell any more that it is left out. The mark for adults goes when the genres come without it. */
const withFacts = (item: Listed, before: Listed | undefined): Listed =>
  (before ? { ...Object.fromEntries(FACTS.flatMap((name) => (before[name] === undefined || (name === 'adult' && item.genres) ? [] : [[name, before[name]]]))), ...item } : item)

/** The works of a page, each once, with what is known of them. */
const readable = (listing: SourceListing, sourceId: SourceId, old: SiteList): Listed[] => {
  const seen = new Set<string>()
  const before = new Map([...old.mostRead, ...old.items].map((item) => [item.url, item]))
  return listing.items.flatMap((item) => listed(item, sourceId) ?? []).filter((item) => !seen.has(item.url) && seen.add(item.url)).map((item) => withFacts(item, before.get(item.url)))
}

const numbers = new WeakMap<Listed, number>()
/** How far a site has come with a work, as the name of its newest chapter says. 0 = it does not. Read once: the works are arranged anew for every call. */
export function reached(item: Listed): number {
  let number = numbers.get(item)
  if (number === undefined) numbers.set(item, (number = (item.latestChapter && readChapterName(item.latestChapter).number) || 0))
  return number
}

const isSameChapter = (a: Listed, b: Listed): boolean => a.latestChapter === b.latestChapter || (reached(a) > 0 && reached(a) === reached(b))

/**
 * The time of a chapter whose site names it. One that opened later than that keeps the time it was seen with (see `timedFirst`). "1 day ago"
 * is said for nearly two days: the look that was nearer to the chapter knew better.
 */
function saidTime(item: Listed, before: Listed | undefined, now: number): number {
  const said = Math.min(item.latestAt!, now)
  if (!before?.latestAt || !before.time || !isSameChapter(before, item)) return said
  if (before.time > before.latestAt) return Math.max(said, before.time)
  return said - before.time < 48 * HOUR ? Math.min(said, before.time) : said
}

/** Works that stand above one they stood below before, and works nobody knows above one that was there: they have something new. */
function movedUp(items: readonly Listed[], before: ReadonlyMap<string, number>): Set<string> {
  const moved = new Set<string>()
  let least = Infinity
  for (const { url } of [...items].reverse()) {
    const old = before.get(url) ?? Infinity
    if (old < least) least = old
    else if (least < Infinity) moved.add(url)
  }
  return moved
}

/**
 * The times of a first page. What a site says counts. Where it says nothing, a chapter came between the last look and this
 * one when its work has moved up in the list or names another chapter; the others keep the time they had. A chapter that
 * the last look did not find came after it as well, when its site gives it an older day: until then it was sold.
 * A place in a list says nothing where it is in no order of time (`unordered`), where a sold chapter brought the work up, or
 * where a work has no chapter and the others of its site do.
 */
function timedFirst(items: Listed[], old: SiteList, now: number, unordered: boolean): Listed[] {
  const known = new Map(old.items.map((item) => [item.url, item]))
  const moved = movedUp(items, new Map(old.items.map((item, at) => [item.url, at])))
  // Nothing of it was there before: all of it is new.
  const isAnew = !items.some((item) => known.has(item.url))
  const isLater = (item: Listed): boolean => { const before = known.get(item.url); return !!before && reached(before) > 0 && reached(item) > reached(before) }
  const areNamed = items.filter(({ latestChapter }) => latestChapter).length * 2 > items.length
  const isMute = (item: Listed): boolean => unordered || !!item.sold || (areNamed && !item.latestChapter)
  const isNew = (item: Listed): boolean => {
    if (isMute(item)) return isLater(item)
    const before = known.get(item.url)
    return before?.latestChapter && item.latestChapter ? before.latestChapter !== item.latestChapter : isAnew || moved.has(item.url)
  }
  const fresh = items.filter((item) => (item.latestAt ? item.latestAt < old.at && isLater(item) : isNew(item)))
  const since = Math.min(PAGE_REACH, old.at ? Math.max(0, now - old.at) : PAGE_REACH)
  const place = new Map(fresh.map((item, at) => [item.url, now - ((at + 0.5) / fresh.length) * since]))
  let above = now
  return items.map((item) => {
    const before = known.get(item.url)
    if (isMute(item) && !item.latestAt && !place.has(item.url)) return before?.time ? { ...item, time: before.time, ...(before.sure ? { sure: true as const } : {}) } : item
    // Unknown and below all the known ones, it came up from the next page: it is older than what stands above it.
    above = place.get(item.url) ?? (item.latestAt ? saidTime(item, before, now) : before?.time ?? above - 1000)
    return { ...item, time: above, ...(!item.latestAt && (place.has(item.url) ? isLater(item) : before?.sure) ? { sure: true as const } : {}) }
  })
}

/** The page of works that changed last. What stood there before stays behind it, without a hole when the two still meet. */
export function withFirstPage(old: SiteList, listing: SourceListing, sourceId: SourceId, now: number, unordered = false): SiteList {
  const items = timedFirst(readable(listing, sourceId, old), old, now, unordered)
  // An empty page is a site that has a bad moment.
  if (!items.length && old.items.length) return { ...old, at: now }
  const here = new Set(items.map((item) => item.url))
  const whole = old.items.slice(0, old.whole)
  const meets = whole.some((item) => here.has(item.url))
  const stay = old.items.filter((item) => !here.has(item.url))
  return {
    ...old, at: now, items: [...items, ...stay].slice(0, MOST_KEPT),
    pages: meets ? Math.max(1, old.pages) : 1, whole: Math.min(MOST_KEPT, items.length + (meets ? whole.filter((item) => !here.has(item.url)).length : 0)),
    hasMore: meets && old.pages > 1 ? old.hasMore : listing.hasMore
  }
}

/** The page after the ones that are here. `unordered`: it is a page of a catalog in another order, so its works have no time. */
export function withNextPage(old: SiteList, listing: SourceListing, sourceId: SourceId, now: number, unordered = false): SiteList {
  const whole = old.items.slice(0, old.whole)
  const here = new Set(whole.map((item) => item.url))
  const known = new Map(old.items.map((item) => [item.url, item]))
  const fresh = readable(listing, sourceId, old).filter((item) => !here.has(item.url))
  const last = Math.min(now, ...whole.slice(-3).map((item) => item.time ?? now))
  const items = fresh.map((item, at): Listed => {
    const before = known.get(item.url)?.time
    if (item.latestAt) return { ...item, time: saidTime(item, known.get(item.url), now) }
    if (unordered || item.sold) return before ? { ...item, time: before } : item
    return { ...item, time: Math.min(before ?? Infinity, last - ((at + 0.5) / fresh.length) * PAGE_REACH) }
  })
  const added = new Set(items.map((item) => item.url))
  const all = [...whole, ...items, ...old.items.slice(old.whole).filter((item) => !added.has(item.url))]
  // One without a work did not come, or is none: it does not count.
  const pages = listing.items.length ? old.pages + 1 : old.pages
  return { ...old, pages, whole: Math.min(MOST_KEPT, whole.length + items.length), items: all.slice(0, MOST_KEPT), hasMore: listing.hasMore && whole.length + items.length < MOST_KEPT }
}

export function withMostRead(old: SiteList, listing: SourceListing, sourceId: SourceId, now: number): SiteList {
  const mostRead = readable(listing, sourceId, old).slice(0, MOST_READ).map((item) => (item.latestAt ? { ...item, time: Math.min(item.latestAt, now) } : item))
  // A site that does not say, or says nothing today, keeps what it said before.
  return { ...old, mostRead: mostRead.length ? mostRead : old.mostRead }
}

/** Every work of a site once: as its newest list has it, with what only the most read ones say of it. */
export function worksOf(list: SiteList): Listed[] {
  const newest = new Map(list.items.map((item) => [item.url, item]))
  const often = new Map(list.mostRead.map((item) => [item.url, item]))
  return [...newest.values()].map((item) => {
    const other = often.get(item.url)
    return other ? { ...other, ...item, thumbnail: item.thumbnail ?? other.thumbnail, latestChapter: item.latestChapter ?? other.latestChapter } : item
  }).concat([...often.values()].filter((item) => !newest.has(item.url)))
}

/** Down to here nothing is missing: what a further page of the site brings is older. Without times it comes after everything that has one. */
export const reachOf = (list: SiteList): number => (list.hasMore ? Math.max(1, ...list.items.slice(Math.max(0, list.whole - 3), list.whole).map((item) => item.time ?? 0)) : 0)

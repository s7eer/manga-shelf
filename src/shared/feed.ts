/**
 * One page out of all sites: every work they list, each of them once, the well known ones or the newest first. The
 * main process gathers and sorts them (src/main/feed); the window says what it wants to see and how many of them.
 */
import { isSourceId, type SourceId, type SourceInfo } from './sources'

/** What somebody can choose. A comic from elsewhere is none of these: it stands among all works, without a kind. */
export const FEED_KINDS = ['manga', 'manhwa', 'manhua', 'novel'] as const
export type FeedKind = (typeof FEED_KINDS)[number]

export const FEED_ORDERS = ['popular', 'new'] as const
export type FeedOrder = (typeof FEED_ORDERS)[number]

/** What the page shows. Null = all of them. */
export interface FeedAsk {
  order: FeedOrder
  kind: FeedKind | null
  language: 'ar' | 'en' | null
  sites: SourceId[] | null
}

/** A site that has the work. */
export interface FeedPlace {
  sourceId: SourceId
  /** The page of the work there. */
  url: string
  /** What it is read in there. "multi" = both, or the site has many languages and does not say. */
  language: SourceInfo['language']
  latestChapter: string | null
  /** When that chapter came out (ms), where the site says so. */
  latestAt?: number
}

export interface FeedWork {
  /** The same work has the same one tomorrow. */
  id: string
  title: string
  thumbnail: string | null
  /** A wide picture of it, where AniList was asked about the work and has one. */
  art?: string
  /** Absent = not known yet, or a comic from elsewhere. */
  kind?: FeedKind
  /** Where it can be read. The first one is opened. */
  places: FeedPlace[]
  /** The newest chapter at the first place, and when it came out, where the site says so. */
  latestChapter: string | null
  latestAt?: number
  /**
   * When it came as far as that can be told, also on a site that prints no times: the day a work stands under. Among the
   * newest works it is only absent where sites are chosen: what cannot be dated there comes last.
   */
  time?: number
  /** How well known the work is: 5 and more for what everybody reads, 1.5 for what nobody knows. */
  fame: number
  /** False = only its name and its cover are known so far. */
  known: boolean
  /** The series of the library that is this work, under whichever of its names. */
  seriesId?: string
}

export interface FeedSite {
  sourceId: SourceId
  /** `asking`: its newest works are on the way. `silent`: it did not answer the last time; what it gave before is still shown. */
  state: 'asking' | 'here' | 'silent'
  /** When it answered last (ms). Absent = never on this computer. */
  at?: number
  /** Why it is silent. `shut`: it keeps programs out. `movedTo`: its address leads there now. `certificate`: it cannot prove it is the real one. */
  trouble?: { message: string; shut?: true; movedTo?: string; certificate?: true }
}

export interface Feed {
  /** As many as were asked for, or fewer when there are no more. Their order stays while somebody scrolls on. */
  works: FeedWork[]
  /** The sites that were asked, in the order of the list of sites. */
  sites: FeedSite[]
  /** Sites that are not part of this choice and did not answer the last time. */
  others: FeedSite[]
  /** There is more: ask for a larger count. */
  more: boolean
  /** Of most of them nothing is known but the name: then none is put behind the others for that. */
  unsorted?: true
  /** When a site answered last (ms). 0 = nothing is here yet. */
  at: number
}

/** Merged into MangaShelfApi. */
export interface FeedApi {
  /** Visible strips whose own list gives no number. An empty list leaves the page. */
  visibleWorks(urls: string[]): void
  onChapterNumber(listener: (url: string, number: string) => void): () => void
  /**
   * What is here now, at once. Sites that are due are asked meanwhile. The first count can be as large as the page likes: it
   * asks nobody for more than a first page. Every larger one after it means that somebody scrolls on, and asks the sites for
   * one more page each where that is needed. `until`: so far back (ms) the newest works are looked at. A site whose list ends
   * later than that is asked, and no other.
   */
  feed(ask: FeedAsk, count: number, until?: number): Promise<Feed>
  /** Something came: ask for the feed again. */
  onFeedChanged(listener: () => void): () => void
  /** Ask every site again, or these alone, however short ago that was. */
  refreshFeed(sites?: readonly SourceId[]): Promise<void>
}

/** More works than anybody scrolls through. */
export const MOST_WORKS = 3000

/** What the window asks for, checked. What makes no sense counts as "all". */
export function readFeedAsk(raw: unknown): FeedAsk {
  const given = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const sites = Array.isArray(given.sites) ? [...new Set(given.sites.filter(isSourceId))].slice(0, 200) : null
  return {
    order: given.order === 'new' ? 'new' : 'popular',
    kind: FEED_KINDS.includes(given.kind as FeedKind) ? (given.kind as FeedKind) : null,
    language: given.language === 'ar' || given.language === 'en' ? given.language : null,
    sites: sites?.length ? sites : null
  }
}

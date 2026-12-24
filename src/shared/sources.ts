/**
 * Web source connectors: browse, read, and download manga (and novels) from
 * sites — 3asq (العاشق), Weeb Central, MangaDex — without visiting each site
 * separately.
 *
 * Shared types only, no network code. All requests happen in the main process;
 * the renderer sees these shapes through `window.mangaShelf` (SourceApi).
 */
import type { WorkKind } from './kinds'
import type { LookupResult } from './online'
import type { AppSettings, EnhanceCacheStats } from './types'

/** The sites with a connector of their own. Add to this list when one ships. */
export const BUILT_IN_SOURCES = ['3asq', 'weeb-central', 'mangadex', 'azorafly'] as const

/** A built-in site, or a site read through its recipe (see sites.ts): custom:<host>. */
export type SourceId = (typeof BUILT_IN_SOURCES)[number] | `custom:${string}`

export const isSourceId = (value: unknown): value is SourceId =>
  typeof value === 'string' && ((BUILT_IN_SOURCES as readonly string[]).includes(value) || /^custom:[a-z0-9.-]{3,253}$/.test(value))

/** One site the app can browse. */
export interface SourceInfo {
  id: SourceId
  /** Display name, e.g. "3asq — العاشق". */
  name: string
  /** Site home page; used to "open in browser" and to route image downloads. */
  baseUrl: string
  /** Primary language of the site content. */
  language: 'ar' | 'en' | 'multi'
  /** The site has a search the connector can use. */
  hasSearch: boolean
  /** Read through a recipe; the reader can rename, move or remove it. */
  added?: boolean
  /** A site of novels: its chapters are text (SourceApi has no pages for them, see readNovelChapter). */
  novels?: boolean
}

/** One work (manga or novel) as listed by a source. */
export interface SourceMangaSummary {
  sourceId: SourceId
  /** Canonical page URL of the work on its site. */
  url: string
  title: string
  /** Cover image URL; downloaded through the app (some hosts check the referer). */
  thumbnail: string | null
  /** Latest chapter label when the listing shows one; null otherwise. */
  latestChapter: string | null
  /** What the site says it is, when it says so. */
  kind?: WorkKind
}

export type SourceMangaStatus = 'ongoing' | 'completed' | 'unknown'

/** Full details of one work, including its chapter list. */
export interface SourceMangaDetails extends SourceMangaSummary {
  description: string | null
  author: string | null
  artist: string | null
  genres: string[]
  status: SourceMangaStatus
  /** Chapters in the order the site lists them (newest-first on Madara sites). */
  chapters: SourceChapter[]
}

export interface SourceChapter {
  /** Chapter page URL. */
  url: string
  /** Display title, e.g. "354 - مشروع الطريق - العمق -". */
  title: string
  /** Numeric chapter number when the title starts with one ("354", "12.5"); null for special chapters. */
  number: number | null
  /** Release text as shown on the site ("منذ يوم واحد"), when present. */
  dateText: string | null
}

/** Page image URLs of one chapter, in reading order. */
export interface SourceChapterPages {
  chapterUrl: string
  images: string[]
  /** How large each page is according to the site, null where it does not say: room is kept for them before they arrive. */
  sizes?: ({ width: number; height: number } | null)[]
}

/** How large a picture of a site is, told as soon as its first bytes are here. */
export interface PictureSize {
  url: string
  width: number
  height: number
}

export type KnownSize = { width: number; height: number; stated?: true } | null

/** A page of browse/search results, with a pagination hint for the UI. */
export interface SourceListing {
  items: SourceMangaSummary[]
  /** True when the site has a next page (the caller may ask for page + 1). */
  hasMore: boolean
  /** The page these items came from (1-based). */
  page: number
}

/** A work the user follows from a web source; shown in "Currently following". */
export interface FollowedWork {
  sourceId: SourceId
  /** Canonical URL of the work on its site. */
  url: string
  title: string
  /** Cover image URL captured at follow time; null when the site had none. */
  thumbnail: string | null
  /** When the user started following it (ms since epoch). */
  followedAt: number
}

/** One chapter download in the queue, shown in the downloads list. */
export interface SourceDownloadJobState {
  id: string
  sourceId: SourceId
  /** Chapter URL on the site; also the dedupe key. */
  chapterUrl: string
  /** Title of the work the chapter belongs to. */
  seriesTitle: string
  /** Chapter title as shown on the site. */
  chapterTitle: string
  status: 'queued' | 'running' | 'done' | 'error'
  /** Total pages of the chapter; null until the site reports them. */
  pagesTotal: number | null
  pagesDone: number
  /** Folder the finished chapter was written to (done jobs only). */
  folder: string | null
  error: string | null
  createdAt: number
  updatedAt: number
}

/** What the renderer asks for when it queues one chapter download. */
export interface SourceDownloadRequest {
  sourceId: SourceId
  seriesTitle: string
  chapterTitle: string
  chapterUrl: string
  /** The site's chapter number; null for specials. */
  number: number | null
  /** Largest real chapter number of the work (specials are numbered above it). */
  maxRealNumber: number
}

/** The renderer-facing surface for web sources (merged into MangaShelfApi). */
export interface SourceApi {
  /** Every source the app ships with. */
  listSources(): Promise<SourceInfo[]>
  /** One page of a source's catalog (page 1 = the site's main listing). */
  browseSource(sourceId: SourceId, page: number): Promise<LookupResult<SourceListing>>
  /** Search a source for titles. */
  searchSource(sourceId: SourceId, query: string): Promise<LookupResult<SourceListing>>
  /** Full details (description, genres, status, chapters) of one work. */
  sourceManga(sourceId: SourceId, url: string): Promise<LookupResult<SourceMangaDetails>>
  /** Image URLs of one chapter's pages, in reading order. */
  sourceChapterPages(sourceId: SourceId, chapterUrl: string): Promise<LookupResult<SourceChapterPages>>
  /** One image (cover or page) fetched through the main process, as a data: URL. */
  sourceImage(url: string): Promise<LookupResult<string>>
  /** The page pictures on screen, then the ones after them: they are fetched in this order, before all others. Two empty lists = the reader was left. */
  wantPictures(now: string[], next: string[]): void
  /** Hand over a smaller copy of a cover the main process cannot open itself (WebP, AVIF); it is shown from then on. */
  keepSmallerPicture(url: string, width: number, bytes: Uint8Array): void
  /** What is known about the size of these pictures without asking the site; `stated` = only the site says so. */
  pictureSizes(urls: string[]): Promise<KnownSize[]>
  /** The size of a wanted picture, as soon as it is known. */
  onPictureSize(listener: (size: PictureSize) => void): () => void
  /** The pages of a chapter that was opened with an earlier day's list, when there are more or fewer of them by now. */
  onChapterPages(listener: (pages: SourceChapterPages) => void): () => void
  /** Pictures of sites kept on this computer. */
  getSitePictureStats(): Promise<EnhanceCacheStats>
  clearSitePictures(): Promise<EnhanceCacheStats>
  /** Queue one chapter download; a queued/running duplicate is not added twice. */
  downloadSourceChapter(request: SourceDownloadRequest): Promise<SourceDownloadJobState>
  /** Every job in the downloads list, oldest first. */
  listSourceDownloads(): Promise<SourceDownloadJobState[]>
  /** Cancel a queued or running download. */
  cancelSourceDownload(id: string): Promise<boolean>
  /** Choose the folder downloaded chapters are written to; resolves with the settings. */
  pickWebDownloadFolder(): Promise<AppSettings>
  /** Downloads-list updates while jobs run. */
  onSourceDownloadEvent(listener: (jobs: SourceDownloadJobState[]) => void): () => void
}
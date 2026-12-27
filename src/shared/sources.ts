/**
 * Sites: browse, read, and download manga, manhwa, manhua and novels from the
 * ones somebody has added, without visiting each of them separately.
 *
 * Shared types only, no network code. All requests happen in the main process;
 * the renderer sees these shapes through `window.mangaShelf` (SourceApi).
 */
import type { AheadState } from './keep-ahead'
import type { WorkKind } from './kinds'
import type { LookupResult } from './online'
import type { AppSettings, EnhanceCacheStats } from './types'

/** What a site is known by: "custom:<host it was added at>", or a short word where a list of sites gives it one. It never changes, even when the site moves. */
export type SourceId = string

/** A word that every object answers to is no id: it would be found in every table. */
export const isSourceId = (value: unknown): value is SourceId =>
  typeof value === 'string' && /^(?:custom:[a-z0-9.-]{3,253}|[a-z0-9][a-z0-9-]{1,40})$/.test(value) && !(value in {})

/** One site the app can browse. */
export interface SourceInfo {
  id: SourceId
  /** As it is called, e.g. "Hazelwood — البندق". */
  name: string
  /** Site home page; used to "open in browser" and to route image downloads. */
  baseUrl: string
  /** Primary language of the site content. */
  language: 'ar' | 'en' | 'multi'
  /** The site has a search that can be used. */
  hasSearch: boolean
  /** Its lists go by name or by chance and print no times: they do not say what is new. */
  undated?: true
  /** Its newest works stand on the first page alone, and the pages behind that are a catalog in another order: they say nothing about time. */
  newestApart?: true
  /** A site of novels: its chapters are text (SourceApi has no pages for them, see readNovelChapter). */
  novels?: boolean
  /** It has comics, and novels beside them: every work says which it is (`kind`), and its novels can be listed alone. */
  alsoNovels?: true
  /** It has closed for good, as a list of sites said and somebody agreed. */
  closed?: true
  /** It knows works by their names in every language. */
  everyName?: true
  /** When it calls a work a manga, it is one. */
  sureKinds?: true
  /** It says which chapters are in which volume, or has covers of volumes. */
  volumes?: true
}

/** Can novels be read there? */
export const hasNovels = (site: Pick<SourceInfo, 'novels' | 'alsoNovels'>): boolean => !!site.novels || !!site.alsoNovels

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
  /** When that chapter came out (ms), when the listing says so. */
  latestAt?: number
  /** The latest it can have been, where the listing only says "2 days ago" or names the day. */
  latestBy?: number
  /** Newer chapters than that one are there, and are sold: it is one of those that brought the work to the front. */
  sold?: true
  /** What the site says it is, when it says so. */
  kind?: WorkKind
  /** What else it is called there ("Attack on Titan", "進撃の巨人"), the English name first where the site says which it is. Only to find it by. */
  names?: string[]
  /** Its genres in the site's own words ("Romance", "رومانسي"), where its lists print them. */
  genres?: string[]
  /** The site marks it as one for adults. Some mark Berserk too: alone this says little. */
  adult?: true
  /** How the site rates its content: safe, suggestive, erotica or pornographic. */
  rating?: string
  /** The languages its chapters are in, on a site with many ("ar", "en", "pt-br"). */
  languages?: string[]
  /** So far a work must have come, by its age or by its end, on a site that says them. A lower chapter is an old one that was put up anew. */
  atLeast?: number
}

export type SourceMangaStatus = 'ongoing' | 'completed' | 'unknown'

/** Full details of one work, including its chapter list. */
export interface SourceMangaDetails extends SourceMangaSummary {
  description: string | null
  author: string | null
  artist: string | null
  genres: string[]
  status: SourceMangaStatus
  /** The language its chapters are read in here, on a site with many ("ar", "en"). */
  language?: string
  /** Its site means it when it calls a work a manga (SourceInfo.sureKinds). */
  sureKind?: true
  /** Chapters, the newest first. Reading order is made by chapter-order.ts. */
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
  /** The volume or part it stands in, as the site calls it (novels). */
  volume?: string
  /** Its language, on a site with many. */
  language?: string
  /** The site sells it, or opens it for everybody later: it cannot be read now. */
  locked?: true
}

/** Page image URLs of one chapter, in reading order. */
export interface SourceChapterPages {
  chapterUrl: string
  images: string[]
  /** How large each page is according to the site, null where it does not say: room is kept for them before they arrive. */
  sizes?: ({ width: number; height: number } | null)[]
  /** It has no pages because it is the chapter of a novel, on a site with both: its text is what is read. */
  text?: true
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
  /** What its site said it is when it was followed. A work that was read knows better (Series.workKind). */
  kind?: WorkKind
  /** Cover image URL captured at follow time; null when the site had none. */
  thumbnail: string | null
  /** When the user started following it (ms since epoch). */
  followedAt: number
  /** Its newest chapters at the last look (see new-chapters.ts): what is not among them is new. */
  seen?: string[]
  /** When its chapters were last looked at. */
  checkedAt?: number
  /** The site says it is finished: looked at rarely. */
  completed?: true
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
  /** Folder the finished chapter was written to (done jobs only; a novel's text is kept by the app). */
  folder: string | null
  /** The work's page on its site: the chapter belongs to that work in the library. */
  workUrl?: string
  /** The library has the work as a folder of the same name: the chapter becomes part of that series. */
  joins?: true
  /** The chapter of a novel: its text is kept by the app, and there is no folder. */
  novel?: true
  /** The site does not answer, asked for a pause, or sends no pictures: what waits for it goes on by itself. Said by the first of its chapters in the queue. */
  waitsFor?: 'answer' | 'pause' | 'pictures'
  error: string | null
  /** So many more chapters of this work were finished before it and have left the list since. */
  more?: number
  /** It failed because of the folder for downloads (not there, full, or closed to the app): it goes on once another one is chosen. */
  folderTrouble?: true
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
  /** The work's page on its site. */
  workUrl?: string
  /** The library has the work as a folder of the same name: the chapter becomes part of that series. */
  joins?: true
  /** The work is a novel. Without it a site that has both is asked chapter by chapter. */
  novel?: true
  /** Number of the chapter a special comes after, so that its folder stands there too. */
  after?: number
}

/** A chapter that was downloaded from a work read on a site: the same chapter, now also offline. */
export interface SavedChapter {
  /** An upscaled edition of its pages, which is read in their place. */
  better?: string
  sourceId: SourceId
  workUrl: string
  chapterUrl: string
  /** Where its pages are; null for a novel's chapter, whose text the app keeps itself. */
  folder: string | null
  /** It became part of a folder series of the same name; only the work's page on the site has to know that it is here. */
  joined?: true
  /** How many pages it has, for such a plain folder: no note in it says so. */
  pageCount?: number
  /** The address in the note in its folder, when the work went to another site since. */
  noted?: string
  /** Pages of it are damaged: it does not count as saved, and can be downloaded again. */
  torn?: true
  /** Its drive, or the whole folder for downloads, is not there at the moment (said by the list, never kept in it). */
  away?: true
}

/** A work goes to another site (see move-work.ts): what this computer has of it learns the new addresses. */
export interface SavedMove {
  from: { sourceId: SourceId; url: string }
  to: { sourceId: SourceId; url: string }
  novel?: true
  /** Address here, address there. A saved chapter that the other site does not have keeps its own. */
  chapters: [from: string, to: string][]
}

/** A work as the notes in its downloaded chapters tell it: these chapters, the newest first, and nothing else of its list. */
export interface SavedWork {
  sourceId: SourceId
  url: string
  title: string
  chapters: SavedWorkChapter[]
}

export interface SavedWorkChapter extends SourceChapter {
  folder: string
  /** Where it stands among the others: its number, or for an extra one just behind the chapter it came out after. */
  place: number
}

/** The renderer-facing surface for web sources (merged into MangaShelfApi). */
export interface SourceApi {
  /** Every source the app ships with. */
  listSources(): Promise<SourceInfo[]>
  /** One page of a source's catalog (page 1 = the site's main listing). `only` leaves its novels, on a site that has both. */
  browseSource(sourceId: SourceId, page: number, only?: 'novel'): Promise<LookupResult<SourceListing>>
  /** Search a source for titles; `only` as above. */
  searchSource(sourceId: SourceId, query: string, only?: 'novel', page?: number): Promise<LookupResult<SourceListing>>
  /** Full details (description, genres, status, chapters) of one work. */
  sourceManga(sourceId: SourceId, url: string): Promise<LookupResult<SourceMangaDetails>>
  /** Image URLs of one chapter's pages, in reading order. */
  sourceChapterPages(sourceId: SourceId, chapterUrl: string): Promise<LookupResult<SourceChapterPages>>
  /** One image (cover or page) fetched through the main process, as a data: URL. */
  sourceImage(url: string): Promise<LookupResult<string>>
  /** The page pictures on screen, then the ones after them: they are fetched in this order, before all others. Two empty lists = the reader was left. */
  wantPictures(now: string[], next: string[]): void
  /** Hand over a smaller copy of a cover the main process cannot open itself (WebP, AVIF); it is shown from then on. */
  keepSmallerPicture(url: string, width: number, bytes: Uint8Array): Promise<void>
  /** What is known about the size of these pictures without asking the site; `stated` = only the site says so. */
  pictureSizes(urls: string[]): Promise<KnownSize[]>
  /** The size of a wanted picture, as soon as it is known. */
  onPictureSize(listener: (size: PictureSize) => void): () => void
  /** The pages of a chapter that was opened with an earlier day's list, when there are more or fewer of them by now. */
  onChapterPages(listener: (pages: SourceChapterPages) => void): () => void
  /** Pictures of sites kept on this computer. */
  getSitePictureStats(): Promise<EnhanceCacheStats>
  clearSitePictures(): Promise<EnhanceCacheStats>
  /** The next chapters of what is being read, as far as they are here already (see keep-ahead.ts). */
  getKeepAhead(): Promise<AheadState>
  /** Have them ready, or not. */
  setKeepAhead(on: boolean): Promise<AppSettings>
  onKeepAhead(listener: (state: AheadState) => void): () => void
  /** Queue chapters of one work in one go; answers how many were added. One that waits or runs already is not added twice. */
  downloadSourceChapters(requests: SourceDownloadRequest[]): Promise<number>
  /** Try failed downloads again; pages that arrived are kept. Answers how many wait now. */
  retrySourceDownloads(ids: string[]): Promise<number>
  /** Downloaded chapters that are on disk now, of one work. Of all works, also those whose drive is away. */
  savedChapters(workUrl?: string): Promise<SavedChapter[]>
  /** What is saved or translated of these chapters belongs to another page of their work from now on. Answers with what was saved, the way back. */
  moveSavedChapters(move: SavedMove): Promise<SavedMove['chapters']>
  /** What their folders say of a work, for a library that does not know it, or has lost chapters of it; null when they say nothing. */
  savedWork(workUrl: string): Promise<SavedWork | null>
  /** What the sites list as changed last: one or two requests for many works. */
  newestOnSource(sourceId: SourceId): Promise<LookupResult<SourceListing>>
  /** Every job in the downloads list, oldest first. */
  listSourceDownloads(): Promise<SourceDownloadJobState[]>
  /** Cancel queued or running downloads, or clear failed ones away. Answers how many. */
  cancelSourceDownloads(ids: string[]): Promise<number>
  /** Choose the folder downloaded chapters are written to; resolves with the settings. */
  pickWebDownloadFolder(): Promise<AppSettings>
  /** Downloads-list updates while jobs run. */
  onSourceDownloadEvent(listener: (jobs: SourceDownloadJobState[]) => void): () => void
}
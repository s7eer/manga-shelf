import type { OpenBookPages } from './open-book'
import type { OpenedApi } from './opened'
import type { LanguagePrefs, TranslatePrefs } from './translate-prefs'
import type { ScreenHeight } from './upscale-size'
import type { Mend, MendRequest, MendsOfChapter } from './mends'
import type { TranslationSample, ChapterTranslation, PageArrival, TranslateReply, TranslateRequest, TranslationKey, TranslatorId, TranslatorStatus } from './translate'
import type { AniListMetadata, AniListMore, AniListProgressInput, AniListQuery, AniListSearchResult, AniListStatus, AniListSyncState } from './anilist'
import type { ComicVineStatus, CoverDownloadProgress, CoverDownloadResult, LookupResult, OnlineSearch, VolumeMapSource } from './online'
import type { CoversOnSites, CoverWish, SharpCovers, SharpWish, SplitOnSite, SplitWish } from './volume-lists'
import type { SourceApi, FollowedWork } from './sources'
import type { SiteApi } from './sites'
import type { AnimeApi } from './anime-stop'
import type { SiteListApi } from './list-look'
import type { SitesLeft } from './missing-sites'
import type { BackupApi } from './backup'
import type { CalendarApi } from './calendar/api'
import type { FeedApi } from './feed'
import type { NewChapter } from './new-chapters'
import type { WebOrigin } from './web-series'
import type { KnownKind, WorkKind } from './kinds'
import type { FileState } from './found-again'
import type { LanguageId } from './languages/index'
import type { LightChoice, LightMode } from './light-mode'
import type { LookChoice, LookState } from './look/choice'
import type { OwnDesign } from './look/own-design'
import type { TextMenu } from './text-menu'
import type { WorkView } from './work-view'
import type { NovelArrival, NovelRef, NovelText, NovelTranslateReply, NovelTranslateRequest, NovelTranslation } from './novel'
import type { KnownName } from './translate'
import type { TranslationFileApi } from './translation-file'
import type {
  DownloadChapter,
  DownloadFolder,
  DownloadFolderStatus,
  DownloadSeriesEvent,
  DownloadSource
} from './download-folders'

export type ReadingDirection = 'rtl' | 'ltr'
export type ReaderMode = 'spread' | 'single' | 'vertical'
export type FitMode = 'height' | 'width' | 'original'
/** How a chapter is stored: a PDF file, an archive of images, a folder of images, or text (a novel: see novel.ts). */
export type ChapterKind = 'pdf' | 'zip' | 'images' | 'text'

/** An alternate file for the same chapter (e.g. a colour edition). */
export interface Variant {
  name: string
  file: string
  /** Absent = 'pdf' (libraries saved before CBZ/folder support). */
  kind?: ChapterKind
  pageCount?: number
  /** 1-based page numbers that are wider than tall (pre-joined spreads). */
  widePages?: number[]
  /** How its pages lay in the book, where somebody shifted their pairs, and which ones are turned (see PageFacts). */
  sides?: string
  pairedFrom?: number[]
  turned?: string
  /**
   * Absolute folder or file for editions stored outside the series root (the
   * "upscaled" edition). Absent = `file` is relative to the series rootPath.
   */
  absolutePath?: string
}

export interface Chapter {
  /** Stable id within a series, e.g. "37" or "31.5". */
  key: string
  number: number
  label: string
  /** File (or folder) name relative to the series root. */
  file: string
  /** Absent = 'pdf' (libraries saved before CBZ/folder support). */
  kind?: ChapterKind
  /**
   * Absolute file or folder when the chapter lives outside the series root
   * (a chapter that arrived in a download folder). Absent = `file` is relative
   * to the series rootPath.
   */
  absolutePath?: string
  /** The volume its site puts it in, in the site's own words (novels). */
  volume?: string
  /**
   * It is saved here, and a site that does not list it any more takes it away no more than a file: the text of a novel, which the
   * app keeps itself, or pages from the site the work was on before (move-work.ts).
   */
  kept?: true
  variants: Variant[]
  pageCount?: number
  widePages?: number[]
  /** As for a Variant. */
  sides?: string
  pairedFrom?: number[]
  turned?: string
}

/** A folder of separately produced editions (for example a colour version). */
export interface EditionFolder {
  /** Shown on the reader's edition switch, e.g. "Color". */
  name: string
  /** Absolute path of the folder holding ch<key> folders or files (ch12.pdf, ch12.cbr). */
  path: string
}

/** Whether a configured edition folder is reachable right now. */
export interface EditionFolderStatus {
  path: string
  exists: boolean
  /** Chapter entries (folders/files) found in the edition folder. */
  chapterCount: number
}

export interface Series {
  id: string
  title: string
  rootPath: string
  /** Whole-number chapters per volume; null = groups of 10. */
  volumeMap: number[] | null
  /**
   * Where volumeMap came from. Absent in older libraries; a missing source with a
   * non-null map is treated as the reader's own split and never replaced.
   */
  volumeMapSource?: VolumeMapSource
  /**
   * The split goes by chapter number ("volume 2 is chapters 6 to 9"), as it always does for a work
   * from a site: it stays right while chapters arrive or are missing. Absent = chapters are counted.
   */
  volumesByNumber?: boolean
  spreadOffset: boolean
  readingDirection: ReadingDirection
  chapters: Chapter[]
  /** Chapters whose files are gone, perhaps only for now: what belongs to them waits here (see away-chapters.ts). */
  away?: Chapter[]
  /** External edition folders, scanned on add/rescan. Absent in older libraries. */
  editions?: EditionFolder[]
  /** More folders whose chapters belong to the work, looked at like its own (see more-folders.ts). */
  folders?: string[]
  /** Other names this series is known by (used to match downloads and online lookups). */
  aliases?: string[]
  /** Chapter keys that arrived after the work itself and were not opened yet (see news.ts). */
  newChapters?: string[]
  /** When the last of them arrived (ms). Absent = nothing did, or 1.9.3 or an older version marked them. */
  chaptersAt?: number
  /** "Mark the chapters before this one as read?" was offered: it is asked once for each work. */
  askedEarlier?: boolean
  /** Set when the series itself was created from a download folder. */
  downloadSource?: DownloadSource
  addedAt: number
  /** chapterKey → variant name the reader last chose for that chapter (absent = main file). */
  preferredVariants?: Record<string, string>
  /** volume number → custom cover file name in userData/covers (absent = page 1 of the volume). */
  customCovers?: Record<string, string>
  /** A missing book has no volume number. Its cover waits under its first chapter's key. */
  awayCovers?: Record<string, string>
  /** AniList metadata (synopsis, genres, authors, …) and sync preferences. */
  anilist?: AniListMetadata
  /** Read straight from a site: rootPath and every chapter's `file` are web addresses. */
  web?: WebOrigin
  /** Manga, manhwa, novel...: what it is and who said so. Absent = not known yet (see kinds.ts). */
  workKind?: KnownKind
  /** How the reader shows this work, as far as it was chosen for it (see work-view.ts). */
  view?: WorkView
}

export interface CoverCandidate {
  volume: number
  path: string
  file: string
}

/** Somewhere in a work. */
export interface Spot {
  chapterKey: string
  page: number
  /**
   * How far down that page reading stopped, 0 to 1, in a chapter that is read downwards: one picture of a
   * strip can be forty windows long. Absent = the top of the page.
   */
  share?: number
  /** null = the main file, otherwise a Variant name. */
  variant: string | null
}

/** Where reading stopped in a work. Reading moves it, looking around does not (see whereabouts.ts). */
export interface Progress extends Spot {
  updatedAt: number
  /** Nobody has read here yet, the chapter was only opened: the next one that is opened takes its place. */
  glance?: true
  /** Another place where they have read, further on or behind: the reader and the page of the work lead back there. */
  other?: Spot
}

export interface Bookmark {
  id: string
  /** Chapter.key the bookmark points at. */
  chapterKey: string
  page: number
  /** How far down that page, 0 to 1, in a chapter that is read downwards (see Progress). Absent = the top of the page. */
  share?: number
  /** null = the main file, otherwise a Variant name. */
  variant: string | null
  createdAt: number
}

export interface ReaderPrefs {
  mode: ReaderMode
  fit: FitMode
  zoom: number
}

export interface Library {
  version: 1
  series: Series[]
  progress: Record<string, Progress>
  /** seriesId → chapter keys that were read to the last page. */
  read: Record<string, string[]>
  /** seriesId → bookmarks in that series. One for each page of a chapter, several on a picture that is many windows long (see bookmarks.ts). */
  bookmarks: Record<string, Bookmark[]>
  readerPrefs: ReaderPrefs
  /** Works followed from web sources, most recently followed first. */
  followed: FollowedWork[]
  /** New chapters of followed works and of works on the shelf that are read on a site, for two weeks (see new-chapters.ts). */
  news: NewChapter[]
}

/** Result of scanning a folder (no cached metadata yet). */
export interface ScannedChapter {
  key: string
  number: number
  label: string
  file: string
  /** Absent = 'pdf'. */
  kind?: ChapterKind
  /** Absolute path when the chapter is outside the scanned series root (flat download files). */
  absolutePath?: string
  variants: { name: string; file: string; kind?: ChapterKind; absolutePath?: string }[]
  /** A text file that an earlier version cut in other places: the chapter of then in which this one begins. For keepChapterKeys, which takes it off. */
  was?: string
  /** On the first chapter of a book: files beside it that hold the same book once more and are not read. For keepChapterKeys, too. */
  alsoIn?: string[]
}

export interface ScanResult {
  rootPath: string
  folderName: string
  chapters: ScannedChapter[]
  /** A known default volume map for this folder, if any. */
  suggestedVolumeMap: number[] | null
  /** What the files themselves say: an e-book is a novel. */
  suggestedKind?: WorkKind
  /** Files in the folder that look like chapters or books but cannot be opened, by name. */
  skipped?: string[]
  /** How many folders inside were not looked at, because there are too many. */
  beyond?: number
  /** Loose page images beside chapters that were left out. */
  picturesLeft?: number
  /** Made of single files: their folder holds other things too, so it is never scanned as a whole. */
  loose?: boolean
  /** Covers taken out of books and stored already: volume number → file name (as Series.customCovers). */
  covers?: Record<string, string>
}

export interface LoadResult {
  library: Library
  /** File names (without directory) already present in the thumbnail cache. */
  thumbnails: string[]
  /** Series ids whose root folder is missing or cannot be opened right now. */
  missingSeries: string[]
  /** Cover files the library names that are not on the disk. */
  missingCovers: string[]
  /** A short, non-blocking notice such as "recovered from a backup". */
  notice?: string
  /** Works come from sites that are not here, and nobody removed them: an earlier version had these of its own, or their list was damaged. Said once. */
  sitesLeft?: SitesLeft
  /**
   * Set when no usable library exists. The renderer must show a blocking
   * screen and must not present an editable empty shelf.
   */
  recovery?: LibraryRecoveryInfo
}

/** An older copy of the library, as the list in Settings shows it. */
export interface LibraryCopy {
  id: string
  /** When the library was saved like this (ms). */
  savedAt: number
  works: number
  chapters: number
  /** From minutes ago, from before a day's first change, from before an update, from before going back to a copy, or put aside as unreadable. */
  why: 'recent' | 'day' | 'update' | 'replaced' | 'aside'
  /** This one was put in place, and nothing has changed since. */
  open?: true
}

export interface LibraryRecoveryInfo {
  blocked: true
  /** The library is whole, but a newer Manga Shelf saved it: only the update can open it. */
  newer?: true
  /** There are older copies that can be opened, but none so near that it was taken without a question. */
  olderCopies?: true
  /** Folder holding the damaged files (inside userData). */
  folder: string
  /** A complete sentence the recovery screen can show as-is. */
  message: string
  /**
   * Set when library.json is a legacy empty shelf without the intentional
   * marker. The user chooses between the offered backup and keeping it empty;
   * saves stay blocked until then.
   */
  emptyLibrary?: {
    canUseBackup: boolean
    /** Friendly date of the newest usable backup, when one exists. */
    backupDate?: string
  }
}

export interface WindowSettings {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

export interface AppSettings {
  gpuAcceleration: boolean
  window?: WindowSettings
  /** New series folders that appear in here are added to the library automatically. */
  autoImportFolder?: string
  /** Lower-cased names of subfolders of autoImportFolder that were already imported. */
  autoImportKnown?: string[]
  /** Folders written by a manga downloader; new chapters appear automatically. */
  downloadFolders?: DownloadFolder[]
  /** Where chapters downloaded from web sources are written. Absent = not chosen yet. */
  webDownloadFolder?: string
  /** The number of the drive it lies on, so that it is found under another letter (main/download-place.ts). */
  webDownloadDrive?: number
  /** Normalized downloader series name → library series id (remembered ambiguous choices). */
  downloadMappings?: Record<string, string>
  /** Where upscaled editions are written. Absent = "Manga Shelf Upscaled" next to Pictures, but never in OneDrive. */
  upscaleOutputFolder?: string
  /** A backup is written in here once a week (main/backup/weekly.ts). Absent = none is made by itself. */
  weeklyBackupFolder?: string
  /** Which Real-ESRGAN model chapter upscaling uses. Absent = anime video v3 at 2×. */
  upscaleModel?: UpscalerModelChoice
  /** Look up covers and volume splits for newly imported series without asking. */
  autoLookupOnline: boolean
  autoUpdate: boolean
  /** Reader toggle: sharpen the pages being read with the AI upscaler. Absent = off. */
  enhanceWhileReading?: boolean
  /** Which AI account translates chapters. Absent = not used yet. */
  translator?: TranslatorId
  /** The language chapters are translated into. Absent = Arabic. */
  translateInto?: LanguageId
  /** How translated chapters sound and look in Arabic. Absent = the usual choices. */
  translate?: LanguagePrefs
  /** The same for English. */
  translateEn?: LanguagePrefs
  /** The screen height pages are upscaled for. Absent = the screen the app is on. */
  upscaleFor?: ScreenHeight
  /** Leave out shadows, blur and movement, and do less ahead of time. Absent = the app decides by the PC (light-mode.ts). */
  lightMode?: 'on' | 'off'
  /** The design of the app and its colour (shared/look). Absent = the standard one. */
  look?: LookChoice
  /** The chapter where the anime of a work stopped is marked. Absent = it is. */
  animeStops?: false
  /** Chapters of what is read on sites that are to be here before their reader; 0 = none. Absent = the usual number (keep-ahead.ts). */
  keepAhead?: number
  /** AniList application client id (from anilist.co/settings/developer). Not a secret. */
  anilistClientId?: string
  /** The connected AniList account, remembered so Settings can show it without a request. */
  anilistUserName?: string
  anilistUserId?: number
}

export type UpdateStatus =
  | { kind: 'disabled'; message: string }
  | { kind: 'idle' | 'checking' | 'up-to-date' }
  | { kind: 'downloading'; percent: number }
  | { kind: 'ready' | 'available'; version: string; dismissed: boolean }
  | { kind: 'failed'; message: string }

export interface UpdateSnapshot {
  currentVersion: string
  automatic: boolean
  status: UpdateStatus
}

/** One page of a CBZ/ZIP or image-folder chapter, as listed by the main process. */
export interface ImagePage {
  /** manga:// URL that serves the image bytes. */
  url: string
  /** Read from the image header; absent when the header could not be parsed. */
  width?: number
  height?: number
}

export interface PageList {
  pages: ImagePage[]
  /** Only counted: the archive was not unpacked for this, so the sizes of its pages are not known. */
  packed?: boolean
}

export type UpscalerModel = 'realesr-animevideov3' | 'realesrgan-x4plus-anime'
/** realesr-animevideov3 supports 2/3/4; realesrgan-x4plus-anime is x4 only. */
export type UpscalerScale = 2 | 3 | 4
/** The two choices offered in Settings: x2 anime video or x4 anime plus. */
export type UpscalerModelChoice = 'animevideov3' | 'x4plus-anime'
/** Output format for a job. Defaults to the input's own format. */
export type UpscaleOutputFormat = 'png' | 'jpg' | 'webp'

export interface UpscalerStatus {
  available: boolean
  gpuName?: string
  /** Friendly explanation when `available` is false. */
  reason?: string
}

export interface UpscaleSettings {
  outputFolder: string
  /** The chosen screen, or null to follow the one the app is on. */
  screen: ScreenHeight | null
  /** The screen the app is on now. */
  ownScreen: ScreenHeight
  model: UpscalerModelChoice
  status: UpscalerStatus
}

export interface UpscaleJob {
  /** Caller-chosen id used to cancel the job and match progress events. */
  id: string
  /** Absolute paths of the page images, in reading order. */
  inputs: string[]
  /** Absolute output folder. Created if missing; never the pages' own folder. */
  outputDir: string
  /** Defaults to realesr-animevideov3 (fast, made for anime line art). */
  model?: UpscalerModel
  /** Defaults to 2. realesrgan-x4plus-anime only supports 4. */
  scale?: UpscalerScale
  /** A scale for each input, in place of the one above. */
  scales?: UpscalerScale[]
  /** Write every page in this format instead of keeping each input's format. */
  format?: UpscaleOutputFormat
  /**
   * Reader work ("Enhance while reading"): runs before queued chapter jobs, is
   * never paused while the reader renders, and several pages share one tool run.
   */
  interactive?: boolean
}

export interface UpscaleFileResult {
  input: string
  output: string | null
  ok: boolean
  error?: string
  /** The tool works, but cannot open this picture: trying again would bring the same. */
  unreadable?: true
}

export interface UpscaleJobResult {
  id: string
  cancelled: boolean
  files: UpscaleFileResult[]
  /** Set when the job as a whole failed (every page failed). */
  error?: string
}

export type UpscalePhase = 'running' | 'file-done' | 'file-error' | 'done' | 'cancelled' | 'failed'

export interface UpscaleProgress {
  id: string
  phase: UpscalePhase
  /** 0-based index of the page being processed. */
  fileIndex: number
  fileCount: number
  /** Absolute path of the current page, null for job-level events. */
  file: string | null
  /** 0–100 for the current page. */
  fileProgress: number
  /** 0–100 for the whole job. */
  progress: number
  output?: string
  error?: string
  /** 1 = the page is being tried a second time after a tool crash. */
  attempt?: number
}

/* ---------- chapter upscaling feature ---------- */

export type UpscaleJobStatus = 'queued' | 'running' | 'paused' | 'done' | 'failed'
export type UpscaleJobStage = 'extracting' | 'upscaling' | 'saving'

/** One chapter upscale job, as shown in the top-bar jobs panel. */
export interface UpscaleJobState {
  id: string
  seriesId: string
  seriesTitle: string
  chapterKey: string
  chapterLabel: string
  sourceKind: ChapterKind
  /** Final folder of the upscaled image edition. */
  outputDir: string
  /** Page count of the source chapter, once known. */
  pageCount: number | null
  /** 0-based page currently being extracted or upscaled. */
  fileIndex: number
  /** Pages known so far (the full count once extraction has finished). */
  fileCount: number
  /** 0–100 for the chapter. */
  progress: number
  status: UpscaleJobStatus
  stage?: UpscaleJobStage
  error?: string
  /** 1-based source pages the tool could not upscale. In a finished edition they are as they were. */
  failedPages?: number[]
  /** True while the engine is paused because the reader is rendering pages. */
  paused?: boolean
  createdAt: number
  updatedAt: number
}

/** Sent to the renderer by the main process when a PDF page must be rendered. */
export interface UpscalePdfPageRequest {
  requestId: string
  jobId: string
  /** manga://file/… URL of the PDF. */
  sourceUrl: string
  /** 1-based page. */
  page: number
}

export interface UpscalePdfPageResult {
  pageCount: number
  png: Uint8Array
}

/* ---------- Enhance while reading ---------- */

/** The renderer asks for the pages on screen (first) and the next pages in reading order. */
export interface EnhanceRequest {
  /** Bumped by the renderer on every chapter switch or toggle; older work is dropped. */
  generation: number
  /** manga:// source URL of the open chapter (file, zip or img host). */
  sourceUrl: string
  /** 1-based pages, most important first. */
  pages: number[]
  /** How many of `pages` are on screen right now. */
  visibleCount: number
}

export type EnhancePageStatus = 'ready' | 'failed' | 'skipped'

export interface EnhancePageResult {
  sourceUrl: string
  page: number
  status: EnhancePageStatus
  /** manga://enhanced/<name> when ready. */
  url?: string
  error?: string
}

export interface EnhanceReply {
  generation: number
  /** Pages answered right away (already in the cache, or impossible to enhance). */
  results: EnhancePageResult[]
  /** Pages queued for the upscaler; each arrives later as an EnhanceEvent. */
  queued: number[]
}

export type EnhanceEvent =
  | { type: 'page'; generation: number; result: EnhancePageResult }
  | { type: 'cleared' }

export interface EnhanceCacheStats {
  bytes: number
  count: number
  capBytes: number
}

export interface MangaShelfApi extends SourceApi, SiteApi, SiteListApi, CalendarApi, AnimeApi, FeedApi, BackupApi, TranslationFileApi, OpenedApi {
  /** One picker for all; the purpose only changes what stands above it. */
  pickFolder(purpose?: 'edition' | 'backups' | 'moved'): Promise<string | null>
  /** editions: configured edition folders to include in this scan (read-only). novel: the work is one already, so only books are looked for. */
  scanFolder(path: string, editions?: EditionFolder[], novel?: boolean): Promise<ScanResult>
  /** Let the person choose single comics and books; their paths go to scanChosen. */
  pickFiles(): Promise<string[]>
  /** What chosen or dropped files and folders hold, each work as a scan of its own. */
  scanChosen(paths: string[], editions?: EditionFolder[]): Promise<ScanResult[]>
  /** Which of these files and folders are still there, in the same order (see found-again.ts). `inHaste`: somebody waits, so a drive that is slow to answer counts as away. */
  fileStates(paths: string[], inHaste?: boolean): Promise<FileState[]>
  /** Read-only check that configured edition folders are present; never throws for a missing folder. */
  checkEditionFolders(editions: EditionFolder[]): Promise<EditionFolderStatus[]>
  loadLibrary(): Promise<LoadResult>
  /** allowEmpty is set only for the explicit "removed the last series" save. */
  saveLibrary(library: Library, allowEmpty?: boolean): Promise<void>
  /** Synchronous save used while the window is unloading; false means it was not written. */
  saveLibrarySync(library: Library, allowEmpty?: boolean): boolean
  /** Explicitly replace a damaged library with a new empty one (confirmed by the user). */
  startEmptyLibrary(): Promise<string>
  /** Legacy empty library: restore the backup offered by the recovery screen. */
  useRecoveryBackup(): Promise<void>
  /** Legacy empty library: accept the empty shelf (writes the intentional-empty marker). */
  keepEmptyLibrary(): Promise<void>
  /** Older copies of the library, the newest first. */
  listLibraryCopies(): Promise<LibraryCopy[]>
  /** Put an older copy in place of the library; what is there now is kept as a copy. Load the library again afterwards. */
  goBackToLibraryCopy(id: string): Promise<void>
  /** Open userData in Explorer so the user can inspect the kept files. */
  openLibraryFolder(): Promise<void>
  /** The quit-time save failed and the window stays open; show the save-error notice. */
  onFinalSaveFailed(listener: (message: string) => void): () => void
  saveThumbnail(name: string, bytes: Uint8Array): Promise<string>
  setFullscreen(on: boolean): Promise<boolean>
  copyText(text: string): Promise<void>
  /** Into the field that has the focus. */
  paste(): void
  deleteMarked(): void
  /** The right mouse button, or the menu key, on a field or on marked text. */
  onTextMenu(listener: (menu: TextMenu) => void): () => void
  onFullscreenChange(listener: (on: boolean) => void): () => void
  onMinimizedChange(listener: (minimized: boolean) => void): () => void
  getSettings(): Promise<AppSettings>
  setGpuAcceleration(on: boolean): Promise<AppSettings>
  /** Whether light mode is on, answered at once: the window asks before it draws anything. */
  startsLight(): boolean
  getLightMode(): Promise<LightMode>
  setLightMode(choice: LightChoice): Promise<LightMode>
  /** The design that was chosen and what Windows says, answered at once: the window asks before it draws anything. */
  lookNow(): LookState
  setLook(choice: LookChoice): Promise<LookState>
  /** The design somebody has copied as text; null when it is anything else. */
  pasteLook(): Promise<OwnDesign | null>
  /** Another design was chosen, or Windows changed. */
  onLookChange(listener: (state: LookState) => void): () => void
  /** Turn the automatic online lookup for newly imported series on or off. */
  setAutoLookupOnline(on: boolean): Promise<AppSettings>
  /** Mark the chapter where the anime of a work stopped, or not. */
  setAnimeStops(on: boolean): Promise<AppSettings>
  getUpdateStatus(): Promise<UpdateSnapshot>
  onUpdateStatus(listener: (snapshot: UpdateSnapshot) => void): () => void
  setAutoUpdate(on: boolean): Promise<void>
  checkForUpdate(): Promise<void>
  dismissUpdate(): Promise<void>
  restartForUpdate(): Promise<void>
  openUpdateRelease(): Promise<void>
  relaunch(): void
  /** The folder of a work has to be read again. `changed`: files and chapter folders in it that are other ones now, as far as that is known. */
  onFolderChanged(listener: (rootPath: string, changed: string[]) => void): () => void
  /** These folders of works are not there any more: renamed, moved, or gone with their drive. */
  onFoldersGone(listener: (rootPaths: string[]) => void): () => void
  /** A work is opened. When its folder holds other chapters than the library knows, onFolderChanged tells. */
  lookIntoFolder(rootPath: string): void
  pickCoverImage(): Promise<string | null>
  pickCoverFolder(): Promise<string | null>
  /** Copy an image into userData/covers; returns the stored file name. */
  importCover(seriesId: string, volume: number, path: string): Promise<string>
  scanCoverFolder(path: string): Promise<CoverCandidate[]>
  /** The library does not need this cover any more. The file goes once no copy of the library names it either. */
  removeCover(name: string): Promise<void>
  /** Absolute path of a dropped file (drag and drop). */
  pathForFile(file: File): string
  /** Pages of an archive or an image folder (absolute path), in reading order. `quietly`: never unpack anything for it. */
  listPages(kind: 'zip' | 'images', path: string, quietly?: boolean): Promise<PageList>
  /** Ask for an auto-import folder; resolves to the saved settings, or null when cancelled. */
  pickAutoImportFolder(): Promise<AppSettings | null>
  /** Turn auto-import off (null) or point it at a folder. */
  setAutoImportFolder(path: string | null): Promise<AppSettings>
  /** A new series folder appeared in the auto-import folder. */
  onAutoImport(listener: (scan: ScanResult) => void): () => void
  /** The renderer has loaded the library and can receive auto-imports. */
  autoImportReady(): void
  /** Folders in it that look like photos or documents and are therefore not added. */
  getAutoImportLeftOut(): Promise<string[]>
  onAutoImportLeftOut(listener: (names: string[]) => void): () => void

  /* Download folders (HakuNeko, Mihon/Tachiyomi, Suwayomi, …). */
  /** Configured folders with their detected layout and whether they are reachable now. */
  getDownloadFolders(): Promise<DownloadFolderStatus[]>
  /** Ask for a download folder and link it; resolves to the settings, or null when cancelled. */
  pickDownloadFolder(): Promise<AppSettings | null>
  removeDownloadFolder(path: string): Promise<AppSettings>
  /** Remember which library series a downloader series name belongs to. */
  setDownloadMapping(name: string, seriesId: string): Promise<AppSettings>
  /** Forget the remembered matches so the next ambiguous download asks again. */
  clearDownloadMappings(): Promise<AppSettings>
  /** Re-read one downloaded series (used by "Rescan folder" for flat download series). */
  rescanDownloadSeries(source: DownloadSource): Promise<DownloadChapter[]>
  /** Complete chapters appeared in a linked download folder. */
  onDownloadSeries(listener: (event: DownloadSeriesEvent) => void): () => void
  /** A download folder connected, disconnected or its contents changed. */
  onDownloadFolders(listener: (statuses: DownloadFolderStatus[]) => void): () => void
  /** The folder for downloads was moved, or its drive has another letter: what lay in the one lies in the other, except for the folders in `left`. */
  onDownloadsMoved(listener: (from: string, to: string, left: string[]) => void): () => void

  /* Online lookup ("smart add"). Network requests run in the main process. */
  /** Whether a ComicVine key is saved (the key itself never comes back). */
  getComicVineStatus(): Promise<ComicVineStatus>
  saveComicVineKey(key: string): Promise<LookupResult<ComicVineStatus>>
  removeComicVineKey(): Promise<ComicVineStatus>
  /** Test a typed key, or the saved key when null. */
  testComicVineKey(key: string | null): Promise<LookupResult<true>>
  /** Open the ComicVine page where a free key is created, in the browser. */
  openComicVineSignup(): void
  /** Cover candidates (with a key) and the Wikipedia volume split, together. */
  searchOnline(title: string): Promise<OnlineSearch>
  /** Volume numbers that have a cover in a ComicVine volume. */
  listOnlineVolumes(volumeId: number): Promise<LookupResult<number[]>>
  /** Download covers into userData/covers; names are returned, nothing is applied. */
  downloadCovers(jobId: string, volumeId: number, seriesPrefix: string, volumes: number[]): Promise<LookupResult<CoverDownloadResult>>
  cancelDownload(jobId: string): void
  onDownloadProgress(listener: (progress: CoverDownloadProgress) => void): () => void
  /** Small copies of covers that came from a site, swapped for the full pictures. */
  sharpenCovers(wish: SharpWish): Promise<LookupResult<SharpCovers>>
  /**
   * Covers for volumes that have none yet, from those of one's own sites that have some: ComicVine
   * often lists only volume 1. They are stored and returned, nothing is applied.
   */
  findMissingCovers(wish: CoverWish): Promise<LookupResult<CoversOnSites>>
  /**
   * Which chapters are in which volume, as one of one's own sites says it, checked against the
   * folder's chapters. Nothing is applied; null means no trustworthy answer.
   */
  findVolumeSplit(wish: SplitWish): Promise<LookupResult<SplitOnSite | null>>

  /* AniList: metadata needs no account; progress sync uses an optional token. */
  /** Weekly-cached metadata lookup; match is null when the reader should choose an entry. */
  lookupAniList(query: AniListQuery): Promise<LookupResult<AniListSearchResult>>
  /** Use the entry the reader picked in the "Choose the right AniList entry" dialog. */
  chooseAniListEntry(query: AniListQuery, mediaId: number): Promise<LookupResult<AniListSearchResult>>
  /** Country, key art, colour and recommendations of entries that were looked up before these were asked for, by id. */
  getAniListMore(ids: number[]): Promise<LookupResult<Record<string, AniListMore>>>
  getAniListStatus(): Promise<AniListStatus>
  /** The client id of the reader's AniList app (digits only, not a secret). */
  saveAniListClientId(clientId: string): Promise<LookupResult<AniListStatus>>
  /** Validate and store an implicit-grant token (safeStorage), like the ComicVine key. */
  connectAniList(token: string): Promise<LookupResult<AniListStatus>>
  disconnectAniList(): Promise<AniListStatus>
  /** Open AniList's authorize page in the browser; the token is pasted back in Settings. */
  openAniListAuthorize(): Promise<LookupResult<true>>
  /** Open an https page (AniList entry, developer settings) in the default browser. */
  openExternal(url: string): void
  /** Report finished chapters; the main process debounces, queues offline and never lowers progress. */
  queueAniListProgress(input: AniListProgressInput): Promise<void>
  /** Forget an unsent update (the series was removed or its "Don't sync" switch was turned on). */
  cancelAniListProgress(seriesId: string): Promise<void>
  onAniListSync(listener: (state: AniListSyncState) => void): () => void

  getUpscalerStatus(): Promise<UpscalerStatus>
  cancelUpscale(id: string): Promise<boolean>
  onUpscaleProgress(listener: (progress: UpscaleProgress) => void): () => void

  /* Chapter upscaling: queue, persistence, per-chapter progress. */
  getUpscaleJobs(): Promise<UpscaleJobState[]>
  /** Queue a chapter's main file (PDF, CBZ/ZIP or image folder) for upscaling. */
  startChapterUpscale(seriesId: string, chapterKey: string): Promise<UpscaleJobState>
  retryUpscale(id: string): Promise<UpscaleJobState>
  onUpscaleJobs(listener: (jobs: UpscaleJobState[]) => void): () => void
  getUpscaleSettings(): Promise<UpscaleSettings>
  /** Ask for an output folder; resolves to the saved settings, or null when cancelled. */
  pickUpscaleOutputFolder(): Promise<UpscaleSettings | null>
  setUpscaleModel(model: UpscalerModelChoice): Promise<UpscaleSettings>
  setUpscaleScreen(screen: ScreenHeight | null): Promise<UpscaleSettings>
  /** One JPEG page through the upscaler with the chosen model, to look at in the settings. */
  tryUpscale(jpeg: Uint8Array): Promise<Uint8Array>
  /** The renderer is ready to render PDF pages for queued jobs. */
  upscaleReady(): void
  onUpscalePageRequest(listener: (request: UpscalePdfPageRequest) => void): () => void
  provideUpscalePage(requestId: string, pageCount: number, png: Uint8Array): Promise<boolean>
  failUpscalePage(requestId: string, message: string): void
  /** The reader is rendering pages: pause the engine between pages to keep reading smooth. */
  setUpscaleReading(active: boolean): void

  /* Enhance while reading: per-page AI upscaling with a cache in userData. */
  setEnhanceWhileReading(on: boolean): Promise<AppSettings>
  requestEnhance(request: EnhanceRequest): Promise<EnhanceReply>
  /** Drop all queued and running enhance work (toggle off, leaving the reader). */
  cancelEnhance(): void
  onEnhanceEvent(listener: (event: EnhanceEvent) => void): () => void
  getEnhanceCacheStats(): Promise<EnhanceCacheStats>
  clearEnhanceCache(): Promise<EnhanceCacheStats>

  /* Translation through the reader's own Claude Code or Codex. */
  getTranslatorStatus(): Promise<TranslatorStatus>
  chooseTranslator(id: TranslatorId): Promise<void>
  /** How translations look and sound: in the language chosen, or in `language`. */
  getTranslatePrefs(language?: LanguageId): Promise<TranslatePrefs>
  /** Saves some of the choices; answers with all of them. */
  setTranslatePrefs(change: Partial<TranslatePrefs>): Promise<TranslatePrefs>
  /** The choices changed, in this or in another window. */
  onTranslatePrefsChanged(listener: (prefs: TranslatePrefs) => void): () => void
  /** With the title of its work, names that were corrected since are written the way the names book has them now. */
  loadTranslation(key: TranslationKey, work?: string): Promise<ChapterTranslation | null>
  saveTranslation(key: TranslationKey, translation: ChapterTranslation): Promise<void>
  /** Also drops the names that chapter brought to its work. */
  forgetTranslation(key: TranslationKey, work: string): Promise<void>
  translatePages(request: TranslateRequest): Promise<TranslateReply>
  /** Pages of a request that is out, before the rest of its answer is there. */
  onPageArrival(listener: (arrival: PageArrival) => void): () => void
  cancelTranslation(): void
  /** One bubble anew: the lines for the piece of the page that was sent. */
  mendBubble(request: MendRequest): Promise<TranslateReply>
  /** The mended lines of a chapter, which lie beside its translation. */
  loadMends(key: TranslationKey, work?: string): Promise<MendsOfChapter>
  /** All of them, in the place of those that were kept. */
  saveMends(key: TranslationKey, mends: readonly Mend[], work?: string): Promise<MendsOfChapter>
  /** A translation with its mended lines, as the reader shows it. */
  loadMendedTranslation(key: TranslationKey, work?: string): Promise<ChapterTranslation | null>
  /** The last pages read of a work, as Home shows them. */
  loadOpenBook(seriesId: string): Promise<OpenBookPages | null>
  saveOpenBook(seriesId: string, pages: OpenBookPages): Promise<void>
  /** The picture of a page, from the reader's menu: onto the clipboard (PNG or JPEG)... */
  copyPicture(picture: Uint8Array): Promise<void>
  /** ...into a file the person chooses (null when they changed their mind)... */
  savePicture(name: string, picture: Uint8Array): Promise<string | null>
  /** ...or as the cover of a volume: the name it is stored under in userData/covers. */
  coverFromPicture(seriesId: string, volume: number, picture: Uint8Array): Promise<string>
  /* Novels (see novel.ts). */
  readNovelChapter(ref: NovelRef): Promise<LookupResult<NovelText>>
  translateNovel(request: NovelTranslateRequest): Promise<NovelTranslateReply>
  /** Paragraphs of the part being translated, before the rest of it is there. */
  onNovelArrival(listener: (arrival: NovelArrival) => void): () => void
  cancelNovelTranslation(): void
  loadNovelTranslation(key: string, language: LanguageId): Promise<NovelTranslation | null>
  saveNovelTranslation(key: string, translation: NovelTranslation, language: LanguageId): Promise<void>
  forgetNovelTranslation(key: string, work: string, language: LanguageId): Promise<void>
  /** The same chapters lie in other files from now on (keys as above): what was translated goes along. `copy`: the first file is still read as well. */
  carryNovelTranslations(moved: [from: string, to: string, copy: boolean][]): Promise<void>
  /** The names book of a work (shared by its manga and its novel), and correcting a name in it; null takes it out. */
  getWorkNames(work: string, language: LanguageId): Promise<KnownName[]>
  setWorkName(work: string, name: string, written: string | null, language: LanguageId): Promise<KnownName[]>
  /** A work got another title: the names in its book go along. */
  carryWorkNames(from: string, to: string): Promise<void>
  /** Open the page of the Windows settings where voices for reading aloud are added. */
  openSpeechSettings(): void
  loadTranslationSample(language: LanguageId): Promise<TranslationSample | null>
  saveTranslationSample(sample: TranslationSample, language: LanguageId): Promise<void>
}

export const emptyLibrary = (): Library => ({
  version: 1,
  series: [],
  progress: {},
  read: {},
  bookmarks: {},
  readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 },
  followed: [],
  news: []
})

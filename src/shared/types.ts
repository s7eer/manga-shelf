import type { ComicVineStatus, CoverDownloadProgress, CoverDownloadResult, LookupResult, OnlineSearch } from './online'

export type ReadingDirection = 'rtl' | 'ltr'
export type ReaderMode = 'spread' | 'single' | 'vertical'
export type FitMode = 'height' | 'width' | 'original'

/** An alternate file for the same chapter (e.g. a colour edition). */
export interface Variant {
  name: string
  file: string
  pageCount?: number
  /** 1-based page numbers that are wider than tall (pre-joined spreads). */
  widePages?: number[]
}

export interface Chapter {
  /** Stable id within a series, e.g. "37" or "31.5". */
  key: string
  number: number
  label: string
  /** File name relative to the series root. */
  file: string
  variants: Variant[]
  pageCount?: number
  widePages?: number[]
}

export interface Series {
  id: string
  title: string
  rootPath: string
  /** Whole-number chapters per volume; null = groups of 10. */
  volumeMap: number[] | null
  spreadOffset: boolean
  readingDirection: ReadingDirection
  chapters: Chapter[]
  addedAt: number
  /** chapterKey → variant name the reader last chose for that chapter (absent = main file). */
  preferredVariants?: Record<string, string>
  /** volume number → custom cover file name in userData/covers (absent = page 1 of the volume). */
  customCovers?: Record<string, string>
}

export interface CoverCandidate {
  volume: number
  path: string
  file: string
}

export interface Progress {
  chapterKey: string
  page: number
  /** null = the main file, otherwise a Variant name. */
  variant: string | null
  updatedAt: number
}

export interface Bookmark {
  id: string
  /** Chapter.key the bookmark points at. */
  chapterKey: string
  page: number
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
  /** seriesId → bookmarks in that series. One bookmark per chapter page. */
  bookmarks: Record<string, Bookmark[]>
  readerPrefs: ReaderPrefs
}

/** Result of scanning a folder (no cached metadata yet). */
export interface ScannedChapter {
  key: string
  number: number
  label: string
  file: string
  variants: { name: string; file: string }[]
}

export interface ScanResult {
  rootPath: string
  folderName: string
  chapters: ScannedChapter[]
  /** A known default volume map for this folder, if any. */
  suggestedVolumeMap: number[] | null
}

export interface LoadResult {
  library: Library
  /** File names (without directory) already present in the thumbnail cache. */
  thumbnails: string[]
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
}

export interface MangaShelfApi {
  pickFolder(): Promise<string | null>
  scanFolder(path: string): Promise<ScanResult>
  loadLibrary(): Promise<LoadResult>
  saveLibrary(library: Library): Promise<void>
  /** Synchronous save used while the window is unloading. */
  saveLibrarySync(library: Library): void
  saveThumbnail(name: string, bytes: Uint8Array): Promise<string>
  setFullscreen(on: boolean): Promise<boolean>
  onFullscreenChange(listener: (on: boolean) => void): () => void
  getSettings(): Promise<AppSettings>
  setGpuAcceleration(on: boolean): Promise<AppSettings>
  relaunch(): void
  onFolderChanged(listener: (rootPath: string) => void): () => void
  pickCoverImage(): Promise<string | null>
  pickCoverFolder(): Promise<string | null>
  /** Copy an image into userData/covers; returns the stored file name. */
  importCover(seriesId: string, volume: number, path: string): Promise<string>
  scanCoverFolder(path: string): Promise<CoverCandidate[]>
  removeCover(name: string): Promise<void>
  /** Absolute path of a dropped file (drag and drop). */
  pathForFile(file: File): string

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
}

export const emptyLibrary = (): Library => ({
  version: 1,
  series: [],
  progress: {},
  read: {},
  bookmarks: {},
  readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }
})

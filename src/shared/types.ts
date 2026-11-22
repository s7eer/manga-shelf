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
  /** Series ids whose root folder is missing or cannot be opened right now. */
  missingSeries: string[]
  /** A short, non-blocking notice such as "recovered from a backup". */
  notice?: string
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
  /** Synchronous save used while the window is unloading; false means it was not written. */
  saveLibrarySync(library: Library): boolean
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
}

export const emptyLibrary = (): Library => ({
  version: 1,
  series: [],
  progress: {},
  read: {},
  bookmarks: {},
  readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }
})

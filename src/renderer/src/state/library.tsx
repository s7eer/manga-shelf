import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Bookmark, Chapter, Library, LibraryRecoveryInfo, Progress, ReaderPrefs, ReadingDirection, ScanResult, Series, Variant } from '../../../shared/types'
import { emptyLibrary } from '../../../shared/types'
import { isOngoing, withSyncChoice, type AniListCover, type AniListMetadata, type AniListProgressInput } from '../../../shared/anilist'
import { pairFacts, withFacts, type PageFacts } from '../../../shared/page-facts'
import { rememberAway } from '../../../shared/away-chapters'
import { bookmarkAt } from '../../../shared/bookmarks'
import type { FollowedWork, SavedChapter, SourceDownloadJobState } from '../../../shared/sources'
import { addNews, lookedAt, newsOf, withOpened, type Look, type NewChapter } from '../../../shared/new-chapters'
import { isForLater, type VolumeMapSource } from '../../../shared/online'
import type { SitesLeft } from '../../../shared/missing-sites'
import type {
  DownloadChapter,
  DownloadFolderStatus,
  DownloadSeriesEvent,
  DownloadSource
} from '../../../shared/download-folders'
import { arrivedSinceRemoval, downloadNamesOf, matchDownloadSeries, normalizeAliases, removedNow, takesDownloads, wasRemoved } from '../../../shared/download-folders'
import { chaptersFrom, filesOf, isFolderOfWork, moveOut, placeDownloads } from '../../../shared/download-import'
import { withMovedFolder } from '../../../shared/moved-downloads'
import { ArrivalNotes } from '../../../shared/arrivals'
import { findAgain, isAgain, worksLike, type LostFiles } from '../../../shared/found-again'
import { inOrder } from '../../../shared/more-folders'
import { knownVolumeMap } from '../../../shared/known-series'
import { joinBooks, keepChapterKeys, pathKey, volumesOfBooks, withoutEditions } from '../../../shared/chapter-list'
import { isLoose, looseSource } from '../../../shared/loose-files'
import { liesIn, placedAt } from '../../../shared/moved-work'
import { isOfText } from '../../../shared/novel'
import { inReadingOrder } from '../../../shared/scan-rules'
import { mergeVariantLists, variantSourcePath, withUpscaledVariant } from '../../../shared/variants'
import { ACTION_NOTICE_MS, showNotice, type NoticeAction } from '../components/Notices'
import { presentError } from '../../../shared/errors'
import { withMovedSites, type SiteMove } from '../../../shared/site-moves'
import { seriesVolumes, volumesWithoutCover, type Volume } from '../../../shared/volumes'
import { betterKind, isNovel, kindFromPage, type KnownKind } from '../../../shared/kinds'
import { splitOutgrown } from '../../../shared/auto-lookup'
import { withChapters, withHonestNews, withNews, withoutNews, withoutReadNews } from '../../../shared/news'
import { markChapters, unmarkChapters } from '../../../shared/marks'
import { atNewAddress, isShelved, mergeWebChapters, nameFromUrl, oldestFirst, sameChapters, withoutComicFindings, withoutReturned, withSavedChapters, type WebWorkInfo } from '../../../shared/web-series'
import { movedLibrary, placesIn, takeBackMove, type WorkMove } from '../../../shared/move-work'
import { isSamePlace } from '../../../shared/whereabouts'
import { scanAgain } from '../pdf/metadataScanner'
import { setKnownThumbnails, setMissingCovers, setPageCountListener, clearFailedThumbnails, coversStored, withCoversHere } from '../pdf/thumbnails'
import { FEW, isAnswered, isNobodyThere, notesOfAdded, notesOfLate, notesOfLookedUp, notesOfWaiting, type Added, type Leads, type LookedUp, type Note, type Silence } from './added-notes'
import { useCarriedTranslations } from './carry-there'
import { sayLastWords } from './last-words'
import { findOnDisk, lostFilesOf, takeAgain, tellMoved, type Moved } from './found-again'
import { Gather } from './gather'
import { lookAtWork, scanWork } from './scan-work'
import { openOnlineReview } from './online-review'
import { openAniListPicker } from './anilist-picker'
import { aniListQuery } from './anilist-query'
import { requestOpenSeries } from './open-series'
import { sharpenCovers } from './sharp-covers'
import { runSeriesOnline, type OnlinePipelineContext } from './online-pipeline'
import { useVolumeChecks } from './volume-checks'
import { noteAnswered, noteWaiting, useWaitingLookups } from './waiting-lookups'

export type ChapterMeta = PageFacts

export interface AddSeriesOptions {
  aliases?: string[]
  downloadSource?: DownloadSource
  /** Where the volume map came from (known map, online split, or the reader). */
  volumeMapSource?: VolumeMapSource
}

/** A downloaded series name that is like one in the library, or stands there twice. */
export interface DownloadMatchRequest {
  name: string
  folder: string
  chapterCount: number
  /** True for the first sweep after linking the folder. */
  initial: boolean
  candidates: { id: string; title: string; rootPath: string }[]
  /** The names are only alike: it is more likely a work of its own. */
  similar: boolean
  /** The series that holds chapters of it now (they were put there without asking, before 1.9.4). */
  inside: string | null
}

export interface LibraryActions {
  /** customCovers: covers already stored in userData/covers (online lookup), volume → file name. */
  addSeries(scan: ScanResult, title: string, volumeMap: number[] | null, customCovers?: Record<string, string>, options?: AddSeriesOptions): Series
  /** Add complete chapters from a download folder. A second copy of a chapter becomes an edition of it, or its file when that one is `lost`. Never moves any file. */
  addDownloadedChapters(seriesId: string, chapters: DownloadChapter[], lost?: LostFiles): { added: number; editions: number; replaced: number }
  /**
   * Chapters downloaded from a work read on a site: the same chapters, now also on disk.
   * The work goes on the shelf. Returns how many were not known as saved, or null when
   * the work is not in the library.
   */
  attachSaved(workUrl: string, saved: SavedChapter[]): { id: string; added: number } | null
  /** The reader opened a downloaded chapter: it is no longer marked new. */
  markChapterSeen(seriesId: string, chapterKey: string): void
  updateSeries(id: string, patch: Partial<Omit<Series, 'id'>>): void
  /** The same for a change that goes by what the work is at that moment. */
  changeSeries(id: string, change: (series: Series) => Series): void
  /** Somebody or something says what this work is; the surer answer stays (see kinds.ts). */
  learnKind(id: string, fresh: KnownKind): void
  /** `kept`: the folder is empty all of a sudden, so its chapters stayed. */
  rescanSeries(id: string, scan: ScanResult, options?: RescanOptions): { added: number; removed: number; kept?: true }
  /**
   * Point a series whose folder moved at a fresh scan (same chapter files are merged). Returns an undo, for a folder that was the wrong one.
   * `lost`: its chapters whose files are gone, where that was looked for. `source`: the download folder it lies in now.
   */
  relocateSeries(id: string, scan: ScanResult, options?: { lost?: ReadonlySet<string>; source?: DownloadSource }): () => void
  removeSeries(id: string): void
  /** Home and the list of what is read on sites leave a work out until it is read on; nothing of it is lost. Returns an undo. */
  takeOffHome(id: string): () => void
  setProgress(seriesId: string, progress: Omit<Progress, 'updatedAt'>): void
  markRead(seriesId: string, chapterKey: string): void
  /** Mark chapters as read, or as not read, by hand; the place moves along (see marks.ts). Returns an undo, good for as long as a notice stands. */
  setRead(seriesId: string, chapterKeys: readonly string[], read: boolean): () => void
  setChapterMeta(seriesId: string, chapterKey: string, variant: string | null, meta: ChapterMeta): void
  /** Add or replace the "Upscaled" edition of a chapter (a finished job). */
  applyUpscaledEdition(seriesId: string, chapterKey: string, outputDir: string, pageCount?: number, widePages?: number[]): void
  /** `at`: how far down the page, read downwards, and how near to that another bookmark is the same one (see bookmarks.ts). */
  toggleBookmark(seriesId: string, chapterKey: string, page: number, variant: string | null, at?: { share: number; reach: number }): void
  removeBookmark(seriesId: string, id: string): void
  /** The series as it is this moment (for work that outlives a render). */
  seriesById(id: string): Series | undefined
  /** Set (or clear with null) a volume's custom cover; the old file is let go of. */
  setCustomCover(seriesId: string, volume: number, name: string | null): void
  /**
   * Apply online covers and/or a volume split in one update. Returns an undo function
   * that restores the previous map, its source and covers (used by the automatic
   * lookup notice and "Update volume split").
   */
  applyOnlineInfo(seriesId: string, info: { volumeMap?: number[]; volumeMapSource?: VolumeMapSource; volumesByNumber?: boolean; covers?: Record<string, string>; anilist?: AniListMetadata }): () => void
  /** Store AniList metadata (and its cover only when the reader has none, or that of the entry it had before). */
  applyAniListInfo(seriesId: string, metadata: AniListMetadata, cover?: AniListCover | null): void
  /**
   * Look up AniList info for one series. Applies certain matches; otherwise shows the
   * "Choose AniList entry" notice (auto) or opens the picker (announce/force).
   */
  refreshAniList(seriesId: string, options?: { force?: boolean; announce?: boolean; silent?: boolean }): Promise<{ applied: boolean; message: string; unanswered?: true }>
  /** Send the current read marks of every synced series (after connecting AniList). */
  syncAniListProgress(): void
  setReaderPrefs(patch: Partial<ReaderPrefs>): void
  markSeriesMissing(id: string, missing: boolean): void
  /**
   * Remember a work read on a site: added (off the shelf) the first time, then kept up to
   * date. Returns its series id and how many chapters are new since the last look.
   */
  saveWebWork(work: WebWorkInfo, prefs?: { readingDirection: ReadingDirection; spreadOffset: boolean }): { id: string; added: number }
  /** Put a remembered web work on the shelf and look up its volumes and covers. */
  shelveWebWork(id: string): void
  /** Start following a web work; an existing follow of the same URL is refreshed and moved to the top. */
  followWork(work: Omit<FollowedWork, 'followedAt'>): void
  /** Stop following the work at this URL (no-op when it is not followed). */
  unfollowWork(url: string): void
  /** Some sites have another address by the list of sites: what is followed or read there goes along (shared/site-moves.ts). */
  goAlong(moves: readonly SiteMove[]): void
  /** The chapters of works on sites were looked at: when, what was new, and what a followed work has now. */
  noteLooks(looks: Look[], found: NewChapter[]): void
  /** New chapters that were opened, or that the user knows about. */
  openNews(chapterUrls: readonly string[]): void
  /** A site moved: what is followed there points at its new address. */
  moveFollowedSite(sourceId: string, baseUrl: string): void
  /** Read or follow this work on another site from now on (shared/move-work.ts). Returns an undo that keeps what was read since. */
  moveWork(move: WorkMove): () => void
}

export interface BulkLookupProgress {
  running: boolean
  done: number
  total: number
  updated: number
  review: number
}

interface LibraryContextValue extends LibraryActions {
  library: Library
  ready: boolean
  /** Set when the library could not be opened at all; saving stays blocked. */
  loadError: string | null
  retryLoad(): void
  /** A short notice when a background save fails; the app keeps retrying. */
  saveError: string | null
  retrySave(): void
  /** A short recovery/damage notice for the top of the window. */
  storageNotice: string | null
  dismissNotice(): void
  /** Works are here, and their sites are not (sites/SitesLeft.tsx). */
  sitesLeft: SitesLeft | null
  dismissSites(): void
  /** Set when no usable library exists; the whole window shows the recovery screen. */
  recovery: LibraryRecoveryInfo | null
  /** Explicitly confirmed by the user on the recovery screen. */
  startEmptyLibrary(): Promise<void>
  /** Legacy empty library: use the offered backup. */
  useRecoveryBackup(): Promise<void>
  /** Legacy empty library: accept the empty shelf. */
  keepEmptyLibrary(): Promise<void>
  /** Put an older copy of the library in its place. What is open now is saved first and kept as a copy. */
  goBackToCopy(id: string): Promise<void>
  /** Writes what has changed, and is done when it is on the disk. Throws when that does not work. */
  saveNow(): Promise<void>
  /** `put` places another library where this one is. Nothing of this one is saved from then on, unless `put` fails. The window has to load the library again. */
  replaceLibrary(put: () => Promise<void>): Promise<void>
  openLibraryFolder(): void
  missingSeries: ReadonlySet<string>
  /** Progress of "Find online info for all series", or the last summary (null before it runs). */
  bulkLookup: BulkLookupProgress | null
  findOnlineInfoForAll(): void
  /** Add a work that was found on disk, the way auto-import does: with a notice, and its volumes and covers looked up. */
  importSeries(scan: ScanResult): Promise<Series | null>
  /** Saved chapters that a work of the library does not list (any more) come back into its list: the notes in their folders say what they are. */
  bringBackSaved(workUrl: string): Promise<void>
  /** Works that are read from another place now: said once for all that come in a row. */
  noteMoved(moved: Moved): void
  /** Looks whether the files of a work are still there, and says so on its page and card when they are not. */
  checkFiles(id: string): Promise<void>
  /** Set when a downloaded series could match more than one library series. */
  downloadMatch: DownloadMatchRequest | null
  /** The user picked a series, chose "new", or dismissed the dialog (null). */
  resolveDownloadMatch(choice: string | 'new' | null): void
}

export const LibraryContext = createContext<LibraryContextValue | null>(null)

/** Space between automatic lookups: ComicVine rate-limits fast clients. */
const AUTO_LOOKUP_GAP_MS = 1200
const sleep = (ms: number): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve, ms) })
/** A folder that comes back is filled file by file. Longer than this without a new one: that is all there is. */
const FILLING_MS = 8000

export const hasBackend = (): boolean => typeof window !== 'undefined' && !!window.mangaShelf

const newId = (title: string) => {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'series'
  return `${slug}-${crypto.randomUUID().slice(0, 6)}`
}

/** What AniList is told of a work. */
const progressOf = (series: Series, { id, chapters, status }: AniListMetadata, readKeys: string[]): AniListProgressInput => ({
  seriesId: series.id, mediaId: id, chapterNumbers: series.chapters.map((chapter) => chapter.number), readKeys, totalChapters: chapters, ongoing: isOngoing(status)
})

export interface RescanOptions {
  /** Edition labels whose old variants must be dropped when the fresh scan no longer finds them. */
  dropVariantNames?: string[]
  /** Files and chapter folders that are other ones now, in full or as seen from the folder of the work: their pages are counted anew. */
  changed?: readonly string[] | 'all'
  /** Chapters whose file is gone, and for which the scan can name another one. */
  lost?: ReadonlySet<string>
  /** The folder of the work is not there, or empty all of a sudden: only what lies elsewhere was looked at. */
  stillMissing?: boolean
}

/** Chapters without the place where their file no longer is: they are known by name and number, as those that vanished from the folder of their work. */
const withoutPlaces = (series: Series, has: (chapter: Chapter) => boolean): Series => (series.chapters.some((chapter) => chapter.absolutePath && has(chapter))
  ? { ...series, chapters: series.chapters.map((chapter) => { if (!chapter.absolutePath || !has(chapter)) return chapter; const { absolutePath: _gone, ...rest } = chapter; return rest }) }
  : series)

/** Merge a fresh scan with cached page metadata, matching by file name (or external path). */
function mergeChapters(old: Chapter[], found: ScanResult, options: RescanOptions = {}): Chapter[] {
  const scan = { ...found, chapters: keepChapterKeys(old, withoutEditions(old, found.chapters, found.rootPath), found.rootPath) }
  const byFile = new Map<string, PageFacts>()
  const byExternal = new Map<string, PageFacts>()
  /** The chapter itself: by its file, or by its number when the file was renamed. */
  const chapterByFile = new Map(old.map((chapter) => [chapter.file, chapter]))
  const chapterByKey = new Map(old.map((chapter) => [chapter.key, chapter]))
  for (const chapter of old) {
    byFile.set(chapter.file, chapter)
    for (const variant of chapter.variants) {
      byFile.set(variant.file, variant)
      if (variant.absolutePath) byExternal.set(variant.absolutePath.toLowerCase(), variant)
    }
  }
  const { changed = [] } = options
  const others = new Set(changed === 'all' ? [] : changed.map((name) => (/^(?:[a-z]:|\\\\)/i.test(name) ? name : variantSourcePath(scan.rootPath, name)).toLowerCase()))
  /** What was counted. Without its wide pages a chapter counts as not looked through, and its number of pages stands until it is. */
  const factsOf = ({ file, absolutePath }: Pick<Variant, 'file' | 'absolutePath'>, known: PageFacts = {}): PageFacts => {
    const isOther = changed === 'all' || others.has(variantSourcePath(scan.rootPath, file, absolutePath).toLowerCase())
    return { pageCount: known.pageCount, widePages: isOther ? undefined : known.widePages, ...(isOther ? {} : pairFacts(known)) }
  }
  const drop = new Set((options.dropVariantNames ?? []).map((name) => name.trim().toLowerCase()).filter(Boolean))
  const scannedFiles = new Set(scan.chapters.map((chapter) => chapter.file))
  const merged = scan.chapters.map((chapter) => {
    const cached = byFile.get(chapter.file)
    const variants = chapter.variants.map((variant): Variant => {
      const { pageCount, widePages, ...pairs } = factsOf(variant, variant.absolutePath ? byExternal.get(variant.absolutePath.toLowerCase()) : byFile.get(variant.file))
      return {
        ...variant,
        ...(pageCount !== undefined ? { pageCount } : {}),
        ...(widePages !== undefined ? { widePages } : {}),
        ...pairs
      }
    })
    // Editions outside the series root (upscaled chapters, configured edition folders)
    // are not all visible to a folder scan. Dropping a configured label that the scan
    // did not find is what makes a disconnected edition fall back to the main file.
    const renamed = chapterByKey.get(chapter.key)
    const oldChapter = chapterByFile.get(chapter.file) ?? (renamed && !scannedFiles.has(renamed.file) ? renamed : undefined)
    const ownPath = pathKey(variantSourcePath(scan.rootPath, chapter.file, chapter.absolutePath))
    const kept = mergeVariantLists(variants, oldChapter?.variants).filter((variant) => {
      // What was an extra version can be the chapter now.
      if (variant.absolutePath && pathKey(variant.absolutePath) === ownPath) return false
      const label = variant.name.toLowerCase()
      if (!drop.has(label)) return true
      return variants.some((item) => item.name.toLowerCase() === label)
    })
    return { ...chapter, ...factsOf(chapter, cached ?? oldChapter), variants: kept }
  })
  if (scan.suggestedKind === 'novel') return joinBooks(scan.rootPath, old, merged)
  // Downloaded chapters live outside the series folder, so a scan of that folder
  // cannot see them. Keep them; only the download watcher adds or changes them.
  const scannedKeys = new Set(scan.chapters.map((chapter) => chapter.key))
  const external = old.filter((chapter) => chapter.absolutePath && !scannedKeys.has(chapter.key) && !scannedFiles.has(chapter.file))
  if (!external.length) return merged
  return inReadingOrder([...merged, ...external], scan.folderName)
}

/** Folders are looked at for many reasons. When nothing in them is new, the work stays the same object: nothing is saved or drawn again. */
const unlessSame = (series: Series, next: Series): Series => (JSON.stringify(next) === JSON.stringify(series) ? series : next)

/** Single files share their folder with other works, so each work of them goes by its name too. */
const importKeyOf = (scan: ScanResult): string => (scan.loose ? `${scan.rootPath}|${scan.folderName}` : scan.rootPath).toLowerCase()

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [library, setLibrary] = useState<Library>(emptyLibrary)
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [storageNotice, setStorageNotice] = useState<string | null>(null)
  const [sitesLeft, setSitesLeft] = useState<SitesLeft | null>(null)
  const [recovery, setRecovery] = useState<LibraryRecoveryInfo | null>(null)
  const [missingSeries, setMissingSeries] = useState<ReadonlySet<string>>(() => new Set())
  const [reloadToken, setReloadToken] = useState(0)
  const latest = useRef(library)
  const missingNow = useRef(missingSeries)
  missingNow.current = missingSeries
  /** Every library change bumps this; savedRevision tracks what is on disk. */
  const revision = useRef(0)
  const savedRevision = useRef(0)
  const saving = useRef(false)
  const blocked = useRef(false)
  /** Set only by removeSeries when the last series is removed, so the main process may save an empty shelf. */
  const allowEmptySave = useRef(false)
  const retryCount = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const retryTimer = useRef<number | undefined>(undefined)
  const [bulkLookup, setBulkLookup] = useState<BulkLookupProgress | null>(null)
  /** One automatic lookup runs at a time, whether it came from auto-import or Settings. */
  const lookupLock = useRef<Promise<unknown>>(Promise.resolve())
  /** Last read-list signature sent to AniList per series, so unchanged marks are not re-queued. */
  const anilistSignatures = useRef(new Map<string, string>())
  /** Works that were marked by hand a moment ago, each with the timer that ends the wait (see setRead). */
  const heldMarks = useRef(new Map<string, number>())
  const [marksSettled, setMarksSettled] = useState(0)
  const [downloadMatch, setDownloadMatch] = useState<DownloadMatchRequest | null>(null)
  const downloadChoice = useRef<((choice: string | 'new' | null) => void) | null>(null)
  const downloadQueue = useRef<DownloadSeriesEvent[]>([])
  const downloadRunning = useRef(false)
  /** Downloads whose question was closed: they, and what arrives of them later, wait for "Choose now" or the next start. */
  const unanswered = useRef(new Map<string, DownloadSeriesEvent>())
  const unavailableDownloadFolders = useRef(new Set<string>())

  /** Ask once which library series a downloaded series belongs to. */
  const askDownloadMatch = useCallback((request: DownloadMatchRequest): Promise<string | 'new' | null> =>
    new Promise((resolveChoice) => {
      // A second question replaces the first; the old one must not hang its queue.
      downloadChoice.current?.(null)
      downloadChoice.current = resolveChoice
      setDownloadMatch(request)
    }), [])

  const resolveDownloadMatch = useCallback((choice: string | 'new' | null) => {
    const resolveChoice = downloadChoice.current
    downloadChoice.current = null
    setDownloadMatch(null)
    resolveChoice?.(choice)
  }, [])

  useEffect(() => {
    let cancelled = false
    setReady(false)
    setLoadError(null)
    const fail = (error: unknown) => {
      if (cancelled) return
      blocked.current = true
      setLoadError(presentError(error).message)
      setReady(true)
    }

    if (!hasBackend()) {
      if (import.meta.env.DEV) {
        // Browser preview only: the demo shelf never ships in the packaged app.
        void import('./mock').then(({ mockLibrary }) => {
          if (cancelled) return
          const demo = mockLibrary()
          latest.current = demo
          setLibrary(demo)
          setReady(true)
        }).catch(fail)
      } else {
        fail(new Error('Manga Shelf could not start because a required file is missing. Install the app again.'))
      }
      return () => { cancelled = true }
    }

    // What changes until the library has arrived belongs to the one before it.
    blocked.current = true
    void window.mangaShelf.loadLibrary().then(({ library: stored, thumbnails, missingSeries: missing, missingCovers, notice, sitesLeft: left, recovery: blockedRecovery }) => {
      if (cancelled) return
      const loaded = withHonestNews(stored)
      setKnownThumbnails(thumbnails)
      setMissingCovers(missingCovers)
      latest.current = loaded
      setLibrary(loaded)
      setMissingSeries(new Set(missing))
      setStorageNotice(notice ?? null)
      setSitesLeft(left ?? null)
      setRecovery(blockedRecovery ?? null)
      // A damaged library must never become an editable empty shelf.
      blocked.current = !!blockedRecovery
      revision.current = 0
      savedRevision.current = 0
      setReady(true)
    }).catch(fail)
    return () => { cancelled = true }
  }, [reloadToken])

  const retryLoad = useCallback(() => {
    blocked.current = false
    setLoadError(null)
    setReady(false)
    setRecovery(null)
    setReloadToken((value) => value + 1)
  }, [])

  const startEmptyLibrary = useCallback(async () => {
    if (!hasBackend()) return
    await window.mangaShelf.startEmptyLibrary()
    blocked.current = false
    allowEmptySave.current = false
    setRecovery(null)
    setReady(false)
    setSaveError(null)
    setStorageNotice(null)
    setReloadToken((value) => value + 1)
  }, [])

  const finishRecoveryChoice = useCallback(() => {
    blocked.current = false
    allowEmptySave.current = false
    setRecovery(null)
    setReady(false)
    setSaveError(null)
    setStorageNotice(null)
    setReloadToken((value) => value + 1)
  }, [])

  const useRecoveryBackup = useCallback(async () => {
    if (!hasBackend()) return
    await window.mangaShelf.useRecoveryBackup()
    finishRecoveryChoice()
  }, [finishRecoveryChoice])

  const keepEmptyLibrary = useCallback(async () => {
    if (!hasBackend()) return
    await window.mangaShelf.keepEmptyLibrary()
    finishRecoveryChoice()
  }, [finishRecoveryChoice])

  const openLibraryFolder = useCallback(() => {
    if (!hasBackend()) return
    void window.mangaShelf.openLibraryFolder().catch((error) => {
      console.error('Could not open the library folder', error)
    })
  }, [])

  const runSave = useCallback(async () => {
    window.clearTimeout(timer.current)
    window.clearTimeout(retryTimer.current)
    retryTimer.current = undefined
    if (!hasBackend() || blocked.current || saving.current) return
    if (savedRevision.current === revision.current) {
      setSaveError(null)
      return
    }
    saving.current = true
    const targetRevision = revision.current
    const snapshot = latest.current
    const allowEmpty = allowEmptySave.current
    let failed = false
    try {
      await window.mangaShelf.saveLibrary(snapshot, allowEmpty)
      savedRevision.current = targetRevision
      if (snapshot.series.length === 0) allowEmptySave.current = false
      retryCount.current = 0
      setSaveError(null)
    } catch (error) {
      failed = true
      retryCount.current += 1
      setSaveError(presentError(error).message)
      const delay = Math.min(15000, 1000 * 2 ** Math.min(retryCount.current, 4))
      retryTimer.current = window.setTimeout(() => { retryTimer.current = undefined; void runSave() }, delay)
    } finally {
      saving.current = false
      if (!failed && savedRevision.current !== revision.current) {
        timer.current = window.setTimeout(() => { void runSave() }, 250)
      }
    }
  }, [])

  const flush = useCallback(() => { void runSave() }, [runSave])

  const retrySave = useCallback(() => {
    window.clearTimeout(retryTimer.current)
    retryTimer.current = undefined
    retryCount.current = 0
    setSaveError(null)
    void runSave()
  }, [runSave])

  const saveNow = useCallback(async () => {
    for (let tries = 0; tries < 100 && !blocked.current && savedRevision.current !== revision.current; tries++) {
      void runSave()
      await sleep(50)
    }
    if (!blocked.current && savedRevision.current !== revision.current) throw new Error('Your latest changes could not be saved, so nothing was changed. Try again.')
  }, [runSave])

  const replaceLibrary = useCallback(async (put: () => Promise<void>) => {
    await saveNow()
    const wasBlocked = blocked.current
    blocked.current = true
    try {
      await put()
    } catch (error) {
      blocked.current = wasBlocked
      flush()
      throw error
    }
  }, [saveNow, flush])

  const goBackToCopy = useCallback(async (id: string) => {
    await replaceLibrary(() => window.mangaShelf.goBackToLibraryCopy(id))
    finishRecoveryChoice()
    blocked.current = true
  }, [replaceLibrary, finishRecoveryChoice])

  // The quit-time save failed and the user chose to keep the app open. Make
  // the in-window save-error notice visible so Retry is one click away.
  useEffect(() => {
    if (!hasBackend()) return
    return window.mangaShelf.onFinalSaveFailed((message) => {
      setSaveError(message || 'Your latest changes are still in this window and were not saved.')
    })
  }, [])

  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      sayLastWords()
      window.clearTimeout(timer.current)
      window.clearTimeout(retryTimer.current)
      if (!hasBackend() || blocked.current) return
      // A debounced or in-flight save may not have reached disk yet.
      if (savedRevision.current === revision.current) return
      const allowEmpty = allowEmptySave.current
      try {
        if (window.mangaShelf.saveLibrarySync(latest.current, allowEmpty)) {
          savedRevision.current = revision.current
          if (latest.current.series.length === 0) allowEmptySave.current = false
          return
        }
      } catch (error) {
        console.error('The final library save failed', error)
      }
      // Keep the window open. The main process shows Retry / Quit without saving.
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [])

  const update = useCallback((recipe: (draft: Library) => Library) => {
    setLibrary((previous) => {
      const next = recipe(previous)
      if (next === previous) return previous
      latest.current = next
      revision.current += 1
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 250)
      return next
    })
  }, [flush])

  const markSeriesMissing = useCallback((id: string, missing: boolean) => {
    setMissingSeries((old) => {
      if (old.has(id) === missing) return old
      const next = new Set(old)
      if (missing) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  /** A change that changes nothing leaves the library as it is, so nothing is saved or drawn again. What was read is never new. */
  const mapSeries = useCallback((id: string, fn: (series: Series) => Series) =>
    update((lib) => {
      const at = lib.series.findIndex((series) => series.id === id)
      const next = at < 0 ? undefined : withoutReadNews(fn(lib.series[at]), lib.read[id])
      return next && next !== lib.series[at] ? { ...lib, series: lib.series.with(at, next) } : lib
    }), [update])

  /** AniList is never lowered, so it hears of marks only when their notice, and Undo with it, is gone. */
  const holdMarks = useCallback((seriesId: string) => {
    window.clearTimeout(heldMarks.current.get(seriesId))
    heldMarks.current.set(seriesId, window.setTimeout(() => {
      heldMarks.current.delete(seriesId)
      setMarksSettled((count) => count + 1)
    }, ACTION_NOTICE_MS + 1000))
  }, [])

  /** This entry of AniList is the work. */
  const applyAniListInfo = useCallback((seriesId: string, metadata: AniListMetadata, cover?: AniListCover | null): void => {
    if (cover) coversStored([cover.name])
    if (cover?.instead && cover.instead !== cover.name && hasBackend()) void window.mangaShelf.removeCover(cover.instead)
    mapSeries(seriesId, (series) => {
      const next: Series = { ...series, anilist: withSyncChoice(metadata, series.anilist) }
      const covers = series.customCovers ?? {}
      const isBare = !Object.keys(withCoversHere(series).customCovers ?? {}).length
      if (cover && (isBare || (cover.instead && covers[String(cover.volume)] === cover.instead))) next.customCovers = { ...covers, [String(cover.volume)]: cover.name }
      return next
    })
  }, [mapSeries])

  /** Queues the automatic lookup of a series (set below, once the queue exists). */
  const startLookup = useRef<(seriesId: string) => void>(() => {})
  /** Its downloaded files stay on disk and must not bring it back at the next start (set below). */
  const rememberRemoved = useRef<(seriesId: string) => void>(() => {})

  const actions = useMemo<LibraryActions>(() => ({
    addSeries(scan, title, volumeMap, customCovers, options) {
      const aliases = normalizeAliases(options?.aliases)
      const source = options?.downloadSource ?? looseSource(scan)
      const series: Series = {
        id: newId(title),
        title: title.trim() || scan.folderName,
        rootPath: scan.rootPath,
        volumeMap,
        spreadOffset: false,
        readingDirection: 'rtl',
        chapters: mergeChapters([], scan),
        addedAt: Date.now(),
        ...(volumeMap && options?.volumeMapSource ? { volumeMapSource: options.volumeMapSource } : {}),
        ...(aliases.length ? { aliases } : {}),
        ...(source ? { downloadSource: { ...source } } : {}),
        ...(customCovers && Object.keys(customCovers).length ? { customCovers: { ...customCovers } } : {}),
        ...(scan.suggestedKind ? { workKind: { kind: scan.suggestedKind, from: 'file' as const } } : {})
      }
      update((lib) => ({ ...lib, series: [...lib.series, series] }))
      return series
    },
    addDownloadedChapters(seriesId, chapters, lost) {
      const series = latest.current.series.find((item) => item.id === seriesId)
      const nothing = { added: 0, editions: 0, replaced: 0 }
      if (!series || !chapters.length) return nothing
      const placed = placeDownloads(series, chapters, lost?.paths)
      if (!placed.added.length && !placed.editions.length && !placed.replaced) return nothing
      mapSeries(seriesId, (current) => withChapters(current, placeDownloads(current, chapters, lost?.paths).chapters))
      clearFailedThumbnails()
      return { added: placed.added.length, editions: placed.editions.length, replaced: placed.replaced }
    },
    attachSaved(workUrl, saved) {
      // Null: the text of a novel, which the app keeps itself.
      const folders = new Map(saved.flatMap((entry) => (entry.torn ? [] : [[entry.chapterUrl, entry.folder]])))
      const series = latest.current.series.find((item) => item.web?.url === workUrl)
      if (!series) {
        // It went to another site since: they are its chapters all the same, and no new work.
        const paths = new Set(folders.values())
        const moved = latest.current.series.find(({ web, chapters }) => web && (web.before?.url === workUrl || chapters.some((chapter) => chapter.absolutePath && paths.has(chapter.absolutePath))))
        return moved ? { id: moved.id, added: 0 } : null
      }
      const fresh = series.chapters.filter((chapter) => folders.has(chapter.file) && (folders.get(chapter.file) === null ? !chapter.kept : chapter.absolutePath !== folders.get(chapter.file)))
      const shelve = !series.web!.shelved
      if (fresh.length || shelve) {
        mapSeries(series.id, (current) => ({
          ...current,
          chapters: current.chapters.map((chapter) => {
            const folder = folders.get(chapter.file)
            return folder ? { ...chapter, absolutePath: folder, kind: 'images' as const } : folder === null ? { ...chapter, kept: true as const } : chapter
          }),
          ...(shelve ? { addedAt: Date.now(), web: { ...current.web!, shelved: true } } : {})
        }))
        if (shelve) startLookup.current(series.id)
      }
      return { id: series.id, added: fresh.length }
    },
    markChapterSeen(seriesId, chapterKey) {
      const series = latest.current.series.find((item) => item.id === seriesId)
      if (!series?.newChapters?.includes(chapterKey)) return
      mapSeries(seriesId, (current) => withoutNews(current, new Set([chapterKey])))
    },
    updateSeries(id, patch) {
      mapSeries(id, (series) => ({ ...series, ...patch }))
    },
    changeSeries(id, change) {
      mapSeries(id, (series) => unlessSame(series, change(series)))
    },
    learnKind(id, fresh) {
      mapSeries(id, (series) => {
        const workKind = betterKind(series.workKind, fresh)
        return workKind === series.workKind || (workKind?.kind === series.workKind?.kind && workKind?.from === series.workKind?.from) ? series : { ...series, workKind }
      })
    },
    rescanSeries(id, scan, options) {
      const before = latest.current.series.find((s) => s.id === id)
      // A folder that is empty all of a sudden is a drive or a copy in trouble: its chapters, their
      // places and enlarged editions stay, and the work says that its folder is not there.
      if (!scan.chapters.length && before?.chapters.some((chapter) => !chapter.absolutePath)) {
        markSeriesMissing(id, true)
        return { added: 0, removed: 0, kept: true }
      }
      const oldFiles = new Set(before?.chapters.map((c) => c.file) ?? [])
      const newFiles = new Set(withoutEditions(before?.chapters ?? [], scan.chapters, scan.rootPath).map((c) => c.file))
      const dropVariantNames = [
        ...(before?.editions ?? []).map((edition) => edition.name),
        ...(options?.dropVariantNames ?? [])
      ]
      mapSeries(id, (series) => unlessSame(series, rememberAway(withoutPlaces(series, ({ key }) => options?.lost?.has(key) === true), (known) =>
        withChapters(known, mergeChapters(known.chapters, scan, { dropVariantNames, changed: options?.changed })))))
      if (options?.changed?.length) scanAgain(id)
      markSeriesMissing(id, options?.stillMissing === true)
      if (before && scan.suggestedKind === 'novel') mapSeries(id, (series) => unlessSame(series, { ...series, ...volumesOfBooks(before, series.chapters, scan) }))
      mapSeries(id, (series) => unlessSame(series, inOrder(series)))
      clearFailedThumbnails()
      return {
        added: [...newFiles].filter((f) => !oldFiles.has(f)).length,
        // Chapters that lie in other folders are not seen by this look, and stay, as long as nobody has missed them there.
        removed: (before?.chapters ?? []).filter((c) => (!c.absolutePath || options?.lost?.has(c.key)) && !newFiles.has(c.file)).length,
        ...(options?.stillMissing ? { kept: true as const } : {})
      }
    },
    relocateSeries(id, scan, options) {
      const before = latest.current.series.find((series) => series.id === id)
      const wasMissing = missingNow.current.has(id)
      const leaves = (series: Series) => (chapter: Chapter): boolean => options?.lost?.has(chapter.key) === true || (!isLoose(series) && liesIn(series.rootPath, chapter.absolutePath!))
      mapSeries(id, (series) => rememberAway(withoutPlaces(series, leaves(series)), (known) => ({
        ...known,
        ...placedAt(series, scan),
        ...(options?.source ? { downloadSource: { ...options.source } } : {}),
        chapters: mergeChapters(known.chapters, scan, {
          dropVariantNames: (series.editions ?? []).map((edition) => edition.name),
          // Files of the same name need not be the same files.
          changed: 'all'
        })
      })))
      const ofBooks = before && scan.suggestedKind === 'novel'
      if (ofBooks) mapSeries(id, (series) => unlessSame(series, { ...series, ...volumesOfBooks(before, series.chapters, scan) }))
      // One of its other folders can be its own now.
      mapSeries(id, (series) => unlessSame(series, inOrder(series)))
      scanAgain(id)
      markSeriesMissing(id, false)
      clearFailedThumbnails()
      return () => {
        if (!before) return
        const { rootPath, chapters, away, downloadSource, editions, folders, volumeMap, customCovers, awayCovers } = before
        mapSeries(id, (series) => ({ ...series, rootPath, chapters, away, downloadSource, editions, folders, ...(ofBooks ? { volumeMap, customCovers, awayCovers } : {}) }))
        markSeriesMissing(id, wasMissing)
      }
    },
    removeSeries(id) {
      // Only this explicit user action may replace a non-empty library with an
      // empty one. The flag is consumed once the empty snapshot is saved.
      if (latest.current.series.length <= 1) allowEmptySave.current = true
      if (hasBackend()) void window.mangaShelf.cancelAniListProgress(id).catch(() => undefined)
      rememberRemoved.current(id)
      update((lib) => {
        const progress = { ...lib.progress }
        const read = { ...lib.read }
        const bookmarks = { ...lib.bookmarks }
        delete progress[id]
        delete read[id]
        delete bookmarks[id]
        return { ...lib, series: lib.series.filter((s) => s.id !== id), progress, read, bookmarks }
      })
    },
    takeOffHome(id) {
      const set = (offHomeAt?: number): void => mapSeries(id, (series) => (series.web ? { ...series, web: { ...series.web, offHomeAt } } : series))
      set(Date.now())
      return () => set()
    },
    setProgress(seriesId, progress) {
      update((lib) => {
        const old = lib.progress[seriesId]
        if (old && isSamePlace(old, progress)) {
          // Still bump recency so the hero follows the series being read; a time that lies ahead (last-read.ts) is put right as well.
          if (Math.abs(Date.now() - old.updatedAt) < 5000) return lib
        }
        return { ...lib, progress: { ...lib.progress, [seriesId]: { ...progress, updatedAt: Date.now() } } }
      })
    },
    markRead(seriesId, chapterKey) {
      update((lib) => {
        const keys = lib.read[seriesId] ?? []
        if (keys.includes(chapterKey)) return lib
        return { ...lib, read: { ...lib.read, [seriesId]: [...keys, chapterKey] } }
      })
    },
    setRead(seriesId, chapterKeys, read) {
      const before = latest.current
      const after = markChapters(before, seriesId, chapterKeys, read)
      if (after === before) return () => undefined
      holdMarks(seriesId)
      if (!read && hasBackend()) {
        // What still waits to be sent may speak of chapters that are not read any more: it is put together anew.
        anilistSignatures.current.delete(seriesId)
        void window.mangaShelf.cancelAniListProgress(seriesId).catch(() => undefined)
      }
      update((lib) => (lib === before ? after : markChapters(lib, seriesId, chapterKeys, read)))
      return () => update((lib) => unmarkChapters(lib, seriesId, before, after))
    },
    setChapterMeta(seriesId, chapterKey, variant, meta) {
      update((lib) => {
        const series = lib.series.find((s) => s.id === seriesId)
        const chapter = series?.chapters.find((c) => c.key === chapterKey)
        if (!series || !chapter) return lib
        const edition = variant ? chapter.variants.find((v) => v.name === variant) : undefined
        if (variant && !edition) return lib
        const counted = edition && withFacts(edition, meta)
        const nextChapter = counted
          ? (counted === edition ? chapter : { ...chapter, variants: chapter.variants.map((v) => (v === edition ? counted : v)) })
          : withFacts(chapter, meta)
        if (nextChapter === chapter) return lib
        return {
          ...lib,
          series: lib.series.map((s) => (s.id !== seriesId ? s : { ...s, chapters: s.chapters.map((c) => (c.key === chapterKey ? nextChapter : c)) }))
        }
      })
    },
    applyUpscaledEdition(seriesId, chapterKey, outputDir, pageCount, widePages) {
      update((lib) => {
        const series = lib.series.find((item) => item.id === seriesId)
        const chapter = series?.chapters.find((item) => item.key === chapterKey)
        if (!series || !chapter) return lib
        const existing = chapter.variants.find((variant) => variant.name === 'upscaled')
        if (
          existing?.absolutePath === outputDir
          && existing.pageCount === (pageCount ?? chapter.pageCount)
          && JSON.stringify(existing.widePages) === JSON.stringify(widePages ?? chapter.widePages)
        ) {
          return lib
        }
        const nextChapter = withUpscaledVariant(chapter, outputDir, pageCount, widePages)
        return {
          ...lib,
          series: lib.series.map((item) =>
            item.id !== seriesId
              ? item
              : { ...item, chapters: item.chapters.map((c) => (c.key === chapterKey ? nextChapter : c)) }
          )
        }
      })
    },
    seriesById: (id) => latest.current.series.find((series) => series.id === id),
    setCustomCover(seriesId, volume, name) {
      const old = latest.current.series.find((s) => s.id === seriesId)?.customCovers?.[String(volume)]
      if (old && old !== name && hasBackend()) void window.mangaShelf.removeCover(old)
      if (name) coversStored([name])
      mapSeries(seriesId, (series) => {
        const covers = { ...(series.customCovers ?? {}) }
        if (name) covers[String(volume)] = name
        else delete covers[String(volume)]
        return { ...series, customCovers: covers }
      })
    },
    applyOnlineInfo(seriesId, info) {
      const before = latest.current.series.find((series) => series.id === seriesId)
      if (!before) return () => undefined
      const previousMap = before.volumeMap
      const previousSource = before.volumeMapSource
      const previousAniList = before.anilist
      const previousCovers = { ...(before.customCovers ?? {}) }
      const appliedCovers = info.covers ?? {}
      coversStored(Object.values(appliedCovers))
      // Replacing a cover (manual "Find online") lets go of the image it replaces, like setCustomCover.
      for (const [volume, name] of Object.entries(appliedCovers)) {
        const old = previousCovers[volume]
        if (old && old !== name && hasBackend()) void window.mangaShelf.removeCover(old)
      }
      const nextCovers = { ...previousCovers, ...appliedCovers }
      mapSeries(seriesId, (series) => {
        const next: Series = { ...series }
        if (info.volumeMap) {
          next.volumeMap = [...info.volumeMap]
          if (info.volumeMapSource) next.volumeMapSource = info.volumeMapSource
          if (info.volumesByNumber && !series.web) next.volumesByNumber = true
          else delete next.volumesByNumber
        }
        if (Object.keys(nextCovers).length) next.customCovers = nextCovers
        if (info.anilist) next.anilist = withSyncChoice(info.anilist, series.anilist)
        return next
      })
      return () => {
        const current = latest.current.series.find((series) => series.id === seriesId)
        if (!current) return
        const currentCovers = { ...(current.customCovers ?? {}) }
        for (const [volume, name] of Object.entries(appliedCovers)) {
          if (currentCovers[volume] !== name) continue
          if (previousCovers[volume]) currentCovers[volume] = previousCovers[volume]
          else delete currentCovers[volume]
          if (previousCovers[volume] !== name && hasBackend()) void window.mangaShelf.removeCover(name)
        }
        mapSeries(seriesId, (series) => {
          const next: Series = { ...series, volumeMap: previousMap }
          if (previousSource) next.volumeMapSource = previousSource
          else delete next.volumeMapSource
          if (before.volumesByNumber) next.volumesByNumber = true
          else delete next.volumesByNumber
          if (previousAniList) next.anilist = previousAniList
          else delete next.anilist
          if (Object.keys(currentCovers).length) next.customCovers = currentCovers
          else delete next.customCovers
          return next
        })
      }
    },
    applyAniListInfo,
    async refreshAniList(seriesId, options) {
      const series = latest.current.series.find((entry) => entry.id === seriesId)
      if (!series) return { applied: false, message: 'This series is no longer in your library.' }
      if (!hasBackend()) return { applied: false, message: 'AniList info needs the desktop app.' }
      // A novel often has the title of its manga: AniList would answer with the wrong work.
      if (isNovel(series)) return { applied: false, message: 'AniList info is only for manga.' }
      const query = { ...aniListQuery(series), force: options?.force === true }
      let result
      try {
        // What the reader chose themselves is asked for anew, and never looked for by its name again: that found the wrong one before.
        result = series.anilist?.manual && query.force ? await window.mangaShelf.chooseAniListEntry(query, series.anilist.id) : await window.mangaShelf.lookupAniList(query)
      } catch (error) {
        const message = presentError(error).message
        if (options?.announce) showNotice(`AniList: ${message}`)
        return { applied: false, message, unanswered: true }
      }
      if (!result.ok) {
        if (options?.announce) showNotice(`AniList: ${result.message}`)
        return { applied: false, message: result.message, ...(isForLater(result.error) ? { unanswered: true as const } : {}) }
      }
      if (result.value.match) {
        // A manual choice wins: an automatic lookup must never replace it.
        if (series.anilist?.manual && !options?.force) {
          return { applied: false, message: 'AniList info is already set.' }
        }
        const { cover, ...metadata } = result.value.match
        applyAniListInfo(seriesId, metadata, cover)
        if (options?.announce) showNotice('AniList info saved.')
        return { applied: true, message: 'AniList info saved.' }
      }
      if (result.value.candidates.length) {
        if (options?.announce) {
          openAniListPicker(seriesId)
        } else if (!options?.silent) {
          showNotice(`Added ${series.title} · Choose AniList entry`, [
            { label: 'Choose AniList entry', run: () => openAniListPicker(seriesId) }
          ])
        }
        return { applied: false, message: 'Choose the right AniList entry.' }
      }
      if (options?.announce) showNotice(`No AniList entry found for ${series.title}.`)
      return { applied: false, message: 'No AniList entry found for this title.' }
    },
    syncAniListProgress() {
      if (!hasBackend()) return
      for (const series of latest.current.series) {
        const metadata = series.anilist
        if (!metadata || metadata.noSync || isNovel(series)) continue
        const readKeys = latest.current.read[series.id] ?? []
        if (!readKeys.length || heldMarks.current.has(series.id)) continue
        void window.mangaShelf.queueAniListProgress(progressOf(series, metadata, readKeys)).catch((error) => console.error('Queueing AniList progress failed', error))
      }
    },
    toggleBookmark(seriesId, chapterKey, page, variant, at) {
      if (!Number.isFinite(page) || page < 1) return
      update((lib) => {
        const current: Bookmark[] = lib.bookmarks[seriesId] ?? []
        const place = { chapterKey, page: Math.round(page), ...(at?.share ? { share: at.share } : {}) }
        // The variant is not part of the match.
        const existing = bookmarkAt(current, place, at?.reach)
        const next = existing
          ? current.filter((b) => b.id !== existing.id)
          : [...current, { id: crypto.randomUUID(), ...place, variant, createdAt: Date.now() }]
        return { ...lib, bookmarks: { ...lib.bookmarks, [seriesId]: next } }
      })
    },
    removeBookmark(seriesId, id) {
      update((lib) => {
        const current = lib.bookmarks[seriesId]
        if (!current) return lib
        const next = current.filter((b) => b.id !== id)
        if (next.length === current.length) return lib
        const bookmarks = { ...lib.bookmarks }
        if (next.length) bookmarks[seriesId] = next
        else delete bookmarks[seriesId]
        return { ...lib, bookmarks }
      })
    },
    setReaderPrefs(patch) {
      update((lib) => ({ ...lib, readerPrefs: { ...lib.readerPrefs, ...patch } }))
    },
    saveWebWork(work, prefs) {
      const found = latest.current.series.find((series) => series.web?.url === work.url)
      const { progress, bookmarks, read } = latest.current
      const merged = mergeWebChapters(found?.chapters ?? [], work.chapters, {
        novel: work.kind === 'novel', partial: found?.web?.partial,
        ...(found ? { held: new Set([...placesIn(progress[found.id]), ...(bookmarks[found.id] ?? []).map((entry) => entry.chapterKey)]), read: new Set(read[found.id]), waiting: found.away } : {})
      })
      const kind = kindFromPage(work)
      if (!found) {
        const alias = nameFromUrl(work.url)
        const series: Series = {
          id: newId(alias ?? work.title), title: work.title, rootPath: work.url, volumeMap: null,
          spreadOffset: prefs?.spreadOffset ?? false, readingDirection: prefs?.readingDirection ?? 'rtl',
          chapters: merged.chapters, addedAt: Date.now(),
          ...(alias && alias.toLowerCase() !== work.title.toLowerCase() ? { aliases: [alias] } : {}),
          web: { sourceId: work.sourceId, url: work.url, thumbnail: work.thumbnail, shelved: false, checkedAt: work.partial ? 0 : Date.now(), ...(work.status === 'completed' ? { completed: true } : {}), ...(work.partial ? { partial: true } : {}) },
          ...(kind ? { workKind: kind } : {})
        }
        // Seen by the next call even before React has rendered this one.
        latest.current = { ...latest.current, series: [...latest.current.series, series] }
        update((lib) => (lib.series.some((entry) => entry.web?.url === work.url) ? lib : { ...lib, series: [...lib.series, series] }))
        return { id: series.id, added: 0 }
      }
      // Read on the site the work was on before (see moveWork): no news here.
      const added = merged.added.filter((key) => !read[found.id]?.includes(key))
      mapSeries(found.id, (series) => {
        const same = sameChapters(series.chapters, merged.chapters)
        const workKind = betterKind(series.workKind, kind)
        return withNews(withoutReturned({
          ...(work.kind === 'novel' && !isNovel(series) ? withoutComicFindings(series) : series),
          chapters: same ? series.chapters : merged.chapters,
          ...(workKind ? { workKind } : {}),
          web: {
            ...series.web!, title: work.title !== series.title ? work.title : undefined, thumbnail: work.thumbnail ?? series.web!.thumbnail,
            checkedAt: work.partial ? series.web!.checkedAt : Date.now(), completed: work.status === 'completed' || undefined, partial: work.partial
          }
        }), series.web!.shelved ? added : [])
      })
      if (found.web!.shelved && added.length) {
        const fresh = new Set(merged.chapters.filter((chapter) => added.includes(chapter.key)).map((chapter) => chapter.file))
        const now = Date.now()
        update((lib) => ({ ...lib, news: addNews(lib.news, newsOf(work, oldestFirst(work.chapters).filter((chapter) => fresh.has(chapter.url)), now), now) }))
      }
      return { id: found.id, added: added.length }
    },
    shelveWebWork(id) {
      mapSeries(id, (series) => (series.web && !series.web.shelved ? { ...series, addedAt: Date.now(), web: { ...series.web, shelved: true } } : series))
      startLookup.current(id)
    },
    followWork(work) {
      update((lib) => {
        const rest = lib.followed.filter((entry) => entry.url !== work.url)
        return { ...lib, followed: [{ ...work, followedAt: Date.now() }, ...rest] }
      })
    },
    goAlong(moves) {
      update((lib) => withMovedSites(lib, moves))
    },
    unfollowWork(url) {
      update((lib) => {
        if (!lib.followed.some((entry) => entry.url === url)) return lib
        return { ...lib, followed: lib.followed.filter((entry) => entry.url !== url) }
      })
    },
    noteLooks(looks, found) {
      const now = Date.now()
      const byUrl = new Map(looks.map((look) => [look.url, look]))
      const locked = new Set(looks.flatMap((look) => look.locked ?? []))
      update((lib) => ({
        ...lib,
        followed: lib.followed.map((entry) => {
          const look = byUrl.get(entry.url)
          return look ? lookedAt(entry, look, now) : entry
        }),
        series: looks.length && lib.series.some((series) => series.web && byUrl.has(series.web.url))
          ? lib.series.map((series) => (series.web && byUrl.has(series.web.url) ? { ...series, web: { ...series.web, checkedAt: now } } : series))
          : lib.series,
        news: found.length || lib.news.some((entry) => locked.has(entry.url)) ? addNews(lib.news.filter((entry) => !locked.has(entry.url)), found, now) : lib.news
      }))
    },
    openNews(chapterUrls) {
      if (withOpened(latest.current.news, chapterUrls) === latest.current.news) return
      update((lib) => ({ ...lib, news: withOpened(lib.news, chapterUrls) }))
    },
    moveFollowedSite(sourceId, baseUrl) {
      const move = (url: string): string => { try { const at = new URL(url); return `${new URL(baseUrl).origin}${at.pathname}${at.search}` } catch { return url } }
      update((lib) => ({
        ...lib,
        // Its chapters have new addresses too, so what was seen of them is looked at anew.
        followed: lib.followed.map((entry) => (entry.sourceId === sourceId ? { ...entry, url: move(entry.url), seen: undefined, checkedAt: undefined } : entry)),
        news: lib.news.map((entry) => (entry.sourceId === sourceId ? { ...entry, work: move(entry.work), url: move(entry.url) } : entry)),
        series: lib.series.map((series) => atNewAddress(series, sourceId, move))
      }))
    },
    moveWork(move) {
      const before = latest.current
      const after = movedLibrary(before, move)
      if (after === before) return () => undefined
      const [here, there] = [move.from, move.to.url].map((url) => before.series.find((series) => series.web?.url === url))
      if (here) holdMarks(here.id)
      if (here && there && hasBackend()) void window.mangaShelf.cancelAniListProgress(there.id).catch(() => undefined)
      update((lib) => (lib === before ? after : movedLibrary(lib, move)))
      return () => update((lib) => takeBackMove(lib, before, after, move))
    },
    markSeriesMissing
  }), [update, mapSeries, markSeriesMissing, holdMarks, applyAniListInfo])

  const pipelineContext = useMemo<OnlinePipelineContext>(() => ({
    // A cover whose file is gone is looked for like one that never was there.
    getSeries: (seriesId) => { const found = latest.current.series.find((series) => series.id === seriesId); return found && withCoversHere(found) },
    applyOnlineInfo: actions.applyOnlineInfo,
    learnKind: actions.learnKind
  }), [actions])

  /**
   * Finished chapters → AniList. The main process debounces, queues offline, retries,
   * and never lowers progress; this effect only reports changed read lists.
   */
  useEffect(() => {
    if (!hasBackend() || !ready) return
    for (const series of library.series) {
      const metadata = series.anilist
      if (!metadata) continue
      if (metadata.noSync || isNovel(series)) {
        anilistSignatures.current.delete(series.id)
        continue
      }
      const readKeys = library.read[series.id] ?? []
      if (!readKeys.length || heldMarks.current.has(series.id)) continue
      const signature = `${metadata.id}|${[...readKeys].sort().join(',')}`
      if (anilistSignatures.current.get(series.id) === signature) continue
      anilistSignatures.current.set(series.id, signature)
      void window.mangaShelf.queueAniListProgress(progressOf(series, metadata, readKeys)).catch((error) => console.error('Queueing AniList progress failed', error))
    }
  }, [library.series, library.read, ready, marksSettled])

  /** Automatic lookups never overlap, however they were started. */
  const exclusiveLookup = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = lookupLock.current.then(task, task)
    lookupLock.current = run.then(() => undefined, () => undefined)
    return run
  }, [])

  const autoQueue = useRef<string[]>([])
  const autoRunning = useRef(false)
  /** Of the queue, the works that waited for an answer since they were added (see waiting-lookups.ts). */
  const waited = useRef(new Set<string>())
  const lookingUp = useRef<string | null>(null)
  const bulkRunning = useRef(false)
  const handledImportRoots = useRef(new Set<string>())

  const leads = useRef<Leads>({
    open: requestOpenSeries, review: openOnlineReview, chooseEntry: openAniListPicker,
    // Of many that came by mistake those that were opened meanwhile are not one.
    remove: (ids) => { for (const id of ids) if (ids.length === 1 || !latest.current.progress[id]) actions.removeSeries(id) }
  })
  const say = (notes: Note[]): void => { for (const { text, actions: buttons } of notes) showNotice(text, buttons) }
  /** Nobody online could be asked the last time. */
  const silence = useRef<Silence | null>(null)
  const addedNotes = useRef(new Gather<Added>((added) => say(notesOfAdded(added, leads.current, navigator.onLine ? silence.current : 'offline'))))

  const runAutoQueue = useCallback(async (): Promise<void> => {
    if (autoRunning.current) return
    autoRunning.current = true
    /** Those that were looked up and not told of: more are waiting, and all are told of at the end. */
    const quiet: LookedUp[] = []
    /** The same of those that had to wait for an answer since they were added. */
    const later: LookedUp[] = []
    try {
      // Let React commit the add that queued this job before the library is read.
      await sleep(50)
      while (autoQueue.current.length) {
        const seriesId = autoQueue.current.shift()!
        // The add that queued this job may still be rendering; give it up to a second.
        let series = latest.current.series.find((entry) => entry.id === seriesId)
        for (let wait = 0; !series && wait < 20; wait++) {
          await sleep(50)
          series = latest.current.series.find((entry) => entry.id === seriesId)
        }
        if (!series || isNovel(series)) { noteAnswered(seriesId); continue }
        lookingUp.current = seriesId
        const result = await exclusiveLookup(() => runSeriesOnline(seriesId, pipelineContext))
        const current = latest.current.series.find((entry) => entry.id === seriesId)
        if (isNobodyThere(result)) {
          // No connection, or a site that asked us to slow down: it would be the same for the rest. All of them wait, this one behind the others.
          noteWaiting(seriesId)
          const fresh = [seriesId, ...autoQueue.current.splice(0)].filter((id) => !waited.current.delete(id))
          const works = latest.current.series.filter((entry) => fresh.includes(entry.id))
          silence.current = result.reviewCode === 'offline' ? 'offline' : 'no answer'
          // Many that came just now are told of in a moment, and with them that this comes later; or they were, when Windows knows of no connection.
          if (addedNotes.current.pending.length <= FEW && (navigator.onLine || works.length <= FEW)) say(notesOfWaiting(works, silence.current, leads.current))
          break
        }
        silence.current = null
        // AniList alone did not say anything.
        if (isAnswered(result) || !current) noteAnswered(seriesId); else noteWaiting(seriesId, result.covers || result.anilist ? 'info' : 'all')
        if (!current) continue // removed while looking it up
        const looked = { id: seriesId, title: current.title, result }
        if (waited.current.delete(seriesId)) later.push(looked)
        else if (quiet.length + 1 + autoQueue.current.length > FEW) quiet.push(looked)
        else say(notesOfLookedUp([looked], leads.current))
        void sharpenCovers(seriesId, actions.seriesById, actions.applyOnlineInfo)
        // ComicVine asked us to slow down: the rest of the queue waits for another time.
        if (result.reviewCode === 'rate-limited') { for (const id of autoQueue.current.splice(0)) waited.current.delete(id); break }
        if (autoQueue.current.length) await sleep(AUTO_LOOKUP_GAP_MS)
      }
    } finally {
      autoRunning.current = false
      lookingUp.current = null
      say([...notesOfLookedUp(quiet, leads.current), ...notesOfLate(later, leads.current)])
      if (autoQueue.current.length) void runAutoQueue()
    }
  }, [actions, exclusiveLookup, pipelineContext])

  startLookup.current = (seriesId) => {
    if (!hasBackend()) return
    void window.mangaShelf.getSettings().catch(() => null).then((settings) => {
      if (settings?.autoLookupOnline === false) return
      noteWaiting(seriesId)
      autoQueue.current.push(seriesId)
      void runAutoQueue()
    })
  }
  useWaitingLookups(ready, latest, ({ all, info }) => {
    const fresh = all.filter((id) => !autoQueue.current.includes(id) && lookingUp.current !== id)
    for (const id of fresh) waited.current.add(id)
    autoQueue.current.push(...fresh)
    if (fresh.length) void runAutoQueue()
    void (async () => {
      for (const id of info) {
        const { unanswered } = await exclusiveLookup(() => actions.refreshAniList(id, { silent: true }))
        if (unanswered) { noteWaiting(id, 'info'); break }
        noteAnswered(id)
      }
    })()
  })

  interface ImportOptions {
    /** Defaults to the root path; downloads with a shared root need their own key. */
    importKey?: string
    downloadSource?: DownloadSource
    /** The person has said that this is a work of its own. */
    asNew?: boolean
  }

  const movedNotes = useRef(new Gather<Moved>(tellMoved))
  const noteMoved = useCallback((moved: Moved): void => movedNotes.current.add(moved), [])

  /** Add one new series, unless it is one of the library whose files were moved. */
  const importOne = useCallback(async (scan: ScanResult, options: ImportOptions): Promise<Series | null> => {
    const key = options.importKey ?? scan.rootPath.toLowerCase()
    if (!scan.chapters.length) return null
    const source = options.downloadSource ?? looseSource(scan)
    const sameSeries = (series: Series): boolean => source
      ? series.downloadSource?.folder.toLowerCase() === source.folder.toLowerCase()
        && series.downloadSource.name.toLowerCase() === source.name.toLowerCase()
      : !isLoose(series) && series.rootPath.toLowerCase() === scan.rootPath.toLowerCase()
    const existing = latest.current.series.find(sameSeries)
    if (existing) return existing
    const again = options.asNew ? undefined : (await findOnDisk([scan], latest.current.series)).get(scan)
    if (again) {
      noteMoved(takeAgain(actions, scan, again, options.downloadSource))
      // Whoever comes next has to see it where it is now.
      await sleep(50)
      return latest.current.series.find((series) => series.id === again.series.id) ?? null
    }
    if (handledImportRoots.current.has(key)) return null
    handledImportRoots.current.add(key)
    let autoLookup = true
    if (hasBackend()) {
      try {
        autoLookup = (await window.mangaShelf.getSettings()).autoLookupOnline !== false
      } catch {
        // Keep the default (on) when settings could not be read.
      }
    }
    // A second copy of the event may have arrived while settings were loading.
    const duplicate = latest.current.series.find(sameSeries)
    if (duplicate) return duplicate
    const defaultMap = scan.suggestedVolumeMap ?? knownVolumeMap(scan.folderName)
    const series = actions.addSeries(
      scan,
      scan.folderName,
      defaultMap,
      scan.covers,
      {
        downloadSource: source,
        aliases: source ? [source.name] : [],
        ...(defaultMap ? { volumeMapSource: 'known' as const } : {})
      }
    )
    // A novel is not looked up: its books say what there is to know.
    const lookup = autoLookup && !isNovel(series)
    addedNotes.current.add({ id: series.id, title: series.title, lookup })
    if (!lookup) return series
    noteWaiting(series.id)
    autoQueue.current.push(series.id)
    void runAutoQueue()
    return series
  }, [actions, noteMoved, runAutoQueue])

  const importLine = useRef<Promise<unknown>>(Promise.resolve())
  /** Auto-import, download folders and the dialog share this path. One after the other: two folders must not both be taken for the same work. */
  const addImportedSeries = useCallback((scan: ScanResult, options: ImportOptions = {}): Promise<Series | null> => {
    const run = importLine.current.then(() => importOne(scan, options))
    importLine.current = run.catch(() => undefined)
    return run
  }, [importOne])

  const importSeries = useCallback((scan: ScanResult): Promise<Series | null> => {
    const importKey = importKeyOf(scan)
    // It may have been added and removed before; the person asks for it now.
    handledImportRoots.current.delete(importKey)
    return addImportedSeries(scan, { importKey, asNew: true })
  }, [addImportedSeries])

  const handleAutoImport = useCallback((scan: ScanResult): void => {
    void addImportedSeries(scan, { importKey: importKeyOf(scan) }).then((series) => { if (series && Date.now() - series.addedAt < 60_000) broughtIn.current.add(series.id) })
  }, [addImportedSeries])

  const bringBackSaved = useCallback(async (workUrl: string): Promise<void> => {
    const work = await window.mangaShelf.savedWork(workUrl).catch(() => null)
    const id = latest.current.series.find((series) => series.web?.url === workUrl)?.id
    if (work && id) mapSeries(id, (series) => {
      const chapters = withSavedChapters(series.chapters, work.chapters, isNovel(series))
      return chapters === series.chapters ? series : { ...series, chapters }
    })
  }, [mapSeries])

  /** A downloaded work as it lies on the disk. */
  const scanDownload = useCallback(async (event: DownloadSeriesEvent): Promise<{ scan: ScanResult; source: DownloadSource }> => {
    const source: DownloadSource = { folder: event.folder, layout: event.layout, name: event.name }
    const folder = event.layout === 'series' ? await window.mangaShelf.scanFolder(event.seriesPath).catch(() => null) : null
    return { source, scan: folder ?? {
      rootPath: event.seriesPath,
      folderName: event.name,
      suggestedVolumeMap: knownVolumeMap(event.name),
      // Two files with one number become a chapter with a second edition.
      chapters: placeDownloads({ title: event.name, rootPath: event.seriesPath, chapters: [] }, event.chapters).chapters,
      ...(event.layout === 'flat' ? { loose: true } : {})
    } }
  }, [])

  /** Works that auto-import has brought in since the start. */
  const broughtIn = useRef(new Set<string>())
  /**
   * The files of a work are not where they were. Perhaps they were only moved, chapter by chapter, and the app has the new place already:
   * another folder of the work, or a second work that auto-import made of them while they were on their way. Otherwise the work says so.
   */
  const missFiles = useCallback(async (id: string, known?: LostFiles): Promise<void> => {
    const series = latest.current.series.find((entry) => entry.id === id)
    if (!series) return
    const lost = known ?? (await lostFilesOf([series])).get(id)
    if (!lost?.all) { actions.markSeriesMissing(id, true); return }
    for (const folder of series.folders ?? []) {
      const scan = await window.mangaShelf.scanFolder(folder, [], isOfText(series)).catch(() => null)
      const again = scan?.chapters.length ? isAgain(series, scan, lost) : null
      if (again?.whole) { noteMoved(takeAgain(actions, scan!, { ...again, lost })); return }
    }
    const { progress, read, bookmarks } = latest.current
    const doubles = latest.current.series.filter((entry) => entry.id !== id && broughtIn.current.has(entry.id) && !progress[entry.id] && !read[entry.id]?.length && !bookmarks[entry.id]?.length)
    for (const double of doubles) {
      if (!worksLike([{ rootPath: double.rootPath, folderName: double.title, chapters: double.chapters, suggestedVolumeMap: null, ...(isNovel(double) ? { suggestedKind: 'novel' as const } : {}) }], [series]).length) continue
      // It has grown since it was brought in.
      const scan = await scanWork(double).catch(() => null)
      const again = scan ? findAgain([scan], [series], new Map([[id, lost]])).get(scan) : undefined
      if (!scan || !again?.whole) continue
      const moved = takeAgain(actions, scan, { ...again, lost })
      actions.removeSeries(double.id)
      noteMoved({ ...moved, undo: () => { moved.undo(); update((lib) => ({ ...lib, series: [...lib.series, double] })) } })
      return
    }
    actions.markSeriesMissing(id, true)
  }, [actions, noteMoved, update])

  /** Are the files of these works still there? What is known of them otherwise is put right. */
  const checkWorks = useCallback(async (works: readonly Series[]): Promise<void> => {
    const asked = await lostFilesOf(works)
    for (const { id } of works) {
      const lost = asked.get(id)
      if (!lost || lost.all === missingNow.current.has(id)) continue
      if (lost.all) await missFiles(id, lost)
      else actions.markSeriesMissing(id, false)
    }
  }, [actions, missFiles])
  /** Asked when a work is opened, and when a chapter of it did not open. */
  const checkFiles = useCallback(async (id: string): Promise<void> => {
    if (hasBackend()) await checkWorks(latest.current.series.filter((series) => series.id === id))
  }, [checkWorks])

  /** Turn a downloaded series into a library series through the auto-import path. */
  const addDownloadedSeries = useCallback(async (event: DownloadSeriesEvent): Promise<Series | null> => {
    const { scan, source } = await scanDownload(event)
    return addImportedSeries(scan, {
      importKey: `download:${event.folder.toLowerCase()}:${event.name.toLowerCase()}`,
      downloadSource: source
    })
  }, [addImportedSeries, scanDownload])

  /** What a work has lost, when more of it comes from a download folder. When the whole of it lies there now, it is read from there. */
  const lostBefore = useCallback(async (seriesId: string, event: DownloadSeriesEvent): Promise<LostFiles | undefined> => {
    const series = latest.current.series.find((entry) => entry.id === seriesId)
    const lost = series && (await lostFilesOf([series])).get(seriesId)
    if (!series || !lost?.keys.size) return undefined
    const { scan, source } = await scanDownload(event)
    const again = isAgain(series, scan, lost)
    if (!again?.whole) return lost
    noteMoved(takeAgain(actions, scan, { ...again, lost }, source))
    await sleep(50)
    return undefined
  }, [actions, noteMoved, scanDownload])

  const arrivals = useRef(new ArrivalNotes())
  /** "3 new chapters in …", gathered when a downloader writes one after the other. */
  const tellArrivals = useCallback((seriesId: string, count: number): void => {
    const say = (total: number): void => {
      const title = latest.current.series.find((series) => series.id === seriesId)?.title
      if (title && total > 0) showNotice(`${total} new chapter${total === 1 ? '' : 's'} in ${title}`, [{ label: 'Open', run: () => requestOpenSeries(seriesId) }])
    }
    const answer = arrivals.current.arrived(seriesId, count, Date.now())
    if ('tell' in answer) say(answer.tell)
    else window.setTimeout(() => say(arrivals.current.due(seriesId, Date.now())), answer.wait)
  }, [])

  rememberRemoved.current = (seriesId) => {
    const series = latest.current.series.find((entry) => entry.id === seriesId)
    if (!series || !hasBackend()) return
    const remember = async (): Promise<void> => {
      const names = downloadNamesOf(series, await window.mangaShelf.getDownloadFolders())
      for (const name of names) await window.mangaShelf.setDownloadMapping(name, removedNow())
    }
    if (series.downloadSource) handledImportRoots.current.delete(`download:${series.downloadSource.folder.toLowerCase()}:${series.downloadSource.name.toLowerCase()}`)
    void remember().catch((error) => console.error('The removal could not be remembered', error))
    // What still waits to be downloaded of it would bring it back in a moment.
    const isOf = (job: SourceDownloadJobState): boolean => (job.joins ? matchDownloadSeries(job.seriesTitle, [series]).kind === 'exact' : !!series.web && job.workUrl === series.web.url)
    void window.mangaShelf.listSourceDownloads().then((jobs) => {
      const waiting = jobs.filter((job) => (job.status === 'queued' || job.status === 'running') && isOf(job))
      return waiting.length ? window.mangaShelf.cancelSourceDownloads(waiting.map((job) => job.id)) : 0
    }).catch((error) => console.error('Its downloads could not be stopped', error))
  }

  /**
   * What this app saved from a site is a chapter of the work it came from, not of another series. With `bringBack` also
   * when the library does not know that work, on a new PC or after going back to an older copy: the notes in its folders
   * say what it is, until its site is asked. Answers with the chapters that are left.
   */
  const takeSaved = useCallback(async ({ chapters, seriesPath }: DownloadSeriesEvent, bringBack: boolean): Promise<DownloadChapter[]> => {
    const taken = new Set<string>()
    for (const workUrl of new Set(chapters.flatMap((chapter) => chapter.saved?.workUrl ?? []))) {
      const own = chapters.filter((chapter) => chapter.saved?.workUrl === workUrl)
      const known = latest.current.series.find((series) => series.web?.url === workUrl)
      if (known ? known.web!.partial : bringBack && !isFolderOfWork(latest.current.series, seriesPath, own)) {
        const told = await window.mangaShelf.savedWork(workUrl).catch(() => null)
        if (told) actions.saveWebWork({ ...told, thumbnail: null, status: 'unknown', partial: true })
      }
      if (!actions.attachSaved(workUrl, own.map((chapter) => chapter.saved!))) continue
      for (const { path } of own) taken.add(path)
      const listed = new Set(known?.chapters.map(({ file }) => file))
      if (known && own.some(({ saved }) => !listed.has(saved!.chapterUrl))) await bringBackSaved(workUrl)
    }
    return chapters.filter((chapter) => !taken.has(chapter.path))
  }, [actions, bringBackSaved])

  const applyDownloadSeries = useCallback(async (arrived: DownloadSeriesEvent): Promise<void> => {
    if (!hasBackend() || !arrived.chapters.length) return
    const whole = { ...arrived, chapters: await takeSaved(arrived, false) }
    if (!whole.chapters.length) return
    const settings = await window.mangaShelf.getSettings().catch(() => null)
    const mappings = settings?.downloadMappings ?? {}
    // Removed from the library: its old files stay out, a new download brings it back.
    const event = { ...whole, chapters: arrivedSinceRemoval(whole, mappings) }
    // With chapters from elsewhere among them the folder is one work of files, or it would stand there twice.
    event.chapters = await takeSaved(event, event.chapters.every(({ saved }) => saved))
    if (!event.chapters.length) return
    whole.chapters = whole.chapters.filter(({ saved }) => !saved || !latest.current.series.some((series) => series.web?.url === saved.workUrl))
    const match = matchDownloadSeries(
      event.name,
      latest.current.series.filter(takesDownloads).map((series) => ({
        id: series.id,
        title: series.title,
        aliases: series.aliases,
        rootPath: series.rootPath
      })),
      mappings,
      event.layout === 'series' ? event.seriesPath : undefined
    )
    const remember = (seriesId: string): void => {
      void window.mangaShelf.setDownloadMapping(event.name, seriesId).catch((error) => {
        console.error('The download mapping could not be saved', error)
      })
    }

    let seriesId: string | null = null
    if (match.kind === 'ambiguous') {
      // Closed before in this session: a downloader that goes on writing must not bring the question back with every chapter.
      const question = `${event.seriesPath}|${event.name}`.toLowerCase()
      const closed = unanswered.current.get(question)
      if (closed) {
        unanswered.current.set(question, { ...whole, chapters: [...closed.chapters, ...whole.chapters], initial: closed.initial && whole.initial })
        return
      }
      const belongs = filesOf(event)
      const inside = latest.current.series.find((series) => match.candidates.some((candidate) => candidate.id === series.id) && chaptersFrom(series, belongs).length > 0)
      const choice = await askDownloadMatch({
        name: event.name,
        folder: event.folder,
        chapterCount: event.chapters.length,
        initial: event.initial,
        candidates: match.candidates.map(({ id, title, rootPath }) => ({ id, title, rootPath })),
        similar: match.similar === true,
        inside: inside?.title ?? null
      })
      if (choice === null) {
        unanswered.current.set(question, whole)
        showNotice(`“${event.name}” was not added. Manga Shelf will ask again the next time it starts.`, [
          { label: 'Choose now', run: () => {
            const waiting = unanswered.current.get(question)
            if (!waiting) return
            unanswered.current.delete(question)
            downloadQueue.current.push(waiting)
            void runQueueAgain.current()
          } }
        ])
        return
      }
      if (choice === 'new') {
        const created = await addDownloadedSeries(whole)
        if (!created) return
        remember(created.id)
        // Some of its chapters were put into the other series before anybody was asked: they come along.
        if (inside) update((lib) => moveOut(lib, inside.id, created.id, belongs))
        return
      }
      seriesId = choice
      remember(choice)
      const chosen = latest.current.series.find((series) => series.id === choice)
      if (chosen) actions.updateSeries(choice, { aliases: normalizeAliases([...(chosen.aliases ?? []), event.name]) })
    } else if (match.kind !== 'none') {
      seriesId = match.seriesId
    }

    let created = false
    if (!seriesId) {
      const series = await addDownloadedSeries(whole)
      if (!series) return
      seriesId = series.id
      created = true
      if (wasRemoved(event.name, mappings)) remember(series.id)
    }
    // A series that was just made has these chapters already; one with the same source but another title gets them here.
    const { added, editions } = actions.addDownloadedChapters(seriesId, event.chapters, created ? undefined : await lostBefore(seriesId, event))
    if (added > 0 && !(created && event.initial)) tellArrivals(seriesId, added)
    if (editions > 0 && !event.initial) {
      const title = latest.current.series.find((series) => series.id === seriesId)?.title ?? event.name
      showNotice(`${editions === 1 ? 'A chapter' : `${editions} chapters`} of ${title} ${editions === 1 ? 'was' : 'were'} already there. The new ${editions === 1 ? 'copy is saved as an edition of it' : 'copies are saved as editions of them'}.`)
    }
  }, [actions, addDownloadedSeries, askDownloadMatch, lostBefore, takeSaved, tellArrivals, update])

  const runDownloadQueue = useCallback(async (): Promise<void> => {
    if (downloadRunning.current) return
    downloadRunning.current = true
    try {
      while (downloadQueue.current.length) {
        const event = downloadQueue.current.shift()!
        try {
          await applyDownloadSeries(event)
        } catch (error) {
          console.error('A download folder update could not be added', error)
          showNotice('A downloaded chapter could not be added. Your library was not changed.')
        }
      }
    } finally {
      downloadRunning.current = false
      if (downloadQueue.current.length) void runDownloadQueue()
    }
  }, [applyDownloadSeries])

  const runQueueAgain = useRef<() => Promise<void>>(async () => {})
  runQueueAgain.current = runDownloadQueue

  const handleDownloadSeries = useCallback((event: DownloadSeriesEvent): void => {
    downloadQueue.current.push(event)
    void runDownloadQueue()
  }, [runDownloadQueue])

  /** How many works each download folder held when it was looked at last. */
  const heldBefore = useRef(new Map<string, number>())
  const handleDownloadFolders = useCallback((statuses: DownloadFolderStatus[]): void => {
    for (const status of statuses) {
      const key = status.path.toLowerCase()
      const works = latest.current.series.filter((series) => series.downloadSource?.folder.toLowerCase() === key)
      if (status.exists) {
        unavailableDownloadFolders.current.delete(key)
        // Nobody watches the folder of a single work in there. Those that are missed can be back, and when there are fewer one is gone.
        const fewer = status.seriesCount < (heldBefore.current.get(key) ?? 0)
        heldBefore.current.set(key, status.seriesCount)
        void checkWorks(fewer ? works : works.filter(({ id }) => missingNow.current.has(id)))
        continue
      }
      // Works from that folder are shown as disconnected, exactly like a library folder on a missing drive.
      for (const { id } of works) actions.markSeriesMissing(id, true)
      if (unavailableDownloadFolders.current.has(key)) continue
      unavailableDownloadFolders.current.add(key)
      showNotice(`Download folder not found: ${status.path}. Reconnect the drive or choose another folder in Settings.`)
    }
  }, [actions, checkWorks])

  const findOnlineInfoForAll = useCallback((): void => {
    if (!hasBackend() || bulkRunning.current) return
    const needsSplit = (series: Series): boolean =>
      (!series.volumeMap?.length && series.volumeMapSource !== 'manual') || splitOutgrown(series)
    const targets = latest.current.series.filter((series) =>
      isShelved(series) && series.chapters.length > 0 && (volumesWithoutCover(withCoversHere(series)).length > 0 || needsSplit(series))
    )
    if (!targets.length) {
      showNotice('Online info: every series already has covers and volumes.')
      return
    }
    bulkRunning.current = true
    setBulkLookup({ running: true, done: 0, total: targets.length, updated: 0, review: 0 })
    void (async () => {
      let done = 0
      let updated = 0
      let review = 0
      let firstReview: string | null = null
      let slowedDown = false
      try {
        for (const target of targets) {
          const current = latest.current.series.find((series) => series.id === target.id)
          if (current) {
            const result = await exclusiveLookup(() => runSeriesOnline(target.id, pipelineContext))
            if (result.applied) updated++
            if (result.reviewCode) {
              review++
              if (!firstReview) firstReview = target.id
            }
            done++
            setBulkLookup({ running: true, done, total: targets.length, updated, review })
            if (result.reviewCode === 'rate-limited') {
              slowedDown = true
              break
            }
          } else {
            done++
          }
          setBulkLookup({ running: true, done, total: targets.length, updated, review })
          if (done < targets.length) await sleep(AUTO_LOOKUP_GAP_MS)
        }
      } finally {
        bulkRunning.current = false
        setBulkLookup({ running: false, done, total: targets.length, updated, review })
        const parts = [updated ? `${updated} series got new info` : 'No new info']
        if (review) parts.push(`${review} ${review === 1 ? 'needs' : 'need'} review`)
        if (slowedDown) parts.push(`${targets.length - done} left for later`)
        if (slowedDown) parts.push('ComicVine asked us to slow down')
        const reviewId = firstReview
        const noticeActions: NoticeAction[] = reviewId
          ? [{ label: 'Review', run: () => openOnlineReview(reviewId) }]
          : []
        showNotice(`Online info: ${parts.join(' · ')}`, noticeActions)
      }
    })()
  }, [exclusiveLookup, pipelineContext])

  useCarriedTranslations(library.series)
  useVolumeChecks(ready, latest, (seriesId) => exclusiveLookup(() => runSeriesOnline(seriesId, pipelineContext, { volumesOnly: true })))

  useEffect(() => {
    setPageCountListener((seriesId, chapterKey, pageCount) => actions.setChapterMeta(seriesId, chapterKey, null, { pageCount }))
    return () => setPageCountListener(null)
  }, [actions])

  useEffect(() => {
    if (!hasBackend()) return
    /** Folders that are being filled again: what the last look found, and the next look. */
    const filling = new Map<string, { files: string; next: number }>()
    const look = (folder: string, changed: string[] = []): void => {
      const matches = latest.current.series.filter((series) => !series.web && !isLoose(series) && [series.rootPath, ...(series.folders ?? [])].some((path) => pathKey(path) === pathKey(folder)))
      for (const { id } of matches) lookAgain(id, folder, changed)
    }
    const lookAgain = (id: string, folder: string, changed: string[]): void => {
      const before = latest.current.series.find((series) => series.id === id)
      window.clearTimeout(filling.get(id)?.next)
      if (!before) return
      void lookAtWork(before).then(({ scan, lost, stillMissing }) => {
        // A work that was not found keeps its whole list while its files come back one by one.
        const files = new Set(scan.chapters.map((chapter) => chapter.file))
        const found = [...files].join('|')
        const isPart = found !== '' && missingNow.current.has(id) && latest.current.series.find((series) => series.id === id)?.chapters.some((chapter) => !chapter.absolutePath && !files.has(chapter.file))
        if (isPart && filling.get(id)?.files !== found) {
          filling.set(id, { files: found, next: window.setTimeout(() => lookAgain(id, folder, changed), FILLING_MS) })
          return
        }
        filling.delete(id)
        const { kept } = actions.rescanSeries(id, scan, { changed: changed.map((name) => `${folder}\\${name}`), lost, stillMissing })
        // Its files left the folder one by one. Perhaps all of them have come to a place the app knows by now.
        if (kept) void missFiles(id)
      }).catch((error) => {
        console.error('Automatic folder rescan failed', folder, error)
        void missFiles(id)
      })
    }
    const off = window.mangaShelf.onFolderChanged(look)
    const offGone = window.mangaShelf.onFoldersGone((folders) => {
      const gone = new Set(folders.map(pathKey))
      for (const series of latest.current.series) if (!series.web && !isLoose(series) && gone.has(pathKey(series.rootPath))) void missFiles(series.id)
    })
    return () => {
      off()
      offGone()
      for (const { next } of filling.values()) window.clearTimeout(next)
    }
  }, [actions, missFiles])

  // Auto-import and download folders start once the library is loaded.
  useEffect(() => {
    if (!hasBackend() || !ready) return
    const offAuto = window.mangaShelf.onAutoImport(handleAutoImport)
    const offDownloads = window.mangaShelf.onDownloadSeries(handleDownloadSeries)
    const offFolders = window.mangaShelf.onDownloadFolders(handleDownloadFolders)
    const offMoved = window.mangaShelf.onDownloadsMoved((from, to, left) => {
      const before = latest.current.series
      // Works that lie in it were missing until now.
      withMovedFolder(latest.current, from, to, left).series.forEach(({ id, rootPath }, index) => { if (rootPath !== before[index].rootPath) actions.markSeriesMissing(id, false) })
      update((lib) => withMovedFolder(lib, from, to, left))
    })
    window.mangaShelf.autoImportReady()
    return () => {
      offAuto()
      offDownloads()
      offFolders()
      offMoved()
    }
  }, [ready, handleAutoImport, handleDownloadSeries, handleDownloadFolders, actions, update])

  const value = useMemo(() => ({
    library,
    ready,
    loadError,
    retryLoad,
    saveError,
    retrySave,
    storageNotice,
    dismissNotice: () => setStorageNotice(null),
    sitesLeft,
    dismissSites: () => setSitesLeft(null),
    recovery,
    startEmptyLibrary,
    useRecoveryBackup,
    keepEmptyLibrary,
    goBackToCopy,
    saveNow,
    replaceLibrary,
    openLibraryFolder,
    missingSeries,
    bulkLookup,
    findOnlineInfoForAll,
    importSeries,
    bringBackSaved,
    noteMoved,
    checkFiles,
    downloadMatch,
    resolveDownloadMatch,
    ...actions
  }), [library, ready, loadError, retryLoad, saveError, retrySave, storageNotice, sitesLeft, recovery, startEmptyLibrary, useRecoveryBackup, keepEmptyLibrary, goBackToCopy, saveNow, replaceLibrary, openLibraryFolder, missingSeries, bulkLookup, findOnlineInfoForAll, importSeries, bringBackSaved, noteMoved, checkFiles, downloadMatch, resolveDownloadMatch, actions])
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
}

export function useLibrary(): LibraryContextValue {
  const value = useContext(LibraryContext)
  if (!value) throw new Error('useLibrary outside LibraryProvider')
  return value
}

/* ---------- derived helpers ---------- */

export const volumesOf = (series: Series): Volume[] => seriesVolumes(series)

export function readSet(library: Library, seriesId: string): Set<string> {
  return new Set(library.read[seriesId] ?? [])
}

export const isVolumeFinished = (volume: Volume, read: Set<string>): boolean =>
  volume.chapters.length > 0 && volume.chapters.every((chapter) => read.has(chapter.key))

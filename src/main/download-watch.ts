import { promises as fsp, type Dirent } from 'node:fs'
import { join, resolve } from 'node:path'
import type {
  DownloadChapter,
  DownloadFolder,
  DownloadFolderStatus,
  DownloadLayout,
  DownloadSeriesEvent,
  DownloadSource
} from '../shared/download-folders'
import { sameTitle } from '../shared/chapter-list'
import { isPageName } from '../shared/scan-rules'
import { scanDownloadFolder, scanOwnFolder, type Joins, type KnownTitle, type OwnChapters, type SeriesScan } from './download-scan'
import { watchFolder, type FolderWatch } from './folder-watch'

export { detectDownloadLayout } from './download-scan'

/**
 * Watches the user's download folders (read-only) and reports complete, stable
 * chapters. `fs.watch` triggers a debounced sweep; a periodic full sweep covers
 * network and USB drives where fs.watch is unreliable. A file must keep the same
 * size and modification time for `stableMs` before it is reported, so a file
 * still being written (or a folder still being filled) is never imported early.
 *
 * Downloaders write temp names while a download runs (.part, .tmp, .crdownload,
 * .!qB, …); those are ignored entirely.
 */

interface PendingChapter {
  fingerprint: string
  since: number
  /** It lay there like this when the folder was looked at first. */
  initial: boolean
}

/** What a chapter's files look like now (compared from look to look), and when they were written or put here. */
interface ChapterState {
  fingerprint: string
  writtenAt: number
}

interface FolderState {
  folder: DownloadFolder
  watcher: FolderWatch | null
  timer?: NodeJS.Timeout
  poll?: NodeJS.Timeout
  stability?: NodeJS.Timeout
  running: boolean
  again: boolean
  /** Chapter ids already reported (name based); they are not announced again. */
  reported: Set<string>
  pending: Map<string, PendingChapter>
  firstSweep: boolean
  /** In the app's own folder: where to look for chapters that no list knows. Not everywhere at every look, for the folder can be a whole drive. */
  wide: 'all' | Set<string>
  /** Chapter folders there that say nothing of the app. */
  foreign: Set<string>
  /** Chapters there that were deleted. */
  deleted: Set<string>
  exists: boolean
  seriesCount: number
  chapterCount: number
  statusKey: string
}

export interface DownloadWatcherOptions {
  getFolders(): DownloadFolder[]
  /** Knows the titles of the library: loose files of those need no word for "chapter" in their name. */
  isInLibrary?: KnownTitle
  /** Knows which chapters the app made itself: in its own folder only those count. */
  own?: OwnChapters
  joins?: Joins
  onSeries(event: DownloadSeriesEvent): void
  /** A folder is there, at the start or once more. */
  onThere?(folder: DownloadFolder): void
  onFolders?(statuses: DownloadFolderStatus[]): void
  /** A folder linked while empty got content: remember its real layout. */
  onLayoutChange?(path: string, layout: DownloadLayout): void
  /** Wait after the last filesystem change before sweeping. */
  debounceMs?: number
  /** How long a file/folder must stay unchanged before it counts as complete. */
  stableMs?: number
  /** Full sweep interval; also reconnects a folder when fs.watch is unavailable. */
  pollMs?: number
  /** A file written this shortly before it was first seen came when it was written. */
  justNowMs?: number
}

const envNumber = (name: string): number | undefined => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Read page images directly inside a chapter folder (never writes). */
async function folderImages(folder: string): Promise<{ names: string[]; bytes: number; latest: number }> {
  const entries = await fsp.readdir(folder, { withFileTypes: true }).catch(() => [] as Dirent[])
  const names: string[] = []
  let bytes = 0
  let latest = 0
  for (const entry of entries) {
    if (!entry.isFile() || !isPageName(entry.name)) continue
    const stat = await fsp.stat(join(folder, entry.name)).catch(() => null)
    if (!stat) continue
    names.push(entry.name)
    bytes += stat.size
    latest = Math.max(latest, stat.mtimeMs)
  }
  return { names, bytes, latest }
}

/** A chapter file: its size and when it was written. A copy keeps the date of its original, but not that of its making. */
async function fileState(path: string): Promise<ChapterState | null> {
  const stat = await fsp.stat(path).catch(() => null)
  if (!stat || !stat.isFile()) return null
  return { fingerprint: `${stat.size}:${Math.round(stat.mtimeMs)}`, writtenAt: Math.max(stat.mtimeMs, stat.birthtimeMs) }
}

const NOTHING_KNOWN: OwnChapters = { inside: () => [], learn: async () => null }

const statusOf = ({ path, layout, own }: DownloadFolder, counts?: { series: number; chapters: number }): DownloadFolderStatus => ({
  path,
  layout,
  exists: !!counts,
  seriesCount: counts?.series ?? 0,
  chapterCount: counts?.chapters ?? 0,
  ...(own ? { own } : {})
})

export class DownloadWatcher {
  private readonly states = new Map<string, FolderState>()

  constructor(private readonly options: DownloadWatcherOptions) {}

  private get debounceMs(): number {
    return this.options.debounceMs ?? envNumber('MANGA_SHELF_DOWNLOAD_DEBOUNCE') ?? 1500
  }

  private get stableMs(): number {
    return this.options.stableMs ?? envNumber('MANGA_SHELF_DOWNLOAD_STABLE_MS') ?? 5000
  }

  private get pollMs(): number {
    return Math.max(100, this.options.pollMs ?? envNumber('MANGA_SHELF_DOWNLOAD_POLL') ?? 10_000)
  }

  /** Start (or restart) watching every configured folder; the folders are read now. */
  start(): void {
    this.stop()
    for (const folder of this.options.getFolders()) {
      const path = resolve(folder.path)
      const key = path.toLowerCase()
      if (this.states.has(key)) continue
      const state: FolderState = {
        folder: { path, layout: folder.layout, ...(folder.own ? { own: true as const } : {}) },
        watcher: null,
        running: false,
        again: false,
        reported: new Set(),
        pending: new Map(),
        firstSweep: true,
        wide: 'all',
        foreign: new Set(),
        deleted: new Set(),
        exists: false,
        seriesCount: 0,
        chapterCount: 0,
        statusKey: ''
      }
      this.states.set(key, state)
      this.watchRoot(state)
      state.poll = setInterval(() => {
        // A disconnected folder is watched again by the same timer.
        if (!state.watcher) this.watchRoot(state)
        this.schedule(state, 0)
      }, this.pollMs)
      state.poll.unref()
      this.schedule(state, 0)
    }
  }

  stop(): void {
    for (const state of this.states.values()) this.dispose(state)
    this.states.clear()
  }

  /** Current status of every configured folder (works before the watcher starts). */
  async status(): Promise<DownloadFolderStatus[]> {
    const folders = this.options.getFolders()
    return Promise.all(folders.map(async (folder) => {
      const path = resolve(folder.path)
      const state = this.states.get(path.toLowerCase())
      if (state?.statusKey) {
        return statusOf(state.folder, state.exists ? { series: state.seriesCount, chapters: state.chapterCount } : undefined)
      }
      const groups = await (folder.own ? scanOwnFolder(path, this.own) : scanDownloadFolder(path, folder.layout)).catch(() => null)
      return statusOf({ ...folder, path }, groups ? countOf(groups) : undefined)
    }))
  }

  /** Re-read one downloaded series; used by "Rescan folder" for flat download series. */
  async scanSource(source: DownloadSource): Promise<DownloadChapter[]> {
    const groups = await scanDownloadFolder(source.folder, source.layout, undefined, this.options.isInLibrary).catch(() => [])
    const isIt = (name: string): boolean => name.toLowerCase() === source.name.toLowerCase() || (source.layout === 'flat' && sameTitle(name, source.name))
    return groups.filter((group) => group.layout === source.layout && isIt(group.name)).flatMap((group) => group.chapters)
  }

  private dispose(state: FolderState): void {
    clearTimeout(state.timer)
    clearInterval(state.poll)
    clearTimeout(state.stability)
    state.timer = undefined
    state.poll = undefined
    state.stability = undefined
    state.watcher?.close()
    state.watcher = null
  }

  private get own(): OwnChapters {
    return this.options.own ?? NOTHING_KNOWN
  }

  private watchRoot(state: FolderState): void {
    // A folder that is not there ends its watch at once: the poll timer tries again.
    state.watcher ??= watchFolder(state.folder.path, (_event, name) => {
      if (state.wide !== 'all' && name) state.wide.add(name)
      else state.wide = 'all'
      this.schedule(state)
    }, () => {
      state.watcher = null
      this.schedule(state, 0)
    }, { onBack: () => this.schedule(state, 0) })
  }

  private schedule(state: FolderState, delay = this.debounceMs): void {
    if (!this.states.has(state.folder.path.toLowerCase())) return
    clearTimeout(state.timer)
    state.timer = setTimeout(() => void this.sweep(state), delay)
    state.timer.unref()
  }

  private armStability(state: FolderState): void {
    if (!state.pending.size) {
      clearTimeout(state.stability)
      state.stability = undefined
      return
    }
    if (state.stability) return
    state.stability = setTimeout(() => {
      state.stability = undefined
      this.schedule(state, 0)
    }, Math.max(100, this.stableMs + 100))
    state.stability.unref()
  }

  /** One read-only pass over a folder. Never throws. */
  private async sweep(state: FolderState): Promise<void> {
    if (state.running) {
      state.again = true
      return
    }
    state.running = true
    try {
      let groups: SeriesScan[]
      try {
        const works = state.wide
        if (works === 'all') state.deleted.clear()
        state.wide = new Set()
        groups = state.folder.own ? await scanOwnFolder(state.folder.path, this.own, { works, foreign: state.foreign, joins: this.options.joins })
          : await scanDownloadFolder(state.folder.path, state.folder.layout, (series, path) =>
          // A chapter folder that was reported before is trusted: looking into every
          // one again on each sweep would be slow on a large or a network folder.
            state.reported.has(`images:${join(state.folder.path, series, path).toLowerCase()}`), this.options.isInLibrary)
        if (!state.exists) this.watchRoot(state)
      } catch {
        state.wide = 'all'
        this.setStatus(state, undefined)
        this.disposeWatchers(state)
        return
      }
      this.adoptLayout(state, groups)
      const now = Date.now()
      const present = new Set<string>()
      const initial = state.firstSweep
      state.firstSweep = false
      const events: DownloadSeriesEvent[] = []
      for (const group of groups) {
        const ready: { id: string; since: number; initial: boolean; chapter: DownloadChapter }[] = []
        let unfinished = false
        for (const chapter of group.chapters) {
          const id = `${chapter.kind}:${chapter.path.toLowerCase()}`
          present.add(id)
          if (state.reported.has(id) || state.deleted.has(id)) continue
          const files = chapter.kind === 'images' ? await folderState(chapter.path) : await fileState(chapter.path)
          if (state.folder.own) {
            // It is whole: the app gives a chapter its name last.
            if (files) ready.push({ id, since: 0, initial, chapter: { ...chapter, arrivedAt: files.writtenAt } })
            else state.deleted.add(id)
            continue
          }
          if (!files) continue
          const pending = state.pending.get(id)
          if (!pending || pending.fingerprint !== files.fingerprint) {
            state.pending.set(id, { fingerprint: files.fingerprint, since: now, initial })
            unfinished = true
          } else if (now - pending.since < this.stableMs) unfinished = true
          else ready.push({ id, since: pending.since, initial: pending.initial, chapter: { ...chapter, arrivedAt: this.arrival(files, pending) } })
        }
        // What arrives together is told together: finished chapters wait for one that is
        // still being written, but not longer than they waited for themselves.
        if (!ready.length || (unfinished && ready.every(({ since }) => now - since < this.stableMs * 2))) continue
        for (const { id } of ready) {
          state.pending.delete(id)
          state.reported.add(id)
        }
        // No chapter is ready at the first look, so each one remembers whether it lay there then.
        for (const old of [true, false]) {
          const chapters = ready.filter((entry) => entry.initial === old).map(({ chapter }) => chapter)
          if (chapters.length) events.push({ folder: state.folder.path, layout: group.layout, name: group.name, seriesPath: group.seriesPath, chapters, initial: old })
        }
      }
      // Forget candidates that vanished while they were being written.
      for (const id of [...state.pending.keys()]) {
        if (!present.has(id)) state.pending.delete(id)
      }
      this.setStatus(state, countOf(groups))
      for (const event of events) this.options.onSeries(event)
      this.armStability(state)
    } catch (error) {
      console.error('Download folder sweep failed', state.folder.path, error)
    } finally {
      state.running = false
      if (state.again) {
        state.again = false
        this.schedule(state, 0)
      }
    }
  }

  /** When a chapter came here: when it was written, unless it was moved here with older dates while the app was looking. */
  private arrival(files: ChapterState, { since, initial }: PendingChapter): number {
    return initial || since - files.writtenAt < (this.options.justNowMs ?? 60_000) ? files.writtenAt : since
  }

  /** A folder linked while it was empty, or used differently since: remember how it is written now. */
  private adoptLayout(state: FolderState, groups: SeriesScan[]): void {
    if (!groups.length || groups.some((group) => group.layout === state.folder.layout)) return
    state.folder.layout = groups[0].layout
    try {
      this.options.onLayoutChange?.(state.folder.path, state.folder.layout)
    } catch (error) {
      console.error('Could not save the detected download layout', error)
    }
  }

  private setStatus(state: FolderState, counts: { series: number; chapters: number } | undefined): void {
    const existed = state.exists
    state.exists = !!counts
    state.seriesCount = counts?.series ?? 0
    state.chapterCount = counts?.chapters ?? 0
    const key = `${state.exists}|${state.folder.layout}|${state.seriesCount}|${state.chapterCount}`
    if (key === state.statusKey) return
    state.statusKey = key
    // A folder that just came back gets a fresh sweep; old files are not re-announced
    // because `reported` is kept for the session and the renderer skips existing chapters.
    if (!existed && state.exists) {
      this.schedule(state, 0)
      this.options.onThere?.(state.folder)
    }
    void this.status().then((statuses) => this.options.onFolders?.(statuses)).catch(() => undefined)
  }

  /**
   * Drop the root watch. It is recreated by the poll timer, which also covers a
   * folder that came back after being disconnected. Child folders are not watched
   * on purpose: their handles would keep Windows from renaming/removing the tree,
   * and the periodic sweep finds new chapters inside them anyway.
   */
  private disposeWatchers(state: FolderState): void {
    state.watcher?.close()
    state.watcher = null
  }
}

/** A chapter folder: how many pictures, their bytes and the latest write. It came here when it was made, or with its latest picture. */
async function folderState(path: string): Promise<ChapterState | null> {
  try {
    const images = await folderImages(path)
    if (!images.names.length) return null
    const stat = await fsp.stat(path).catch(() => null)
    return {
      fingerprint: `${images.names.length}:${images.bytes}:${Math.round(images.latest)}:${Math.round(stat?.mtimeMs ?? 0)}`,
      writtenAt: Math.max(images.latest, stat?.birthtimeMs ?? 0)
    }
  } catch {
    return null
  }
}

/** Counts for Settings. */
const countOf = (groups: SeriesScan[]): { series: number; chapters: number } => ({ series: groups.length, chapters: groups.reduce((sum, group) => sum + group.chapters.length, 0) })

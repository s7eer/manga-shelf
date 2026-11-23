import { promises as fsp, watch, type Dirent, type FSWatcher } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  isDownloadChapterFile,
  isIgnoredDownloadName,
  parseDownloadChapterName,
  seriesTitleFromDownloadFile,
  type DownloadChapter,
  type DownloadFolder,
  type DownloadFolderStatus,
  type DownloadLayout,
  type DownloadSeriesEvent,
  type DownloadSource
} from '../shared/download-folders'
import { normalizeTitle } from '../shared/online'
import { chapterKindOfFile, isPageName } from '../shared/scan-rules'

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

/** Complete chapters found in one folder pass, grouped by downloaded series. */
interface SeriesScan {
  name: string
  seriesPath: string
  chapters: DownloadChapter[]
  /** Chapters present in total (including already reported ones). */
  present: number
}

interface PendingChapter {
  fingerprint: string
  since: number
}

interface FolderState {
  folder: DownloadFolder
  watcher: FSWatcher | null
  timer?: NodeJS.Timeout
  poll?: NodeJS.Timeout
  stability?: NodeJS.Timeout
  running: boolean
  again: boolean
  /** Chapter ids already reported (name based); they are not announced again. */
  reported: Set<string>
  pending: Map<string, PendingChapter>
  firstSweep: boolean
  exists: boolean
  seriesCount: number
  chapterCount: number
  statusKey: string
}

export interface DownloadWatcherOptions {
  getFolders(): DownloadFolder[]
  onSeries(event: DownloadSeriesEvent): void
  onFolders?(statuses: DownloadFolderStatus[]): void
  /** A folder linked while empty got content: remember its real layout. */
  onLayoutChange?(path: string, layout: DownloadLayout): void
  /** Wait after the last filesystem change before sweeping. */
  debounceMs?: number
  /** How long a file/folder must stay unchanged before it counts as complete. */
  stableMs?: number
  /** Full sweep interval; also reconnects a folder when fs.watch is unavailable. */
  pollMs?: number
}

const envNumber = (name: string): number | undefined => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

/** True when the folder directly contains at least one page image. */
async function hasPageImages(folder: string): Promise<boolean> {
  const entries = await fsp.readdir(folder, { withFileTypes: true }).catch(() => [] as Dirent[])
  return entries.some((entry) => entry.isFile() && isPageName(entry.name))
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

/** A stable fingerprint of a chapter file. */
async function fileFingerprint(path: string): Promise<string | null> {
  const stat = await fsp.stat(path).catch(() => null)
  if (!stat || !stat.isFile()) return null
  return `${stat.size}:${Math.round(stat.mtimeMs)}`
}

/**
 * The layout preset for a folder: any subfolder holding chapters means the
 * HakuNeko-style "series folder" layout; only chapter files at the top means
 * "flat files". A missing or empty folder keeps the series preset.
 */
export async function detectDownloadLayout(folder: string): Promise<DownloadLayout> {
  const path = resolve(folder)
  try {
    const entries = await fsp.readdir(path, { withFileTypes: true })
    let series = 0
    let flat = 0
    for (const entry of entries) {
      if (isIgnoredDownloadName(entry.name)) continue
      if (entry.isFile()) {
        if (isDownloadChapterFile(entry.name)) flat++
        continue
      }
      if (!entry.isDirectory()) continue
      const children = await fsp.readdir(join(path, entry.name), { withFileTypes: true }).catch(() => [] as Dirent[])
      const hasChapter = children.some((child) => {
        if (isIgnoredDownloadName(child.name)) return false
        if (child.isFile()) return isDownloadChapterFile(child.name)
        if (!child.isDirectory()) return false
        return parseDownloadChapterName(child.name) !== null
      })
      if (hasChapter) series++
    }
    if (series > 0 && series >= flat) return 'series'
    if (flat > 0) return 'flat'
    return 'series'
  } catch {
    return 'series'
  }
}

const statusOf = (path: string, layout: DownloadLayout, counts?: { series: number; chapters: number }): DownloadFolderStatus => ({
  path,
  layout,
  exists: !!counts,
  seriesCount: counts?.series ?? 0,
  chapterCount: counts?.chapters ?? 0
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
        folder: { path, layout: folder.layout },
        watcher: null,
        running: false,
        again: false,
        reported: new Set(),
        pending: new Map(),
        firstSweep: true,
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
        return statusOf(state.folder.path, state.folder.layout, state.exists ? { series: state.seriesCount, chapters: state.chapterCount } : undefined)
      }
      const counts = await countChapters(path, folder.layout)
      return statusOf(path, folder.layout, counts ?? undefined)
    }))
  }

  /** Re-read one downloaded series; used by "Rescan folder" for flat download series. */
  async scanSource(source: DownloadSource): Promise<DownloadChapter[]> {
    const folder = resolve(source.folder)
    const groups = source.layout === 'series'
      ? await scanSeriesFolder(folder, source.name)
      : await scanFlatFolder(folder)
    const key = source.layout === 'flat' ? normalizeTitle(source.name) : source.name.toLowerCase()
    const found = groups.find((group) =>
      (source.layout === 'flat' ? normalizeTitle(group.name) : group.name.toLowerCase()) === key
    )
    return found?.chapters ?? []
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

  private watchRoot(state: FolderState): void {
    if (state.watcher) return
    try {
      const watcher = watch(state.folder.path, { persistent: false }, () => this.schedule(state))
      watcher.on('error', () => {
        watcher.close()
        if (state.watcher === watcher) state.watcher = null
      })
      state.watcher = watcher
    } catch {
      // Missing, disconnected or a drive that does not support watching: the poll timer retries.
      state.watcher = null
    }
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
      let entries: Dirent[]
      try {
        entries = await fsp.readdir(state.folder.path, { withFileTypes: true })
        if (!state.exists) this.watchRoot(state)
      } catch {
        this.setStatus(state, undefined)
        this.disposeWatchers(state)
        return
      }
      const known = (seriesName: string, entryName: string, kind: string): boolean =>
        state.reported.has(`${seriesName.toLowerCase()}|${kind}:${entryName.toLowerCase()}`)
      let seriesGroups = state.folder.layout === 'series'
        ? await scanSeriesFolder(state.folder.path, null, entries, known)
        : await scanFlatFolder(state.folder.path, entries)
      // A folder linked while it was empty has no detectable layout yet. When the
      // remembered preset finds no chapters, look at the actual content once and
      // adopt the other preset (HakuNeko folders vs flat files).
      if (!seriesGroups.length) {
        const detected = await detectDownloadLayout(state.folder.path)
        if (detected !== state.folder.layout) {
          state.folder.layout = detected
          try {
            this.options.onLayoutChange?.(state.folder.path, detected)
          } catch (error) {
            console.error('Could not save the detected download layout', error)
          }
          seriesGroups = detected === 'series'
            ? await scanSeriesFolder(state.folder.path, null, entries)
            : await scanFlatFolder(state.folder.path, entries)
        }
      }
      const now = Date.now()
      const present = new Set<string>()
      const ready = new Map<string, DownloadChapter[]>()
      const groupInfo = new Map<string, SeriesScan>()
      let chapterCount = 0
      for (const group of seriesGroups) {
        const groupKey = group.name.toLowerCase()
        groupInfo.set(groupKey, group)
        chapterCount += group.present
        for (const chapter of group.chapters) {
          const id = `${groupKey}|${chapterKeyOf(chapter)}`
          present.add(id)
          if (state.reported.has(id)) continue
          const fingerprint = chapter.kind === 'images' ? await folderFingerprint(chapter.path) : await fileFingerprint(chapter.path)
          if (!fingerprint) continue
          const pending = state.pending.get(id)
          if (!pending || pending.fingerprint !== fingerprint) {
            state.pending.set(id, { fingerprint, since: now })
            continue
          }
          if (now - pending.since < this.stableMs) continue
          state.pending.delete(id)
          state.reported.add(id)
          const list = ready.get(groupKey) ?? []
          list.push(chapter)
          ready.set(groupKey, list)
        }
      }
      // Forget candidates that vanished while they were being written.
      for (const id of [...state.pending.keys()]) {
        if (!present.has(id)) state.pending.delete(id)
      }
      this.setStatus(state, { series: seriesGroups.length, chapters: chapterCount })
      const initial = state.firstSweep
      state.firstSweep = false
      for (const [groupKey, chapters] of ready) {
        const group = groupInfo.get(groupKey)
        if (!group || !chapters.length) continue
        this.options.onSeries({
          folder: state.folder.path,
          layout: state.folder.layout,
          name: group.name,
          seriesPath: group.seriesPath,
          chapters,
          initial
        })
      }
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
    if (!existed && state.exists) this.schedule(state, 0)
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

const chapterKeyOf = (chapter: DownloadChapter): string => `${chapter.kind}:${chapter.name.toLowerCase()}`

/** A chapter-folder fingerprint: image count, total bytes and latest write. */
async function folderFingerprint(path: string): Promise<string | null> {
  try {
    const images = await folderImages(path)
    if (!images.names.length) return null
    const stat = await fsp.stat(path).catch(() => null)
    return `${images.names.length}:${images.bytes}:${Math.round(images.latest)}:${Math.round(stat?.mtimeMs ?? 0)}`
  } catch {
    return null
  }
}

/**
 * Chapters in a series folder:
 *   <root>/<Series>/<Chapter ...>/images
 *   <root>/<Series>/<chapter>.cbz | .zip | .pdf
 * A series folder without a readable chapter is skipped (it may still be copying).
 */
async function scanSeriesFolder(
  root: string,
  onlyName: string | null,
  rootEntries?: Dirent[],
  known?: (seriesName: string, entryName: string, kind: string) => boolean
): Promise<SeriesScan[]> {
  let entries = rootEntries
  if (!entries) entries = await fsp.readdir(root, { withFileTypes: true }).catch(() => [] as Dirent[])
  const groups: SeriesScan[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || isIgnoredDownloadName(entry.name)) continue
    if (onlyName && entry.name.toLowerCase() !== onlyName.toLowerCase()) continue
    const seriesPath = join(root, entry.name)
    const children = await fsp.readdir(seriesPath, { withFileTypes: true }).catch(() => [] as Dirent[])
    const chapters: DownloadChapter[] = []
    let present = 0
    for (const child of children) {
      if (isIgnoredDownloadName(child.name)) continue
      if (child.isFile()) {
        const kind = chapterKindOfFile(child.name)
        const parsed = parseDownloadChapterName(child.name)
        if (!kind || !parsed) continue
        present++
        chapters.push({
          name: child.name,
          path: join(seriesPath, child.name),
          kind,
          number: parsed.number,
          key: parsed.key,
          label: `Chapter ${parsed.key}`
        })
        continue
      }
      if (!child.isDirectory()) continue
      const parsed = parseDownloadChapterName(child.name)
      if (!parsed) continue
      // A chapter folder that was reported before is trusted; reading every image
      // again on each sweep would be slow on a large (or network) folder.
      if (!known?.(entry.name, child.name, 'images') && !(await hasPageImages(join(seriesPath, child.name)))) {
        continue // still being filled
      }
      present++
      chapters.push({
        name: child.name,
        path: join(seriesPath, child.name),
        kind: 'images',
        number: parsed.number,
        key: parsed.key,
        label: `Chapter ${parsed.key}`
      })
    }
    if (chapters.length) groups.push({ name: entry.name, seriesPath, chapters, present })
  }
  return groups
}

/** Chapters at the top of a flat folder: "<Series name> - Ch 12.cbz". */
async function scanFlatFolder(root: string, entries?: Dirent[]): Promise<SeriesScan[]> {
  if (!entries) entries = await fsp.readdir(root, { withFileTypes: true }).catch(() => [] as Dirent[])
  const groups = new Map<string, SeriesScan>()
  for (const entry of entries) {
    if (!entry.isFile() || isIgnoredDownloadName(entry.name)) continue
    const kind = chapterKindOfFile(entry.name)
    const parsed = parseDownloadChapterName(entry.name)
    if (!kind || !parsed) continue
    const name = seriesTitleFromDownloadFile(entry.name)
    if (!name) continue
    const key = name.toLowerCase()
    let group = groups.get(key)
    if (!group) {
      group = { name, seriesPath: root, chapters: [], present: 0 }
      groups.set(key, group)
    }
    group.present++
    group.chapters.push({
      name: entry.name,
      path: join(root, entry.name),
      kind,
      number: parsed.number,
      key: parsed.key,
      label: `Chapter ${parsed.key}`
    })
  }
  return [...groups.values()]
}

/** Counts for Settings before the watcher owns a folder. */
async function countChapters(path: string, layout: DownloadLayout): Promise<{ series: number; chapters: number } | null> {
  try {
    const stat = await fsp.stat(path)
    if (!stat.isDirectory()) return null
  } catch {
    return null
  }
  const groups = layout === 'series' ? await scanSeriesFolder(path, null) : await scanFlatFolder(path)
  return {
    series: groups.filter((group) => group.chapters.length > 0).length,
    chapters: groups.reduce((sum, group) => sum + group.present, 0)
  }
}


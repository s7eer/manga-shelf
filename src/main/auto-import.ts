import { promises as fsp } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { isBareNumber, isBox, isPlaceName } from '../shared/chapter-groups'
import { namesItsWork, readChapterName } from '../shared/chapter-name'
import type { ScanResult } from '../shared/types'
import { SKIPPED_FOLDER } from './chapter-folder'
import { drives } from './drives'
import { watchFolder, type FolderWatch } from './folder-watch'
import { folderOf, isOneByName, isSomethingToRead } from './photos-and-papers'

export interface AutoImportOptions {
  /** True when a series with this root folder is already in the library. */
  isInLibrary(path: string): boolean
  /** What lies in a subfolder: one series, or several when it is the folder of a site or a box of them. */
  scan(path: string): Promise<ScanResult | ScanResult[]>
  /** Did the app make this chapter folder itself, for a work of a site? Such a work is in the library already. */
  isOwnChapter?(path: string): Promise<boolean>
  /** Lower-cased subfolder names that were imported before; "." for the folder itself. */
  known(): string[]
  saveKnown(names: string[]): void
  onImport(scan: ScanResult): void
  /** Folders that look like photos or papers, after each look at them. */
  onLeftOut?(names: string[]): void
  /** Wait after the last change before looking (folders are often still being copied). */
  debounceMs?: number
  /** Also look every so often: fs.watch misses changes on some network and USB drives, and rests while somebody is in another program. */
  pollMs?: number
}

/** A folder in which nothing was found to read is looked through once more after this, or as soon as something comes into it. */
const NOTHING_COUNTS_MS = 60_000
/** The folder itself, among the names of those in it. */
const ITSELF = '.'
const isPlace = (name: string): boolean => isPlaceName(name) || isBareNumber(name)
/** Are these the volumes and chapters of one work, and no works? One number alone can be the title of one. */
const arePlaces = (names: readonly string[]): boolean => names.every(isPlace) && names.filter(isBareNumber).length !== 1
/** Each folder comes in by itself. One that is a single chapter keeps its whole name, or every chapter of Berserk would be a work called so. */
function underItsName(scan: ScanResult): ScanResult {
  const name = basename(scan.rootPath)
  return scan.chapters.length === 1 && scan.chapters[0].absolutePath === scan.rootPath && namesItsWork(readChapterName(name)) ? { ...scan, folderName: name } : scan
}
/** Of a folder that is left out so many inside it are asked whether something came into them. */
const FOLDERS_ASKED = 12
const lastChanges = async (folders: readonly string[]): Promise<string> =>
  (await Promise.all(folders.map((folder) => fsp.stat(folder).then(({ mtimeMs }) => mtimeMs, () => 0)))).join()

/**
 * Watches one folder (non-recursively, read-only) and reports each new subfolder
 * that contains chapters as a series to add, or each series in it. A subfolder is reported once; it is
 * forgotten again when it disappears, so removing a series from the library does
 * not bring it back. Subfolders without chapters yet (still copying) are retried
 * on the next change. What looks like photos or papers is left out, and named.
 * Somebody may choose the folder of a work itself: then its volumes and chapters
 * are no series, the whole is one, and from then on the library looks after it.
 */
export class AutoImporter {
  private folder: string | null = null
  private watcher: FolderWatch | null = null
  private timer: NodeJS.Timeout | undefined
  private poll: NodeJS.Timeout | undefined
  private running = false
  private again = false
  /** Folders with nothing but pictures so far: one chapter, or a series of which only the cover has been copied yet. */
  private readonly onlyPictures = new Map<string, string>()
  /** Folders that hold only what the app downloaded itself, and what lay in them then. */
  private readonly own = new Map<string, string>()
  /** Folders without anything to read: when something last came into them, and when they were looked through. */
  private readonly nothingIn = new Map<string, { filled: number; at: number }>()
  /** Folders that are left out, with those of their chapters, and when something was last put into them: until that changes they need no second look. */
  private readonly leftOut = new Map<string, { name: string; folders: string[]; changed: string }>()

  constructor(private readonly options: AutoImportOptions) {}

  get current(): string | null {
    return this.folder
  }

  /** Start watching `folder` (or stop with null) and look at it right away. */
  start(folder: string | null): void {
    this.stop()
    this.folder = folder ? resolve(folder) : null
    this.leftOut.clear()
    this.own.clear()
    if (!this.folder) return
    this.watchFolder()
    const pollMs = this.options.pollMs ?? 15_000
    this.poll = setInterval(() => {
      if (!this.watcher) this.watchFolder()
      this.schedule(0)
    }, pollMs)
    this.poll.unref()
    this.schedule(0)
  }

  stop(): void {
    clearTimeout(this.timer)
    clearInterval(this.poll)
    this.timer = undefined
    this.poll = undefined
    this.watcher?.close()
    this.watcher = null
    this.folder = null
  }

  private watchFolder(): void {
    if (!this.folder) return
    // A folder that is not there ends its watch at once: the poll timer tries again.
    this.watcher = watchFolder(this.folder, () => this.schedule(), () => {
      this.watcher = null
      this.schedule(0)
    }, { onBack: () => this.schedule(0) })
  }

  private schedule(delay = this.options.debounceMs ?? 2000): void {
    if (!this.folder) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.sweep(), delay)
    this.timer.unref()
  }

  /** Look for new series folders. Never throws. */
  async sweep(): Promise<void> {
    if (this.running) { this.again = true; return }
    const folder = this.folder
    if (!folder) return
    this.running = true
    try {
      let names: string[]
      if (!(await drives.isThere(folder))) return
      try {
        const entries = await fsp.readdir(folder, { withFileTypes: true })
        names = entries.filter((entry) => entry.isDirectory() && !SKIPPED_FOLDER.test(entry.name)).map((entry) => entry.name)
      } catch {
        return // folder missing or unreadable; try again on the next poll
      }
      const present = new Set([ITSELF, ...names.map((name) => name.toLowerCase())])
      const known = new Set(this.options.known().filter((name) => present.has(name)))
      for (const key of this.leftOut.keys()) if (!present.has(key)) this.leftOut.delete(key)
      const before = known.size
      const isWork = !isBox(basename(folder)) && arePlaces(names)
      if (isWork && known.size) known.add(ITSELF)
      if (known.has(ITSELF)) for (const name of names) if (isPlace(name)) known.add(name.toLowerCase())
      let changed = known.size !== before || before !== this.options.known().length
      for (const name of isWork ? [ITSELF] : names) {
        if (this.folder !== folder) return
        const key = name.toLowerCase()
        if (known.has(key)) continue
        const path = join(folder, name)
        if (this.options.isInLibrary(path)) {
          known.add(key)
          changed = true
          continue
        }
        try {
          const filled = (await fsp.stat(path)).mtimeMs
          const nothing = this.nothingIn.get(key)
          if (nothing?.filled === filled && Date.now() - nothing.at < NOTHING_COUNTS_MS) continue
          const last = this.leftOut.get(key)
          if (last && last.changed === await lastChanges(last.folders)) continue
          const inside = (await fsp.readdir(path)).sort().join('|')
          if (this.own.get(key) === inside) continue
          const all = [await this.options.scan(path)].flat().filter((scan) => scan.chapters.length && (!isWork || isOneByName(scan))).map(underItsName)
          if (all.length) this.nothingIn.delete(key)
          else this.nothingIn.set(key, { filled, at: Date.now() })
          const found = await this.notOwn(all)
          if (all.length && !found.length) this.own.set(key, inside)
          const wanted = await Promise.all(found.map(isSomethingToRead))
          const works = found.filter((_, index) => wanted[index])
          this.leftOut.delete(key)
          if (found.length && !works.length) {
            const folders = [path, ...found.flatMap((scan) => scan.chapters.filter(({ kind }) => kind === 'images').map((chapter) => folderOf(scan, chapter)))].slice(0, FOLDERS_ASKED)
            this.leftOut.set(key, { name: basename(path), folders, changed: await lastChanges(folders) })
          }
          if (!works.length || await this.stillFilling(path, key, works[0])) continue // maybe still copying
          known.add(key)
          if (isWork) for (const part of names) known.add(part.toLowerCase())
          changed = true
          for (const work of works) this.options.onImport(work)
        } catch {
          /* vanished or unreadable; retried next time */
        }
      }
      if (changed && this.folder === folder) this.options.saveKnown([...known])
      if (this.folder === folder) this.options.onLeftOut?.([...this.leftOut.values()].map((entry) => entry.name))
    } finally {
      this.running = false
      if (this.again) {
        this.again = false
        this.schedule()
      }
    }
  }

  /** Without the works whose every chapter the app downloaded itself: one folder can be for auto-import and for downloads. */
  private async notOwn(works: ScanResult[]): Promise<ScanResult[]> {
    const { isOwnChapter } = this.options
    if (!isOwnChapter) return works
    const others: ScanResult[] = []
    for (const work of works) for (const { file, absolutePath, kind } of work.chapters) {
      if (kind === 'images' && await isOwnChapter(absolutePath ?? join(work.rootPath, file))) continue
      others.push(work)
      break
    }
    return others
  }

  /** A folder that holds only pictures counts once two looks in a row found the same ones. */
  private async stillFilling(path: string, key: string, scan: ScanResult): Promise<boolean> {
    if (scan.chapters.length > 1 || scan.chapters[0].absolutePath !== scan.rootPath) return false
    const names = (await fsp.readdir(path)).sort().join('|')
    const same = this.onlyPictures.get(key) === names
    this.onlyPictures.set(key, names)
    if (same) { this.onlyPictures.delete(key); return false }
    this.schedule()
    return true
  }
}

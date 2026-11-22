import { promises as fsp, watch, type FSWatcher } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ScanResult } from '../shared/types'

export interface AutoImportOptions {
  /** True when a series with this root folder is already in the library. */
  isInLibrary(path: string): boolean
  scan(path: string): Promise<ScanResult>
  /** Lower-cased subfolder names that were imported before. */
  known(): string[]
  saveKnown(names: string[]): void
  onImport(scan: ScanResult): void
  /** Wait after the last change before looking (folders are often still being copied). */
  debounceMs?: number
  /** Also look every so often: fs.watch misses changes on some network and USB drives. */
  pollMs?: number
}

/**
 * Watches one folder (non-recursively, read-only) and reports each new subfolder
 * that contains chapters as a series to add. A subfolder is reported once; it is
 * forgotten again when it disappears, so removing a series from the library does
 * not bring it back. Subfolders without chapters yet (still copying) are retried
 * on the next change.
 */
export class AutoImporter {
  private folder: string | null = null
  private watcher: FSWatcher | null = null
  private timer: NodeJS.Timeout | undefined
  private poll: NodeJS.Timeout | undefined
  private running = false
  private again = false

  constructor(private readonly options: AutoImportOptions) {}

  get current(): string | null {
    return this.folder
  }

  /** Start watching `folder` (or stop with null) and look at it right away. */
  start(folder: string | null): void {
    this.stop()
    this.folder = folder ? resolve(folder) : null
    if (!this.folder) return
    this.watchFolder()
    const pollMs = this.options.pollMs ?? 60_000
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
    const folder = this.folder
    if (!folder) return
    try {
      const watcher = watch(folder, { recursive: false, persistent: false }, () => this.schedule())
      watcher.on('error', () => {
        // The folder went away (drive unplugged, deleted): the poll timer watches again later.
        watcher.close()
        if (this.watcher === watcher) this.watcher = null
      })
      this.watcher = watcher
    } catch {
      this.watcher = null
    }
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
      try {
        const entries = await fsp.readdir(folder, { withFileTypes: true })
        names = entries.filter((entry) => entry.isDirectory() && !/^(?:\$recycle\.bin|system volume information|\..*)$/i.test(entry.name)).map((entry) => entry.name)
      } catch {
        return // folder missing or unreadable; try again on the next poll
      }
      const present = new Set(names.map((name) => name.toLowerCase()))
      const known = new Set(this.options.known().filter((name) => present.has(name)))
      let changed = known.size !== this.options.known().length
      for (const name of names) {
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
          const scan = await this.options.scan(path)
          if (!scan.chapters.length) continue // maybe still copying
          known.add(key)
          changed = true
          this.options.onImport(scan)
        } catch {
          /* vanished or unreadable; retried next time */
        }
      }
      if (changed && this.folder === folder) this.options.saveKnown([...known])
    } finally {
      this.running = false
      if (this.again) {
        this.again = false
        this.schedule()
      }
    }
  }
}

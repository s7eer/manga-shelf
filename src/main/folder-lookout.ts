/**
 * Looks after the library folders Windows does not report on: those that are not
 * there right now (a drive that is unplugged, a share that is asleep, a folder
 * that was moved for a while) and those on drives that cannot be watched. When
 * one comes back or goes away, `changed` is told and the shelf reads it again.
 *
 * One look at a time, and never more than one: Windows can take most of a minute
 * to answer for a share that is gone, and the same few threads read the pages.
 */
import { promises as fsp } from 'node:fs'
import { parse, resolve } from 'node:path'

export interface FolderLookoutOptions {
  /** The folders nobody else watches right now. */
  unwatched: () => string[]
  /** All folders of one look together: a drive brings back many at once. */
  changed: (folders: string[]) => void
  everyMs?: number
  /** Test seam. */
  isFolder?: (path: string) => Promise<boolean>
}

const isFolderOnDisk = (path: string): Promise<boolean> => fsp.stat(path).then((stat) => stat.isDirectory(), () => false)

export class FolderLookout {
  private timer: NodeJS.Timeout | undefined
  private looking = false
  /** What the last look found, for each folder that is still unwatched. */
  private there = new Map<string, boolean>()

  constructor(private readonly options: FolderLookoutOptions) {}

  /** Call it whenever something may be unwatched; it stops by itself when nothing is. */
  watch(): void {
    if (this.timer || this.looking || !this.options.unwatched().length) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.look()
    }, this.options.everyMs ?? 15_000)
    this.timer.unref?.()
  }

  stop(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private async look(): Promise<void> {
    this.looking = true
    try {
      const { unwatched, changed, isFolder = isFolderOnDisk } = this.options
      /** A drive that is not there answers for everything on it. */
      const drives = new Map<string, boolean>()
      const before = this.there
      this.there = new Map()
      for (const folder of unwatched()) {
        const drive = parse(resolve(folder)).root
        if (!drives.has(drive)) drives.set(drive, await isFolder(drive))
        this.there.set(folder, drives.get(drive)! && (await isFolder(folder)))
      }
      // Removed from the library while looking: nobody waits for those. Seen for the first time counts as "was missing".
      const news = unwatched().filter((folder) => this.there.has(folder) && this.there.get(folder) !== (before.get(folder) ?? false))
      if (news.length) changed(news)
    } catch (error) {
      console.error('Looking for missing folders failed', error)
    } finally {
      this.looking = false
      this.watch()
    }
  }
}

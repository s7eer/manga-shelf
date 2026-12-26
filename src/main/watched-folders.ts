/**
 * The folders of the library while the app is open: what changes in them is told, and that one is not there any more.
 *
 * Each is watched as long as the person is in the app (folder-watch.ts). Whether it is still in its place is asked for
 * every few seconds: the watch of a folder that somebody renames or moves goes along with it, and never says so.
 */
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { drives } from './drives'
import { Changes, isOnlyRead } from './folder-changes'
import { watchFolder, type FolderWatch } from './folder-watch'

export interface WatchedFoldersOptions {
  /** This folder has to be read again; `changed`: files and folders in it that are other ones now. */
  tell(rootPath: string, changed?: string[]): void
  /** These are not where they were. They are not looked at again until somebody tracks them once more. */
  gone(rootPaths: string[]): void
  /** Known not to be there: somebody else looks for it (folder-lookout.ts). */
  isAway(rootPath: string): boolean
  /** How long the last look through a folder took (ms). */
  lookTook?(key: string): number
  everyMs?: number
  readAfterMs?: number
}

const EVERY_MS = 15_000

export class WatchedFolders {
  private readonly folders = new Map<string, { path: string; watcher: FolderWatch; changes: Changes }>()
  private timer: NodeJS.Timeout | undefined
  private checking = false

  constructor(private readonly options: WatchedFoldersOptions) {}

  /** These folders, by a key that ends in "\\", and no others. Called with every save. */
  track(roots: ReadonlyMap<string, string>): void {
    for (const key of [...this.folders.keys()]) if (!roots.has(key)) this.drop(key)
    // A folder that is not there is left to the lookout.
    for (const [key, path] of roots) if (!this.folders.has(key) && !this.options.isAway(path)) this.add(key, path)
    if (this.folders.size) this.timer ??= this.soon()
  }

  private add(key: string, path: string): void {
    const changes = new Changes((parts, touched) => void this.onlyRead(path, touched).then((read) => {
      if (this.folders.get(key)?.changes !== changes) return
      // What lies in the folder of another work is told by the watch of that one.
      const others = [...this.folders.keys()].filter((other) => other !== key && other.startsWith(key))
      const own = parts.filter((part) => !read.has(part) && !others.some((other) => `${join(path, part).toLowerCase()}\\`.startsWith(other)))
      if (own.length) this.options.tell(path, own)
    }), { lookTook: () => this.options.lookTook?.(key) ?? 0 })
    const watcher = watchFolder(path, (event, name) => changes.add(event, name), () => { if (this.drop(key)) this.options.gone([path]) }, { inside: true })
    this.folders.set(key, { path, watcher, changes })
  }

  /** The app reads the chapters itself: that is no reason to look into them once more. */
  private async onlyRead(path: string, parts: readonly string[]): Promise<Set<string>> {
    const read = new Set<string>()
    for (const part of parts) if (await fsp.stat(join(path, part)).then((stat) => isOnlyRead(stat, this.options.readAfterMs), () => false)) read.add(part)
    return read
  }

  private drop(key: string): boolean {
    const folder = this.folders.get(key)
    folder?.changes.stop()
    folder?.watcher.close()
    return this.folders.delete(key)
  }

  private soon(): NodeJS.Timeout {
    const timer = setTimeout(() => { this.timer = undefined; void this.check().finally(() => { if (this.folders.size) this.timer ??= this.soon() }) }, this.options.everyMs ?? EVERY_MS)
    timer.unref?.()
    return timer
  }

  /** Is each of them still where it was? One after the other: they are asked beside the pages somebody reads. */
  async check(): Promise<void> {
    if (this.checking) return
    this.checking = true
    try {
      const gone: string[] = []
      for (const [key, { path }] of [...this.folders]) if (await isGone(path) && this.drop(key)) gone.push(path)
      if (gone.length) this.options.gone(gone)
    } finally {
      this.checking = false
    }
  }

  stop(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    for (const key of [...this.folders.keys()]) this.drop(key)
  }
}

/** Not there, or on a drive that is not there. A folder that only refuses to be looked at is there. */
export async function isGone(path: string): Promise<boolean> {
  if (!(await drives.isThere(path))) return true
  return fsp.stat(path).then((stat) => !stat.isDirectory(), (error: NodeJS.ErrnoException) => /^ENO(?:ENT|TDIR)$/.test(error.code ?? ''))
}

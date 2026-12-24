/**
 * Looks for library folders that are not there: a drive that is unplugged, a
 * share that is asleep, a folder that was moved for a while. As soon as one is
 * back, `found` is told, and the shelf reads it again.
 *
 * Windows can take most of a minute to answer for a share that is gone, and the
 * few threads that wait for it are the same ones that read the pages. So a drive
 * or share is asked once for everything on it, and never again before it has answered.
 */
import { promises as fsp } from 'node:fs'
import { parse, resolve } from 'node:path'

type IsFolder = (path: string) => Promise<boolean>

/** A drive that only refuses to be looked at is there; its folders are asked themselves. */
const isFolderOnDisk: IsFolder = (path) =>
  fsp.stat(path).then((stat) => stat.isDirectory(), (error: NodeJS.ErrnoException) => path === parse(path).root && /^E(?:PERM|ACCES)$/.test(error.code ?? ''))

/** Which of these folders are not there, or did not answer in time. */
export async function foldersAway(folders: Iterable<string>, patienceMs = Infinity, isFolder = isFolderOnDisk): Promise<Set<string>> {
  const away = new Set(folders)
  const drives = new Map<string, string[]>()
  for (const folder of away) {
    const drive = parse(resolve(folder)).root
    const onDrive = drives.get(drive)
    if (onDrive) onDrive.push(folder)
    else drives.set(drive, [folder])
  }
  const answers: Promise<unknown> = Promise.all([...drives].map(async ([drive, onDrive]) => {
    if (await isFolder(drive)) for (const folder of onDrive) if (await isFolder(folder)) away.delete(folder)
  }))
  if (patienceMs === Infinity) await answers
  else {
    let timer: NodeJS.Timeout | undefined
    await Promise.race([answers, new Promise((done) => { timer = setTimeout(done, patienceMs) })])
    clearTimeout(timer)
  }
  // Late answers still arrive in `away`: they are not part of this one.
  return new Set(away)
}

export interface FolderLookoutOptions {
  /** Still a folder of the library? */
  wanted: (folder: string) => boolean
  /** All folders of one look together: a drive brings back many at once. */
  found: (folders: string[]) => void
  everyMs?: number
  /** Test seam. */
  isFolder?: IsFolder
}

const keyOf = (folder: string): string => resolve(folder).toLowerCase()

export class FolderLookout {
  private readonly away = new Map<string, string>()
  private timer: NodeJS.Timeout | undefined
  private looking = false

  constructor(private readonly options: FolderLookoutOptions) {}

  /** These are not there. The first look comes at once: they may only have been slow to answer. */
  lookFor(folders: Iterable<string>): void {
    for (const folder of folders) this.away.set(keyOf(folder), folder)
    this.wait(0)
  }

  isAway(folder: string): boolean {
    return this.away.has(keyOf(folder))
  }

  stop(): void {
    this.away.clear()
    clearTimeout(this.timer)
  }

  private wait(ms = this.options.everyMs ?? 15_000): void {
    if (this.looking || !this.away.size) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.look(), ms)
    this.timer.unref?.()
  }

  private async look(): Promise<void> {
    this.looking = true
    try {
      for (const [key, folder] of this.away) if (!this.options.wanted(folder)) this.away.delete(key)
      const asked = [...this.away.values()]
      const still = await foldersAway(asked, Infinity, this.options.isFolder)
      const found = asked.filter((folder) => !still.has(folder) && this.away.delete(keyOf(folder)))
      if (found.length) this.options.found(found)
    } catch (error) {
      console.error('Looking for missing folders failed', error)
    } finally {
      this.looking = false
      this.wait()
    }
  }
}

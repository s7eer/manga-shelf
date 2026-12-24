/**
 * Looks for library folders that are not there: a drive that is unplugged, a
 * share that is asleep, a folder that was moved for a while. As soon as one is
 * back, `found` is told, and the shelf reads it again.
 *
 * Windows takes twenty seconds to say that a computer on the network is switched
 * off. Each question waits for that in one of four threads, and the same four read
 * the pages: with two such computers, asked twice, the first page took 17 seconds.
 * So a drive or share is asked once for everything on it and never again before it
 * has answered, and only a few are asked at a time.
 */
import { promises as fsp } from 'node:fs'
import { parse, resolve } from 'node:path'

type IsFolder = (path: string) => Promise<boolean>

/** A drive that only refuses to be looked at is there; its folders are asked themselves. */
const isFolderOnDisk: IsFolder = (path) =>
  fsp.stat(path).then((stat) => stat.isDirectory(), (error: NodeJS.ErrnoException) => path === parse(path).root && /^E(?:PERM|ACCES)$/.test(error.code ?? ''))

export interface FolderLookoutOptions {
  /** Still a folder of the library? */
  wanted: (folder: string) => boolean
  /** All folders of one drive together: it brings back many at once. */
  found: (folders: string[]) => void
  everyMs?: number
  /** Test seam. */
  isFolder?: IsFolder
}

const keyOf = (folder: string): string => resolve(folder).toLowerCase()
const driveOf = (folder: string): string => parse(resolve(folder)).root.toLowerCase()
const isShare = (drive: string): boolean => drive.startsWith('\\\\')
/** Drives with a letter answer at once, as a rule, and never wait behind the network. A share that is there does not wait behind one that is not. */
const AT_ONCE = { letters: 1, shares: 2 }

export class FolderLookout {
  private readonly away = new Map<string, string>()
  /** Folders somebody waits for right now: he learns by himself that they are there. */
  private readonly quiet = new Set<string>()
  /** Drives with an open question, and when each of the others may be asked again. */
  private readonly asking = new Set<string>()
  private readonly due = new Map<string, number>()
  private readonly answered = new Set<(drive: string) => void>()
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly options: FolderLookoutOptions) {}

  /**
   * Which of these folders are not there. What has not answered after `patienceMs`
   * counts as not there, and `found` is told when it was only slow.
   */
  async missing(folders: Iterable<string>, patienceMs: number): Promise<Set<string>> {
    const asked = [...folders]
    const open = new Set(asked.map(driveOf))
    for (const folder of asked) this.quiet.add(keyOf(folder))
    let timer: NodeJS.Timeout | undefined
    const answers = new Promise<void>((done) => {
      const listen = (drive: string) => {
        open.delete(drive)
        if (open.size) return
        this.answered.delete(listen)
        done()
      }
      if (!open.size) return done()
      this.answered.add(listen)
      timer = setTimeout(() => { this.answered.delete(listen); done() }, patienceMs)
    })
    this.lookFor(asked)
    await answers
    clearTimeout(timer)
    for (const folder of asked) this.quiet.delete(keyOf(folder))
    return new Set(asked.filter((folder) => this.isAway(folder)))
  }

  /** These are not there. The first look comes at once: they may only have been slow to answer. */
  lookFor(folders: Iterable<string>): void {
    for (const folder of folders) {
      this.away.set(keyOf(folder), folder)
      this.due.delete(driveOf(folder))
    }
    this.look()
  }

  isAway(folder: string): boolean {
    return this.away.has(keyOf(folder))
  }

  stop(): void {
    this.away.clear()
    clearTimeout(this.timer)
  }

  /** Asks every drive whose turn it is, as many at a time as may be. */
  private look(): void {
    clearTimeout(this.timer)
    const drives = new Map<string, string[]>()
    for (const [key, folder] of this.away) {
      if (!this.quiet.has(key) && !this.options.wanted(folder)) this.away.delete(key)
      else drives.set(driveOf(folder), [...(drives.get(driveOf(folder)) ?? []), folder])
    }
    const now = Date.now()
    let next = Infinity
    for (const [drive, folders] of drives) {
      if (this.asking.has(drive)) continue
      const due = this.due.get(drive) ?? 0
      if (due > now) next = Math.min(next, due)
      else if ([...this.asking].filter((other) => isShare(other) === isShare(drive)).length < (isShare(drive) ? AT_ONCE.shares : AT_ONCE.letters)) void this.ask(drive, folders)
    }
    if (next === Infinity) return
    this.timer = setTimeout(() => this.look(), next - now)
    this.timer.unref?.()
  }

  private async ask(drive: string, folders: string[]): Promise<void> {
    const isFolder = this.options.isFolder ?? isFolderOnDisk
    this.asking.add(drive)
    const there: string[] = []
    try {
      if (await isFolder(parse(resolve(folders[0])).root)) for (const folder of folders) if (await isFolder(folder)) there.push(folder)
    } catch (error) {
      console.error('Looking for missing folders failed', drive, error)
    }
    this.asking.delete(drive)
    this.due.set(drive, Date.now() + (this.options.everyMs ?? 15_000))
    // One that went missing while this drive was asked was not part of the question.
    const asked = new Set(folders.map(keyOf))
    for (const key of this.away.keys()) if (!asked.has(key) && driveOf(key) === drive) this.due.delete(drive)
    const back = there.filter((folder) => this.away.delete(keyOf(folder)) && !this.quiet.has(keyOf(folder)))
    if (back.length) this.options.found(back)
    for (const listen of [...this.answered]) listen(drive)
    this.look()
  }
}

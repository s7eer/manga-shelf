/**
 * A small list the app keeps for itself, as JSON: the downloads that wait, the chapters on disk, the names of a novel. It
 * is written like the library (fs-safe.ts): on the drive before it takes its place, so that a power cut leaves the old one
 * or the new one. Beside it lies a copy (`.bak`) that is at least some minutes behind, for whatever else can happen to a
 * file. One that cannot be read is put aside and never written over.
 */
import { existsSync, renameSync, statSync } from 'node:fs'
import { backupPaths, isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'

/** The copy moves on at most this often: one that is written together with the file protects from little. */
const COPY_EVERY_MS = 10 * 60_000

/** A file that cannot be read is no longer in the way, and not lost for whoever can read it. */
function putAside(path: string): void {
  if (!existsSync(path)) return
  try {
    renameSync(path, `${path}.corrupt-${Date.now()}`)
  } catch (error) {
    console.error('A damaged file could not be put aside', path, error)
  }
}

export interface KeptFileOptions {
  copyEveryMs?: number
  now?: () => number
}

export interface KeptRead {
  /** What is in the file, or in its copy when the file is damaged or gone. Undefined when there is nothing. */
  raw: unknown
  /** There was a list, and neither it nor its copy can be read. */
  lost: boolean
}

export class KeptFile {
  /** Another program held the file when it was read, so nobody knows what is in it. */
  private unread = false

  /** `isIt` says whether what was read is such a list at all. */
  constructor(readonly path: string, private readonly isIt: (raw: unknown) => boolean, private readonly options: KeptFileOptions = {}) {}

  read(): KeptRead {
    const own = this.open(this.path)
    if (own.state === 'there') return { raw: own.raw, lost: false }
    this.unread = own.state === 'held'
    const copy = this.open(this.copy)
    // Also a copy: it would be told as lost at every start.
    for (const [path, { state }] of [[this.path, own], [this.copy, copy]] as const) if (state === 'damaged') putAside(path)
    return { raw: copy.raw, lost: copy.state !== 'there' && (own.state !== 'missing' || copy.state !== 'missing') }
  }

  /** For the start of the app: what an earlier run wrote has been on the drive for long, so the copy may have it too. */
  readAtStart(): KeptRead {
    const found = this.read()
    try {
      if (found.raw !== undefined && !this.unread && this.isCopyBehind()) writeTextDurablySync(this.copy, JSON.stringify(found.raw), { backup: false })
    } catch (error) {
      console.error('The copy of a file could not be renewed', this.copy, error)
    }
    return found
  }

  /** Throws when it cannot be written; the list on the drive is the last one then. `copyToo`: the copy may not lack this change. */
  write(value: unknown, copyToo = false): void {
    if (this.unread) putAside(this.path)
    this.unread = false
    const text = JSON.stringify(value)
    writeTextDurablySync(this.path, text, { backup: !copyToo && this.isCopyDue(), backupGenerations: 1, validate: (written) => this.parse(written) !== undefined })
    if (copyToo) writeTextDurablySync(this.copy, text, { backup: false })
  }

  private get copy(): string {
    return backupPaths(this.path, 1)[0]
  }

  private parse(text: string): unknown {
    try {
      const raw: unknown = JSON.parse(text)
      return this.isIt(raw) ? raw : undefined
    } catch {
      return undefined
    }
  }

  private open(path: string): { raw?: unknown; state: 'there' | 'missing' | 'damaged' | 'held' } {
    let text: string
    try {
      text = readTextWithRetry(path)
    } catch (error) {
      if (isMissingError(error)) return { state: 'missing' }
      console.error('A file of the app could not be opened', path, error)
      return { state: 'held' }
    }
    const raw = this.parse(text)
    if (raw === undefined) console.error('A file of the app is damaged', path)
    return raw === undefined ? { state: 'damaged' } : { raw, state: 'there' }
  }

  private isCopyBehind(): boolean {
    return existsSync(this.path) && (!existsSync(this.copy) || statSync(this.copy).mtimeMs < statSync(this.path).mtimeMs)
  }

  private isCopyDue(): boolean {
    try {
      const age = (this.options.now?.() ?? Date.now()) - statSync(this.copy).mtimeMs
      return age < -60_000 || age >= (this.options.copyEveryMs ?? COPY_EVERY_MS) // Below zero: the clock was set back meanwhile.
    } catch {
      return true
    }
  }
}

/**
 * The backup that is made by itself: at once when a folder is chosen, then every seven days while the app is used. The
 * last three stay. Nothing is ever deleted that was not made here, and never the last one that is whole.
 */
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { backupName, BACKUP_ENDING, type SavedBackup, type WeeklyBackup } from '../../shared/backup'
import { describeError } from '../../shared/errors'
import { drives } from '../drives'
import { errorCode, readTextWithRetry, writeTextDurablySync } from '../fs-safe'
import type { SaveOptions } from './save'
import { BackupError } from './source'

export interface WeeklyOptions {
  /** The app's data folder: what was made is noted there. */
  directory: string
  /** The folder the person chose, kept in the settings. */
  folder(): string | null
  setFolder(folder: string | null): void
  save(target: string, options: SaveOptions): Promise<SavedBackup>
  /** False for an app with nothing in it: its backup would push the good ones out. */
  isWorthIt(): boolean
  now?(): number
  everyMs?: number
}

/** What is known of the backups in one folder. Without it a new one is made, and the older ones are left alone. */
interface Notes {
  folder: string
  /** Files that were made here, the newest first. */
  made: string[]
  since: number
  last?: { at: number; bytes: number }
  problem?: string
  toldAt?: number
}

const DAY_MS = 24 * 60 * 60_000
const EVERY_MS = 7 * DAY_MS
const KEEP = 3
/** So long without a backup is something the person should know, and again every week. */
const TOO_LONG_MS = 21 * DAY_MS
const TELL_AGAIN_MS = 7 * DAY_MS
const AWAY = 'The backup folder was not found.'
/** Half a file of ours that an earlier try left behind. */
const UNFINISHED = /^~Manga Shelf \d{4}-\d{2}-\d{2}(?: \(\d+\))?\.mangashelf\.tmp$/

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

export class WeeklyBackups {
  private readonly file: string
  private running: Promise<unknown> | null = null

  constructor(private readonly options: WeeklyOptions) {
    this.file = join(options.directory, 'weekly-backup.json')
  }

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private notes(folder: string): Notes {
    try {
      const raw = JSON.parse(readTextWithRetry(this.file)) as Partial<Notes>
      if (raw.folder === folder && Array.isArray(raw.made)) {
        const { last } = raw
        return {
          folder, since: isTime(raw.since) ? raw.since : this.now(),
          // Only names: nothing in this file may lead anywhere else.
          made: raw.made.filter((name) => typeof name === 'string' && name.endsWith(BACKUP_ENDING) && !/[\\/:]/.test(name)),
          ...(last && isTime(last.at) && isTime(last.bytes) ? { last: { at: last.at, bytes: last.bytes } } : {}),
          ...(typeof raw.problem === 'string' ? { problem: raw.problem } : {}), ...(isTime(raw.toldAt) ? { toldAt: raw.toldAt } : {})
        }
      }
    } catch { /* None yet, or damaged. */ }
    return { folder, made: [], since: this.now() }
  }

  private keep(notes: Notes): void {
    try {
      writeTextDurablySync(this.file, JSON.stringify({ version: 1, ...notes }, null, 1), { backup: false })
    } catch (error) {
      console.error('What is known of the weekly backups could not be written', error)
    }
  }

  state(): WeeklyBackup {
    const folder = this.options.folder()
    if (!folder) return { folder: null, last: null, problem: null }
    const { last = null, problem = null } = this.notes(folder)
    return { folder, last, problem }
  }

  /** From now on in this folder, and the first one at once. When that does not work, everything stays as it was. */
  async choose(folder: string, options: SaveOptions = {}): Promise<WeeklyBackup> {
    await this.running?.catch(() => {})
    await this.once(() => this.make(this.notes(folder), options))
    this.options.setFolder(folder)
    return this.state()
  }

  stop(): WeeklyBackup {
    this.options.setFolder(null)
    return this.state()
  }

  /** Makes one when it is time. Answers with a sentence when there has been none for too long. */
  async due(options: SaveOptions = {}): Promise<string | null> {
    const folder = this.options.folder()
    if (!folder || this.running) return null
    const notes = this.notes(folder)
    const now = this.now()
    // One that lies ahead was made while the clock was wrong.
    if (notes.last && notes.last.at <= now + DAY_MS && now - notes.last.at < (this.options.everyMs ?? EVERY_MS)) return null
    if (!this.options.isWorthIt()) return null
    try {
      await this.once(() => this.make(notes, { ...options, gently: true }))
      return null
    } catch (error) {
      console.error('The weekly backup could not be made', error)
      const since = notes.last && notes.last.at <= now ? notes.last.at : notes.since
      const tell = now - since > TOO_LONG_MS && !(notes.toldAt && notes.toldAt <= now && now - notes.toldAt < TELL_AGAIN_MS)
      const problem = error instanceof BackupError ? error.message : describeError(error)
      this.keep({ ...this.notes(folder), problem, ...(tell ? { toldAt: now } : {}) })
      const day = new Date(since).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
      return tell ? `No weekly backup has been made since ${day}. ${problem}${problem === AWAY ? ' Connect the drive, or choose another folder.' : ''}` : null
    }
  }

  private async once<T>(work: () => Promise<T>): Promise<T> {
    const run = work()
    this.running = run
    try {
      return await run
    } finally {
      if (this.running === run) this.running = null
    }
  }

  private async make(notes: Notes, options: SaveOptions): Promise<void> {
    const { folder } = notes
    const isThere = await drives.isThere(folder) && await fsp.stat(folder).then((stat) => stat.isDirectory(), () => false)
    if (!isThere) throw new BackupError(AWAY)
    const there = await fsp.readdir(folder)
    for (const name of there) if (UNFINISHED.test(name)) await fsp.rm(join(folder, name), { force: true }).catch(() => {})

    let { made } = notes
    const remove = async (name: string): Promise<void> => {
      await fsp.rm(join(folder, name), { force: true }).catch((error) => console.error('An old backup could not be deleted', error))
      made = made.filter((other) => other !== name)
    }
    const at = this.now()
    let name = backupName(new Date(at))
    // A file of this name that was not made here is of another PC, or the person made it.
    for (let count = 2; there.includes(name) && !made.includes(name); count++) name = backupName(new Date(at)).replace(BACKUP_ENDING, ` (${count})${BACKUP_ENDING}`)
    for (;;) {
      try {
        const { bytes } = await this.options.save(join(folder, name), options)
        made = [name, ...made.filter((other) => other !== name)]
        for (const old of made.slice(KEEP)) await remove(old)
        this.keep({ folder, made, since: notes.since, last: { at, bytes } })
        return
      } catch (error) {
        const isFull = errorCode(error) === 'ENOSPC' || (error instanceof BackupError && / are free there\./.test(error.message))
        const oldest = made.filter((other) => there.includes(other)).at(-1)
        if (!isFull || !oldest || made.filter((other) => there.includes(other)).length < 2) {
          // A folder that was only tried leaves no trace.
          if (folder === this.options.folder()) this.keep({ ...notes, made })
          throw error
        }
        await remove(oldest)
      }
    }
  }
}

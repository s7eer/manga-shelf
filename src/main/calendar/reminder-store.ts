/**
 * The works somebody wants to be reminded of, in userData/reminders.json: a file of its own, so an older version that
 * knows nothing of reminders cannot lose them with the library. What a later version adds to an entry is kept.
 */
import { existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { readReminder, sinceOf, type Reminder, type RemindOf } from '../../shared/calendar/reminders'
import { backupPaths, isMissingError, readTextWithRetry, writeTextDurablySync } from '../fs-safe'
import { CarriedFields, type Shape } from '../library-carry'
import { movedUrl, type SiteMove } from '../../shared/site-moves'

const SHAPE: Shape = { names: () => ['reminders'], list: { works: { names: (work) => [`work ${String(work.id)}`] } }, skip: ['version'] }
const MOST = 500

interface Stored { works: Reminder[] }

/** The reminders in a file, and beside them what a later version noted there. Null when it is no such file. */
function readStored(raw: unknown): { stored: Stored; carried: CarriedFields } | null {
  const list = (raw as { works?: unknown } | null)?.works
  if (!Array.isArray(list)) return null
  const became = new Map<object, object>()
  const works: Reminder[] = []
  for (const entry of list.slice(0, MOST)) {
    const reminder = readReminder(entry)
    if (!reminder || works.some(({ id }) => id === reminder.id)) continue
    works.push(reminder)
    became.set(entry as object, reminder)
  }
  const stored = { works }
  return { stored, carried: new CarriedFields(raw, stored, became, SHAPE) }
}

export class ReminderStore {
  readonly file: string
  private data: Stored | null = null
  private carried = new CarriedFields()

  constructor(directory: string, private readonly now: () => number = Date.now) {
    this.file = join(directory, 'reminders.json')
  }

  list(): Reminder[] {
    return (this.data ??= this.load()).works
  }

  /**
   * Some sites have another address now, so the works on them have another page. A reminder does not say which site its page is
   * of, so one that lies where a site is today stays. Null when there is nothing to do, or it could not be written: then later.
   */
  move(places: readonly SiteMove[]): Reminder[] | null {
    const isHere = (url: string): boolean => places.some(({ baseUrl }) => url.startsWith(`${baseUrl}/`))
    const pageNow = (url: string): string => (isHere(url) ? url : places.map(({ baseUrl, former }) => movedUrl(url, baseUrl, former)).find((moved) => moved !== url) ?? url)
    const works = this.list().map((old) => { const site = old.site && pageNow(old.site); return site === old.site ? old : { ...old, site } })
    if (works.every((work, index) => work === this.list()[index])) return null
    try {
      return this.save(works)
    } catch (error) {
      console.error('The reminders could not go along with their sites', error)
      return null
    }
  }

  private read(file: string): Stored | null {
    try {
      const read = readStored(JSON.parse(readTextWithRetry(file)))
      if (read) this.carried = read.carried
      return read && read.stored
    } catch (error) {
      if (!isMissingError(error)) console.error('The reminders could not be read from', file, error)
      return null
    }
  }

  private load(): Stored {
    const main = this.read(this.file)
    if (main) return main
    // One that cannot be read is put aside: the next save would write over it.
    if (existsSync(this.file)) try { renameSync(this.file, `${this.file}.corrupt-${this.now()}`) } catch { /* in use: then it stays where it is */ }
    for (const copy of backupPaths(this.file)) { const older = this.read(copy); if (older) return older }
    return { works: [] }
  }

  /** The bells of a backup: those of other works are added. */
  bringIn(raw: unknown): void {
    const read = readStored(raw)
    const own = new Set(this.list().map(({ id }) => id))
    const added = read?.stored.works.filter(({ id }) => !own.has(id)) ?? []
    if (!read || !added.length) return
    this.save([...this.list(), ...added].slice(0, MOST), read.carried)
    // Read again: from now on what a later version noted about them stays too.
    this.data = this.read(this.file) ?? this.data
  }

  private save(works: Reminder[], others?: CarriedFields): Reminder[] {
    const whole = structuredClone({ works })
    this.carried.putBack(whole)
    others?.putBack(whole)
    writeTextDurablySync(this.file, JSON.stringify({ version: 1, ...whole }, null, 1))
    this.data = { works }
    return works
  }

  set(work: RemindOf, on: boolean): Reminder[] {
    const others = this.list().filter(({ id }) => id !== work.id)
    if (!on) return others.length === this.list().length ? this.list() : this.save(others)
    const { last, ...of } = work
    const reminder = this.list().some(({ id }) => id === work.id) ? null : readReminder({ ...of, since: this.now(), told: last ? [last] : [] })
    return reminder && others.length < MOST ? this.save([reminder, ...others]) : this.list()
  }

  /** What was told and what is expected next. One that was switched off meanwhile stays off. Only a clock that stood wrong moves the time it was switched on. */
  keep(changed: readonly Reminder[]): Reminder[] {
    const news = new Map(changed.map((reminder) => [reminder.id, reminder]))
    return this.save(this.list().map((old) => { const fresh = news.get(old.id); return fresh ? { ...fresh, id: old.id, since: sinceOf(old.since, fresh.since) } : old }))
  }
}

import { createHash, randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { NAMES_KEPT, readNames, type KnownName } from '../shared/translate'
import { nameKey } from '../shared/title-key'

/** In place of the chapter: a name the person wrote or corrected. */
const BY_HAND = 'you'

interface SavedName extends KnownName {
  /** The chapter that brought it, so making that chapter again starts afresh. */
  from: string
}

/**
 * The names of each translated work and how they were written in Arabic, so a
 * character keeps one name from chapter to chapter, whichever AI translates.
 */
export class WorkNames {
  /** Changes one after another: a long chapter has several requests out at once. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly directory: string) {}

  async of(work: string): Promise<KnownName[]> {
    await this.queue
    return (await this.read(work)).map(({ name, arabic }) => ({ name, arabic }))
  }

  /** Keep new names; one already known stays as it was first written. */
  add(work: string, from: string, names: KnownName[]): Promise<void> {
    return this.change(work, (saved) => {
      const known = new Set(saved.map((entry) => nameKey(entry.name)))
      const fresh = names.filter(({ name }) => {
        const key = nameKey(name)
        if (!key || known.has(key)) return false
        known.add(key)
        return true
      })
      return fresh.length ? [...saved, ...fresh.map((entry) => ({ ...entry, from }))].slice(0, NAMES_KEPT) : saved
    })
  }

  /**
   * The person corrects a name, adds one, or takes one out (null). What they wrote stays,
   * also when the chapter that brought the name is translated again.
   */
  set(work: string, name: string, arabic: string | null): Promise<void> {
    const key = nameKey(name)
    if (!key) return Promise.resolve()
    return this.change(work, (saved) => {
      const at = saved.findIndex((entry) => nameKey(entry.name) === key)
      if (arabic === null) return at < 0 ? saved : saved.filter((_entry, index) => index !== at)
      if (at >= 0) return saved.map((entry, index) => (index === at ? { ...entry, arabic, from: BY_HAND } : entry))
      // Theirs goes first: a full book gives up its oldest found name, never one they wrote.
      return [{ name, arabic, from: BY_HAND }, ...saved].slice(0, NAMES_KEPT)
    })
  }

  /** Forget the names one chapter brought. */
  drop(work: string, from: string): Promise<void> {
    return this.change(work, (saved) => (saved.some((entry) => entry.from === from) ? saved.filter((entry) => entry.from !== from) : saved))
  }

  private change(work: string, edit: (saved: SavedName[]) => SavedName[]): Promise<void> {
    if (!nameKey(work)) return Promise.resolve()
    const done = this.queue.then(async () => {
      const saved = await this.read(work)
      const next = edit(saved)
      if (next === saved) return
      const file = this.fileFor(work)
      const temporary = `${file}.${randomUUID()}.tmp`
      await fsp.mkdir(this.directory, { recursive: true })
      await fsp.writeFile(temporary, JSON.stringify({ version: 1, work, names: next }), 'utf8')
      await fsp.rename(temporary, file)
    })
    this.queue = done.catch(() => {})
    return done
  }

  private async read(work: string): Promise<SavedName[]> {
    if (!nameKey(work)) return []
    try {
      const saved = JSON.parse(await fsp.readFile(this.fileFor(work), 'utf8')) as { names?: unknown }
      const from = new Map((Array.isArray(saved.names) ? saved.names : []).map((entry: Partial<SavedName> | null) => [entry?.name, entry?.from]))
      return readNames(saved.names).map((entry) => ({ ...entry, from: String(from.get(entry.name) ?? '') }))
    } catch {
      return []
    }
  }

  /** The same work read from another site shares its names. */
  private fileFor(work: string): string {
    return join(this.directory, `${createHash('sha256').update(nameKey(work)).digest('hex').slice(0, 40)}.json`)
  }
}

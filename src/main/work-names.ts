import { createHash, randomUUID } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { NAMES_KEPT, NAMES_SENT, cleanLine, isGender, readNames, type Gender, type KnownName } from '../shared/translate'
import { nameKey } from '../shared/title-key'

/** In place of the chapter: a name the person wrote or corrected. */
const BY_HAND = 'you'

interface SavedName extends KnownName {
  /** The chapter that brought it, so making that chapter again starts afresh. */
  from: string
}

/** Who says "I" in the telling of a novel. The name is empty when it was not said. */
export interface Teller {
  name: string
  gender: Gender
}

/** A teller out of a model's answer or a saved book; null when nobody says "I". */
export function readTeller(value: unknown): Teller | null {
  const raw = value as Partial<Record<keyof Teller, unknown>> | null
  return isGender(raw?.gender) ? { name: cleanLine(raw.name)?.slice(0, 60) ?? '', gender: raw.gender } : null
}

interface Book {
  names: SavedName[]
  /** The one who told what was translated last. */
  teller: Teller | null
}

/**
 * The names of each translated work and how they were written in Arabic, so a
 * character keeps one name from chapter to chapter, whichever AI translates.
 */
export class WorkNames {
  /** Changes one after another: a long chapter has several requests out at once. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly directory: string) {}

  /** The names of a work; with `most`, those that matter most: what the person wrote, then the first ones, which are its main characters. */
  async of(work: string, most = NAMES_KEPT): Promise<KnownName[]> {
    await this.queue
    const { names } = await this.read(work)
    const ranked = names.length > most ? [...names.filter(({ from }) => from === BY_HAND), ...names.filter(({ from }) => from !== BY_HAND)] : names
    return ranked.slice(0, most).map(({ from: _from, ...entry }) => entry)
  }

  /** Who told the part that was translated last, as far as it is known. */
  async teller(work: string): Promise<Teller | null> {
    await this.queue
    return (await this.read(work)).teller
  }

  /**
   * Keep new names, and who tells the story when somebody does. A name already known stays as it was first
   * written; whether it is a man or a woman may show later, and then what the story said last counts.
   */
  add(work: string, from: string, names: KnownName[], teller: Teller | null = null): Promise<void> {
    return this.change(work, (book) => {
      const places = new Map(book.names.map((entry, index) => [nameKey(entry.name), index]))
      const next = [...book.names]
      let changed = false
      for (const entry of names) {
        const key = nameKey(entry.name)
        const at = places.get(key)
        if (!key || (at !== undefined && (!entry.gender || next[at].gender === entry.gender))) continue
        changed = true
        if (at !== undefined) next[at] = { ...next[at], gender: entry.gender }
        else { places.set(key, next.length); next.push({ ...entry, from }) }
      }
      const same = !teller || (teller.name === book.teller?.name && teller.gender === book.teller.gender)
      return changed || !same ? { names: next.slice(0, NAMES_KEPT), teller: teller ?? book.teller } : book
    })
  }

  /**
   * The person corrects a name, adds one, or takes one out (null). What they wrote stays,
   * also when the chapter that brought the name is translated again.
   */
  set(work: string, name: string, arabic: string | null): Promise<void> {
    const key = nameKey(name)
    if (!key) return Promise.resolve()
    return this.rename(work, (saved) => {
      const at = saved.findIndex((entry) => nameKey(entry.name) === key)
      if (arabic === null) return at < 0 ? saved : saved.filter((_entry, index) => index !== at)
      if (at >= 0) return saved.map((entry, index) => (index === at ? { ...entry, arabic, from: BY_HAND } : entry))
      // Theirs goes first: a full book gives up the name that was found last, never one they wrote.
      return [{ name, arabic, from: BY_HAND }, ...saved].slice(0, NAMES_KEPT)
    })
  }

  /** Forget the names one chapter brought. */
  drop(work: string, from: string): Promise<void> {
    return this.rename(work, (saved) => (saved.some((entry) => entry.from === from) ? saved.filter((entry) => entry.from !== from) : saved))
  }

  /**
   * A work got another title: its names go along. They stay under the old title as well, which may be the title of
   * another work, such as the manga of a novel. Names the new title has already are not touched.
   */
  carry(from: string, to: string): Promise<void> {
    if (nameKey(from) === nameKey(to)) return Promise.resolve()
    return this.rename(to, async (saved) => {
      const known = new Set(saved.map((entry) => nameKey(entry.name)))
      const fresh = (await this.read(from)).names.filter((entry) => !known.has(nameKey(entry.name)))
      return fresh.length ? [...saved, ...fresh].slice(0, NAMES_KEPT) : saved
    })
  }

  /** A change to the names alone. */
  private rename(work: string, edit: (saved: SavedName[]) => SavedName[] | Promise<SavedName[]>): Promise<void> {
    return this.change(work, async (book) => {
      const names = await edit(book.names)
      return names === book.names ? book : { ...book, names }
    })
  }

  private change(work: string, edit: (book: Book) => Book | Promise<Book>): Promise<void> {
    if (!nameKey(work)) return Promise.resolve()
    const done = this.queue.then(async () => {
      const book = await this.read(work)
      const next = await edit(book)
      if (next === book) return
      const file = this.fileFor(work)
      const temporary = `${file}.${randomUUID()}.tmp`
      await fsp.mkdir(this.directory, { recursive: true })
      await fsp.writeFile(temporary, JSON.stringify({ version: 1, work, names: next.names, ...(next.teller ? { teller: next.teller } : {}) }), 'utf8')
      await fsp.rename(temporary, file)
    })
    this.queue = done.catch(() => {})
    return done
  }

  private async read(work: string): Promise<Book> {
    if (!nameKey(work)) return { names: [], teller: null }
    try {
      const saved = JSON.parse(await fsp.readFile(this.fileFor(work), 'utf8')) as { names?: unknown; teller?: unknown }
      const from = new Map((Array.isArray(saved.names) ? saved.names : []).map((entry: Partial<SavedName> | null) => [entry?.name, entry?.from]))
      return { names: readNames(saved.names, NAMES_KEPT).map((entry) => ({ ...entry, from: String(from.get(entry.name) ?? '') })), teller: readTeller(saved.teller) }
    } catch {
      return { names: [], teller: null }
    }
  }

  /** The same work read from another site shares its names. */
  private fileFor(work: string): string {
    return join(this.directory, `${createHash('sha256').update(nameKey(work)).digest('hex').slice(0, 40)}.json`)
  }
}

/** Shorter words ("the", "of", "Sir") do not say which name is meant. */
const TELLING = 4

/**
 * The names a text is about: a long novel has hundreds, and a request only needs those it meets. Names that stand in
 * the text come first, then those of which one word does ("Harun" of "Harun al-Rashid").
 */
export function namesIn(text: string, names: readonly KnownName[], most = NAMES_SENT): KnownName[] {
  const said = text.toLowerCase()
  const whole: KnownName[] = []
  const partly: KnownName[] = []
  for (const entry of names) {
    const name = entry.name.toLowerCase()
    if (said.includes(name)) whole.push(entry)
    else if (name.split(/[\s'’-]+/).some((word) => word.length >= TELLING && said.includes(word))) partly.push(entry)
  }
  return [...whole, ...partly].slice(0, most)
}

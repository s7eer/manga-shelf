import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { NAMES_KEPT, NAMES_SENT, cleanLine, isGender, readNames, type Gender, type KnownName } from '../shared/translate'
import type { Spelling } from '../shared/respell'
import { nameKey } from '../shared/title-key'
import { KeptFile } from './kept-file'

/** In place of the chapter: a name the person wrote or corrected. */
const BY_HAND = 'you'

/** So many ways of writing one name are remembered. */
const WAYS_KEPT = 8

interface SavedName extends KnownName {
  /** The chapter that brought it, so making that chapter again starts afresh. */
  from: string
  /** How it was written before it was corrected: that is how it stands in what was translated until then. */
  was?: string[]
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

/** The same name, written like this from now on. How it was written until then stays known. */
function written({ was = [], ...entry }: SavedName, to: string, more: readonly string[] = []): SavedName {
  const before = [...new Set([...was, ...more, entry.arabic])].filter((way) => way !== to).slice(-WAYS_KEPT)
  return { ...entry, arabic: to, ...(before.length ? { was: before } : {}) }
}

/** A book out of its file. */
function bookIn(raw: unknown): Book {
  const saved = (raw ?? {}) as { names?: unknown; teller?: unknown }
  const kept = new Map((Array.isArray(saved.names) ? saved.names : []).map((entry: Partial<SavedName> | null) => [entry?.name, entry]))
  const names = readNames(saved.names, NAMES_KEPT).map((entry): SavedName => {
    const { from, was } = kept.get(entry.name) ?? {}
    const ways = Array.isArray(was) ? was.filter((way) => cleanLine(way) === way && way.length <= 60).slice(-WAYS_KEPT) : []
    return { ...entry, from: String(from ?? ''), ...(ways.length ? { was: ways } : {}) }
  })
  return { names, teller: readTeller(saved.teller) }
}

/**
 * The names of each translated work and how they were written in Arabic, so a
 * character keeps one name from chapter to chapter, whichever AI translates.
 * A work has a book for each title it was translated under (its manga and its novel,
 * two sites). They are read as one, and a name is corrected in all of them.
 */
export class WorkNames {
  /** Changes one after another: a long chapter has several requests out at once. */
  private queue: Promise<unknown> = Promise.resolve()

  /** @param titlesOf every title of the story that this one belongs to, itself first (stories.ts) */
  constructor(private readonly directory: string, private readonly titlesOf: (work: string) => readonly string[] = (work) => [work]) {}

  /** The names of a work; with `most`, those that matter most: what the person wrote, then the first ones, which are its main characters. */
  async of(work: string, most = NAMES_KEPT): Promise<KnownName[]> {
    const names = together(await this.books(work))
    const ranked = names.length > most ? [...names.filter(({ from }) => from === BY_HAND), ...names.filter(({ from }) => from !== BY_HAND)] : names
    return ranked.slice(0, most).map(({ from: _from, was: _was, ...entry }) => entry)
  }

  /** How names of a work were written before, for what was translated then. One that another name was written like as well is left out: nobody can tell which is meant. */
  async spellings(work: string): Promise<Spelling[]> {
    const books = await this.books(work)
    const now = new Map(together(books).map((entry) => [nameKey(entry.name), entry]))
    const ways = new Map<string, Spelling[]>()
    for (const { name, arabic, was = [] } of books.flatMap((book) => book.names)) {
      const { arabic: to, gender } = now.get(nameKey(name))!
      for (const from of [arabic, ...was]) {
        const known = ways.get(from) ?? []
        if (!known.some((one) => one.to === to)) ways.set(from, [...known, { from, to, ...(gender ? { person: true } : {}) }])
      }
    }
    return [...ways.values()].flatMap((same) => (same.length === 1 && same[0].from !== same[0].to ? same : []))
  }

  /** Who told the part that was translated last, as far as it is known. */
  async teller(work: string): Promise<Teller | null> {
    return (await this.books(work)).find((book) => book.teller)?.teller ?? null
  }

  /**
   * Keep new names, and who tells the story when somebody does. A name already known stays as it was first
   * written; whether it is a man or a woman may show later, and then what the story said last counts.
   */
  add(work: string, from: string, names: KnownName[], teller: Teller | null = null): Promise<void> {
    return this.change(work, ([own, ...others]) => {
      const books = [own, ...others].map((book) => ({ ...book, names: [...book.names] }))
      const places = new Map<string, [book: Book, at: number]>()
      for (const book of books) book.names.forEach(({ name }, at) => { if (!places.has(nameKey(name))) places.set(nameKey(name), [book, at]) })
      for (const entry of names) {
        const key = nameKey(entry.name)
        const [book, at] = places.get(key) ?? []
        if (!key) continue
        if (book) { if (entry.gender) book.names[at!] = { ...book.names[at!], gender: entry.gender }; continue }
        places.set(key, [books[0], books[0].names.length])
        books[0].names.push({ ...entry, from })
      }
      return [{ names: books[0].names.slice(0, NAMES_KEPT), teller: teller ?? own.teller }, ...books.slice(1)]
    })
  }

  /**
   * The person corrects a name, adds one, or takes one out (null). What they wrote stays,
   * also when the chapter that brought the name is translated again.
   */
  set(work: string, name: string, arabic: string | null): Promise<void> {
    const key = nameKey(name)
    if (!key) return Promise.resolve()
    const isIt = (entry: SavedName): boolean => nameKey(entry.name) === key
    return this.change(work, (books) => {
      if (arabic === null) return books.map((book) => ({ ...book, names: book.names.filter((entry) => !isIt(entry)) }))
      if (books.some((book) => book.names.some(isIt))) return books.map((book) => ({ ...book, names: book.names.map((entry) => (isIt(entry) ? { ...written(entry, arabic), from: BY_HAND } : entry)) }))
      // Theirs goes first: a full book gives up the name that was found last, never one they wrote.
      return books.map((book, index) => (index ? book : { ...book, names: [{ name, arabic, from: BY_HAND }, ...book.names].slice(0, NAMES_KEPT) }))
    }, true)
  }

  /** Forget the names one chapter brought. */
  drop(work: string, from: string): Promise<void> {
    return this.change(work, (books) => books.map((book) => ({ ...book, names: book.names.filter((entry) => entry.from !== from) })))
  }

  /**
   * A work got another title: its names go along. They stay under the old title as well, which may be the title of
   * another work, such as the manga of a novel. Names the new title has already are not touched.
   */
  carry(from: string, to: string): Promise<void> {
    if (nameKey(from) === nameKey(to)) return Promise.resolve()
    return this.change(to, ([own, ...others]) => {
      const known = new Set(own.names.map((entry) => nameKey(entry.name)))
      const fresh = this.read(from).names.filter((entry) => !known.has(nameKey(entry.name)))
      return [{ ...own, names: [...own.names, ...fresh].slice(0, NAMES_KEPT) }, ...others]
    })
  }

  /**
   * The names book of a work out of a backup. What the person wrote comes before what a chapter brought, and what is
   * here before what is there; names that are not here are added. What was translated there comes along written as it was there.
   */
  bringIn(raw: unknown): Promise<void> {
    const work = cleanLine((raw as { work?: unknown } | null)?.work)
    const theirs = bookIn(raw)
    if (!work || !theirs.names.length) return Promise.resolve()
    return this.change(work, ([own, ...others]) => {
      const places = new Map(own.names.map((entry, index) => [nameKey(entry.name), index]))
      const names = [...own.names]
      for (const entry of theirs.names) {
        const at = places.get(nameKey(entry.name))
        if (at === undefined) { places.set(nameKey(entry.name), names.length); names.push(entry); continue }
        const { from, arabic } = entry.from === BY_HAND && names[at].from !== BY_HAND ? entry : names[at]
        names[at] = { ...written(names[at], arabic, [...(entry.was ?? []), entry.arabic]), from }
      }
      return [{ names: names.slice(0, NAMES_KEPT), teller: own.teller ?? theirs.teller }, ...others]
    })
  }

  /** The books of a work, the one of this very title first. */
  private async books(work: string): Promise<Book[]> {
    await this.queue
    return this.titlesOf(work).map((title) => this.read(title))
  }

  /** Every book that is another one afterwards is written. `byHand`: the person wrote it, so the copy of the book may not lack it either. */
  private change(work: string, edit: (books: Book[]) => Book[], byHand = false): Promise<void> {
    if (!nameKey(work)) return Promise.resolve()
    const done = this.queue.then(() => {
      const titles = this.titlesOf(work)
      const books = titles.map((title) => this.read(title))
      for (const [index, book] of edit(books).entries()) {
        if (JSON.stringify(book) === JSON.stringify(books[index])) continue
        this.fileFor(titles[index]).write({ version: 1, work: titles[index], names: book.names, ...(book.teller ? { teller: book.teller } : {}) }, byHand)
      }
    })
    this.queue = done.catch(() => {})
    return done
  }

  private read(work: string): Book {
    return bookIn(nameKey(work) ? this.fileFor(work).read().raw : null)
  }

  /** The same work read from another site shares its names. */
  private fileFor(work: string): KeptFile {
    const name = `${createHash('sha256').update(nameKey(work)).digest('hex').slice(0, 40)}.json`
    return new KeptFile(join(this.directory, name), (raw) => Array.isArray((raw as { names?: unknown } | null)?.names))
  }
}

/** The names of several books, each once. Where they differ, what a person wrote counts, and then the first book. */
function together(books: readonly Book[]): SavedName[] {
  const names: SavedName[] = []
  const places = new Map<string, number>()
  for (const entry of books.flatMap((book) => book.names)) {
    const at = places.get(nameKey(entry.name))
    if (at === undefined) { places.set(nameKey(entry.name), names.length); names.push(entry) }
    else if (entry.from === BY_HAND && names[at].from !== BY_HAND) names[at] = entry
  }
  return names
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

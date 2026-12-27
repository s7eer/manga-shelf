import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { inArabicLetters } from '../shared/arabic-letters'
import { LANGUAGE_IDS, languageOf, type LanguageId } from '../shared/languages/index'
import { difference, isSameWord, latinWords, soundsLike, withWords, wordByWord, type WordOfName } from '../shared/name-spelling'
import { says, speller, spellingsOf, type Named, type Spelling } from '../shared/respell'
import { NAMES_KEPT, cleanLine, isGender, readNames, type Gender, type KnownName } from '../shared/translate'
import { nameKey } from '../shared/title-key'
import { KeptFile } from './kept-file'
import { namesForPages } from './names-to-send'

/** In place of the chapter: a name the person wrote or corrected. */
const BY_HAND = 'you'

/** So many ways of writing one name are remembered. */
const WAYS_KEPT = 8
const OTHER_CHAPTERS = 3

interface SavedName extends KnownName {
  /** The chapter that brought it, so making that chapter again starts afresh. */
  from: string
  /** Other chapters that still have the name if the first one is made again. */
  more?: string[]
  /** How it was written before it was corrected: that is how it stands in what was translated until then. */
  was?: string[]
  /** Other spellings that came with an answer or a file. They count only where nothing in `was` says otherwise. */
  also?: string[]
  /** In how many answers it stood, and in which of them last, counted from the first one of the work. */
  times?: number
  last?: number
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

/** What a name may stand under: "The Ledger" and "Ledger" are one. */
function keysOf(name: string): string[] {
  const bare = name.replace(/^the\s+/i, '')
  return [name, bare, `the ${bare}`].map(nameKey)
}
const isOwn = ({ from }: SavedName): boolean => from === BY_HAND
/** The spelling is kept under the key of its language on the disk. */
const storedName = (entry: SavedName, language: LanguageId): Record<string, unknown> => {
  const key = languageOf(language).key
  return Object.fromEntries(Object.entries(entry).map(([name, value]) => [name === 'written' ? key : name, value]))
}
/** A name as everybody else gets it. */
const known = ({ name, written, gender }: KnownName): KnownName => ({ name, written, ...(gender ? { gender } : {}) })

const waysKept = (ways: readonly string[], written: string): string[] => [...new Set(ways)].filter((way) => way !== written).slice(-WAYS_KEPT)
/** The same name, written like this from now on. How it was written until then stays known. */
function rewrite({ was = [], ...entry }: SavedName, to: string, more: readonly string[] = []): SavedName {
  const before = waysKept([...was, ...more, entry.written], to)
  return { ...entry, written: to, ...(before.length ? { was: before } : {}) }
}
const heard = (entry: SavedName, ways: readonly string[]): SavedName => {
  const also = waysKept([...entry.also ?? [], ...ways], entry.written)
  return also.length ? { ...entry, also } : entry
}

/** Older books noted just one other chapter. */
function chapters(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value]
  return [...new Set(list.filter((id): id is string => typeof id === 'string' && !!id))].slice(-OTHER_CHAPTERS)
}

/** A book out of its file. */
function bookIn(raw: unknown, language: LanguageId): Book {
  const saved = (raw ?? {}) as { names?: unknown; teller?: unknown }
  const kept = new Map((Array.isArray(saved.names) ? saved.names : []).map((entry: Partial<SavedName> | null) => [entry?.name, entry]))
  const ways = (list: unknown): string[] => (Array.isArray(list) ? list.filter((way) => cleanLine(way) === way && way.length <= 60).map((way) => (language === 'ar' ? inArabicLetters(way) : way)).slice(-WAYS_KEPT) : [])
  const count = (value: unknown): number => (Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : 0)
  const names = readNames(saved.names, NAMES_KEPT, language).map((entry): SavedName => {
    const { from, more, was, also, times, last } = kept.get(entry.name) ?? {}
    const others = chapters(more)
    return {
      ...entry, from: String(from ?? ''), ...(others.length ? { more: others } : {}), ...(ways(was).length ? { was: ways(was) } : {}), ...(ways(also).length ? { also: ways(also) } : {}),
      ...(count(times) ? { times: count(times) } : {}), ...(count(last) ? { last: count(last) } : {})
    }
  })
  return { names, teller: readTeller(saved.teller) }
}

/** Where each name stands that counts: where several books have one, what a person wrote, and then the first book. */
function placesOf(books: readonly Book[]): Map<string, [book: Book, at: number]> {
  const places = new Map<string, [Book, number]>()
  for (const book of books) for (const [at, entry] of book.names.entries()) {
    const [other, there] = places.get(nameKey(entry.name)) ?? []
    if (!other || (isOwn(entry) && !isOwn(other.names[there!]))) places.set(nameKey(entry.name), [book, at])
  }
  return places
}
/** The names of several books, each once. */
function together(books: readonly Book[]): SavedName[] {
  const names = [...placesOf(books).values()].map(([book, at]) => book.names[at])
  if (names.length <= NAMES_KEPT) return names
  return names.sort((a, b) => Number(isOwn(b)) - Number(isOwn(a))).slice(0, NAMES_KEPT)
}

/** How the words of names are written, by what they are called: those the person wrote before any other. */
class Words {
  private readonly words = new Map<string, SavedName[]>()

  constructor(names: readonly SavedName[], private readonly language: LanguageId = 'ar') {
    for (const entry of [...names.filter(isOwn), ...names.filter((entry) => !isOwn(entry))]) this.add(entry)
  }

  add(entry: SavedName): void {
    for (const word of new Set(latinWords(entry.name).map(nameKey))) this.words.set(word, [...this.words.get(word) ?? [], entry])
  }

  /** A new name with every word of it written as in the names that are known: somebody's first name alone, as in the full one. */
  write({ name, written }: KnownName): string {
    return withWords(name, written, (word, itself) => {
      const isIt = ([other]: WordOfName): boolean => nameKey(other) === nameKey(word)
      const [its] = (this.words.get(nameKey(word)) ?? []).flatMap((entry) => wordByWord(entry.name, entry.written, entry.written, this.language).filter(isIt).map(([, now]) => now))
      return its && difference(word, itself, its, false, this.language) ? its : itself
    }, this.language)
  }
}

/** The answer that was counted last. */
const everyLast = (books: readonly Book[]): number => books.reduce((most, { names }) => names.reduce((latest, { last = 0 }) => Math.max(latest, last), most), 0)

/**
 * The names of each translated work and how a translation writes them, so a
 * character keeps one name from chapter to chapter, whichever AI translates.
 * A work has a book for each title it was translated under (its manga and its novel,
 * two sites). They are read as one, and a name is corrected in all of them.
 */
export class WorkNames {
  /** Changes one after another: a long chapter has several requests out at once. */
  private queue: Promise<unknown> = Promise.resolve()

  /** @param titlesOf every title of the story that this one belongs to, itself first (stories.ts) */
  constructor(private readonly directory: string, private readonly titlesOf: (work: string) => readonly string[] = (work) => [work]) {}

  async of(work: string, language: LanguageId = 'ar'): Promise<KnownName[]> {
    return together(await this.books(work, language)).map(known)
  }

  /** In a novel the original can tell a hand-corrected name from a word like it. */
  async withWays(work: string, language: LanguageId = 'ar'): Promise<Named[]> {
    const { isMeant } = languageOf(language).ordinary
    return together(await this.books(work, language)).map((entry) => {
      const { name, written, gender, was = [], also = [] } = entry
      const ways = [...was, ...also].filter((way) => (isOwn(entry) && was.includes(way) && isMeant(way)) || difference(name, way, written, !!gender)?.everywhere)
      return { ...known(entry), ways }
    })
  }

  /** Those that go along with pages; `before`: the lines just before them. */
  async forPages(work: string, before: readonly string[], most?: number, language: LanguageId = 'ar'): Promise<KnownName[]> {
    const names = together(await this.books(work, language)).map((entry) => ({ ...entry, isOwn: isOwn(entry) }))
    return namesForPages(names, before, most).map(known)
  }

  /**
   * What to correct in what was translated under other spellings. Where the person wrote a name, nothing that an answer wrote
   * later stands in the way of that. `answer`: what is wrong in an answer (see add), to be corrected in it as well.
   */
  async spellings(work: string, answer: readonly Named[] = [], language: LanguageId = 'ar'): Promise<Spelling[]> {
    const { isMeant } = languageOf(language).ordinary
    const books = await this.books(work, language)
    const now = new Map(together(books).map((entry) => [nameKey(entry.name), entry]))
    const everyone = books.flatMap((book) => book.names).filter((entry) => now.has(nameKey(entry.name)))
    const named = (waysOf: (entry: SavedName) => readonly string[]): Named[] => everyone.map((entry) => ({ ...known(now.get(nameKey(entry.name))!), name: entry.name, ways: waysOf(entry) }))
    const sure = spellingsOf(named(({ written, was = [] }) => [written, ...was]), language)
    const done = new Set(sure.map(({ from }) => from))
    const more = everyone.some(({ also }) => also) ? spellingsOf(named(({ written, was = [], also = [] }) => [written, ...was, ...also]), language) : []
    const otherPages = [...sure, ...more.filter(({ from }) => !done.has(from))].filter(({ from }) => !isMeant(from))
    if (!answer.length) return otherPages
    // Matching sounds alone cannot turn the sky into Sama. A hand correction counts in this answer.
    const here = answer.map(({ name, ways, ...entry }) => ({
      ...entry, name, ways: ways.filter((way) => !isMeant(way) || !soundsLike(name, way) || now.get(nameKey(name))?.from === BY_HAND)
    }))
    return [...otherPages, ...spellingsOf([...here, ...named(({ written }) => [written])], language)]
  }

  /**
   * Writes names the way the book has them now, in a text that nobody holds against the original. There nothing says whether
   * "هو" is Hu or "he": such a name is only right in what is translated from then on.
   */
  async speller(work: string, answer?: readonly Named[], language: LanguageId = 'ar'): Promise<(text: string) => string> {
    return speller((await this.spellings(work, answer, language)).filter(({ from }) => !languageOf(language).ordinary.isOrdinaryWord(from)), language)
  }

  /** Who told the part that was translated last, as far as it is known. */
  async teller(work: string, language: LanguageId = 'ar'): Promise<Teller | null> {
    return (await this.books(work, language)).find((book) => book.teller)?.teller ?? null
  }

  /**
   * What an answer or a file says about names, and who tells the story when somebody does. A new name is kept as it is written
   * there. One that is known stays as it is; whether it is a man or a woman may show later, and then what the story said last
   * counts. Answers with the names that are written otherwise there. `text`: what was translated, to know who is in it.
   */
  async add(work: string, chapter: string, names: readonly KnownName[], { teller = null, text, language = 'ar' }: { teller?: Teller | null; text?: string; language?: LanguageId } = {}): Promise<Named[]> {
    const wrong: Named[] = []
    await this.change(work, (before) => {
      const books = before.map((book) => ({ ...book, names: [...book.names] }))
      const [own] = books
      const places = placesOf(books)
      const here = new Set<string>()
      let words: Words | null = null
      for (const entry of names) {
        const keys = keysOf(entry.name)
        if (!keys[0]) continue
        const key = keys.find((one) => places.has(one)) ?? keys[0]
        here.add(key)
        const [book, at] = places.get(key) ?? []
        const old = book?.names[at!]
        const right: KnownName = { name: entry.name, written: old?.written ?? (words ??= new Words(together(books), language)).write(entry), gender: entry.gender ?? old?.gender }
        const found = difference(entry.name, entry.written, right.written, !!right.gender, language)
        if (found || (old && isOwn(old) && !isSameWord(entry.written, old.written))) wrong.push({ ...right, ways: [entry.written] })
        const kept = heard({ from: chapter, ...old, ...known({ ...right, name: old?.name ?? entry.name }) }, found?.everywhere ? [entry.written] : [])
        if (book) { book.names[at!] = kept; continue }
        places.set(key, [own, own.names.push(kept) - 1])
        words?.add(kept)
      }
      if (text !== undefined) {
        const last = 1 + everyLast(books)
        for (const [key, [book, at]] of places) {
          const entry = book.names[at]
          if (!here.has(key) && !says(text, entry.written)) continue
          const counted = { ...entry, times: (entry.times ?? 0) + 1, last }
          if (entry.from !== chapter && !isOwn(entry)) counted.more = [...(entry.more ?? []).filter((id) => id !== chapter), chapter].slice(-OTHER_CHAPTERS)
          book.names[at] = counted
        }
      }
      return [{ names: own.names.slice(0, NAMES_KEPT), teller: teller ?? own.teller }, ...books.slice(1)]
    }, false, language)
    return wrong
  }

  /**
   * The person corrects a name, adds one, or takes one out (null). What they wrote stays, also when the chapter that brought
   * the name is translated again. Longer and shorter names with the same words follow: one that they wrote themselves only
   * where it still had the old spelling.
   */
  set(work: string, name: string, written: string | null, language: LanguageId = 'ar'): Promise<void> {
    const key = nameKey(name)
    if (!key) return Promise.resolve()
    const isIt = (entry: SavedName): boolean => nameKey(entry.name) === key
    return this.change(work, (books) => {
      if (written === null) return books.map((book) => ({ ...book, names: book.names.filter((entry) => !isIt(entry)) }))
      const [book, at] = placesOf(books).get(key) ?? []
      const old = book?.names[at!]
      const wordsOf = (text: string): Map<string, string> => new Map(wordByWord(name, text, text, language).map(([word, its]) => [nameKey(word), its]))
      const [before, now] = [wordsOf(old?.written ?? ''), wordsOf(written)]
      const follow = (entry: SavedName): SavedName => {
        const next = withWords(entry.name, entry.written, (word, its) => (!isOwn(entry) || its === before.get(nameKey(word)) ? now.get(nameKey(word)) ?? its : its), language)
        return next === entry.written ? entry : rewrite(entry, next)
      }
      const corrected = books.map((book) => ({ ...book, names: book.names.map((entry) => (isIt(entry) ? { ...rewrite(entry, written), from: BY_HAND } : follow(entry))) }))
      if (old) return corrected
      // Theirs goes first: a full book gives up the name that was found last, never one they wrote.
      return corrected.map((book, index) => (index ? book : { ...book, names: [{ name, written, from: BY_HAND }, ...book.names].slice(0, NAMES_KEPT) }))
    }, true, language)
  }

  /** A chapter is made again, or taken out: the names that no other chapter has are forgotten. */
  drop(work: string, chapter: string, language: LanguageId = 'ar'): Promise<void> {
    return this.change(work, (books) => {
      const hasOthers = books.some(({ names }) => names.some((entry) => entry.from !== chapter && !isOwn(entry)))
      return books.map((book) => ({
        ...book,
        names: book.names.flatMap(({ more = [], ...entry }): SavedName[] => {
          const [from, ...others] = [entry.from, ...more].filter((id) => id !== chapter)
          if (from !== undefined) return [{ ...entry, from, ...(others.length ? { more: others } : {}) }]
          // One that was never counted may stand in the others: nobody knows.
          return hasOthers && !entry.times ? [entry] : []
        })
      }))
    }, false, language)
  }

  /**
   * A work got another title: its names go along. They stay under the old title as well, which may be the title of
   * another work, such as the manga of a novel. Names the new title has already are not touched.
   */
  async carry(from: string, to: string): Promise<void> {
    if (nameKey(from) === nameKey(to)) return
    for (const language of LANGUAGE_IDS) {
      await this.change(to, ([own, ...others]) => {
        const there = new Set(own.names.map((entry) => nameKey(entry.name)))
        const fresh = this.read(from, language).names.filter((entry) => !there.has(nameKey(entry.name)))
        return [{ ...own, names: [...own.names, ...fresh].slice(0, NAMES_KEPT) }, ...others]
      }, false, language)
    }
  }

  /**
   * The names book of a work out of a backup. What the person wrote comes before what a chapter brought, and what is
   * here before what is there; names that are not here are added. What was translated there comes along written as it was there.
   */
  bringIn(raw: unknown, language: LanguageId = 'ar'): Promise<void> {
    const work = cleanLine((raw as { work?: unknown } | null)?.work)
    const theirs = bookIn(raw, language)
    if (!work || !theirs.names.length) return Promise.resolve()
    return this.change(work, ([own, ...others]) => {
      const places = new Map(own.names.map((entry, index) => [nameKey(entry.name), index]))
      const names = [...own.names]
      for (const entry of theirs.names) {
        const at = places.get(nameKey(entry.name))
        if (at === undefined) { places.set(nameKey(entry.name), names.length); names.push(entry); continue }
        const { from, written } = isOwn(entry) && !isOwn(names[at]) ? entry : names[at]
        names[at] = { ...heard(rewrite(names[at], written, [...(entry.was ?? []), entry.written]), entry.also ?? []), from }
      }
      return [{ names: names.slice(0, NAMES_KEPT), teller: own.teller ?? theirs.teller }, ...others]
    }, false, language)
  }

  /** The books of a work, the one of this very title first. */
  private async books(work: string, language: LanguageId = 'ar'): Promise<Book[]> {
    await this.queue
    return this.titlesOf(work).map((title) => this.read(title, language))
  }

  /** Every book that is another one afterwards is written. `byHand`: the person wrote it, so the copy of the book may not lack it either. */
  private change(work: string, edit: (books: Book[]) => Book[], byHand = false, language: LanguageId = 'ar'): Promise<void> {
    if (!nameKey(work)) return Promise.resolve()
    const done = this.queue.then(() => {
      const titles = this.titlesOf(work)
      const books = titles.map((title) => this.read(title, language))
      for (const [index, book] of edit(books).entries()) {
        if (JSON.stringify(book) === JSON.stringify(books[index])) continue
        this.fileFor(titles[index], language).write({ version: 1, work: titles[index], names: book.names.map((entry) => storedName(entry, language)), ...(book.teller ? { teller: book.teller } : {}) }, byHand)
      }
    })
    this.queue = done.catch(() => {})
    return done
  }

  private read(work: string, language: LanguageId = 'ar'): Book {
    return bookIn(nameKey(work) ? this.fileFor(work, language).read().raw : null, language)
  }

  /** The same work read from another site shares its names. */
  private fileFor(work: string, language: LanguageId = 'ar'): KeptFile {
    const name = `${createHash('sha256').update(nameKey(work)).digest('hex').slice(0, 40)}.json`
    const folder = language === 'ar' ? this.directory : join(this.directory, language)
    return new KeptFile(join(folder, name), (raw) => Array.isArray((raw as { names?: unknown } | null)?.names))
  }
}

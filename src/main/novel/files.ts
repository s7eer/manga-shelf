import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { Readable } from 'node:stream'
import { plainName, PROLOGUE, readChapterName, saidNumber } from '../../shared/chapter-name'
import { NOVEL_LIMITS, splitNovelFile, type NovelText } from '../../shared/novel'
import { BOOK_FILE, isPageName, naturalCompare } from '../../shared/scan-rules'
import type { ScannedChapter, ScanResult } from '../../shared/types'
import { openEntryStream, readEntry, ZipError } from '../zip'
import { doublesAmong, type Volume } from './doubles'
import { openEpub, readEpubChapter, type EpubBook } from './epub'
import { openTxt, readTxtChapter, txtChapter, type TxtBook } from './txt'

/**
 * Books on the disk as a series of the library: every book is a volume, every
 * chapter in it a chapter, named "<file>#<id>" (see shared/novel.ts). Books are
 * only read.
 */
type Book = { kind: 'epub'; book: EpubBook } | { kind: 'txt'; book: TxtBook }

/** Books that were opened last; a chapter is asked for again and again while it is read. */
const KEPT = 4
const opened = new Map<string, { stamp: string; book: Promise<Book> }>()
/** Files that were left out because they hold a book once more, as they looked then. */
const leftOut = new Map<string, string>()
const stampOf = ({ size, mtimeMs }: { size: number; mtimeMs: number }): string => `${size}:${mtimeMs}`
/** Beside a novel a short text is a note: "read me", "credits". */
const SMALLEST_TXT = 2000
const NOTE = /^(?:read ?me|info|credits?|licen[sc]e|notes?|links?|change ?log|about|source|اقرأ(?:ني| أولا)?|تنويه|حقوق)\b/i

async function openBook(path: string): Promise<Book> {
  const stat = await fsp.stat(path)
  if (!stat.isFile()) throw new ZipError('This book can no longer be found. Was it moved or deleted?')
  if (stat.size > NOVEL_LIMITS.bookBytes) throw new ZipError('This book is too large to open (more than 200 MB).')
  const key = resolve(path).toLowerCase()
  const stamp = stampOf(stat)
  let entry = opened.get(key)
  if (entry?.stamp !== stamp) {
    entry = { stamp, book: read(path) }
    entry.book.catch(() => { if (opened.get(key)?.stamp === stamp) opened.delete(key) })
  }
  opened.delete(key)
  opened.set(key, entry!)
  for (const old of opened.keys()) {
    if (opened.size <= KEPT) break
    opened.delete(old)
  }
  return entry!.book
}

const read = async (path: string): Promise<Book> => (/\.epub$/i.test(path)
  ? { kind: 'epub', book: await openEpub(path) }
  : { kind: 'txt', book: openTxt(await fsp.readFile(path)) })

/**
 * Books, and the texts beside them that are none. What a person chose by hand
 * is always a book, and so is a short text that says which chapter it is, or
 * when there is nothing else.
 */
export async function booksAmong(root: string, names: string[], chosen: boolean): Promise<{ books: string[]; left: string[] }> {
  if (chosen) return { books: names, left: [] }
  const books: string[] = []
  const short: string[] = []
  for (const name of names) {
    if (!BOOK_FILE.test(name)) continue
    const text = /\.txt$/i.test(name)
    if (text && NOTE.test(basename(name))) continue
    const read = readChapterName(basename(name))
    const isShort = text && read.number === null && read.volume === null && !PROLOGUE.test(basename(name))
      && await fsp.stat(join(root, name)).then((stat) => stat.size, () => 0) < SMALLEST_TXT
    ;(isShort ? short : books).push(name)
  }
  return books.length ? { books, left: short } : { books: short, left: [] }
}

/** Beside comics a text is mostly a word from the people who made them. A novel is longer than any of those. */
const SHORTEST_NOVEL = 20_000
/** The files among `names` that are books for certain, although comics lie beside them. */
export async function booksBeside(root: string, names: string[]): Promise<string[]> {
  const sizes = await Promise.all(names.map((name) => fsp.stat(join(root, name)).then((stat) => stat.size, () => 0)))
  return names.filter((name, index) => /\.epub$/i.test(name) || (sizes[index] >= SHORTEST_NOVEL && !NOTE.test(basename(name))))
}

export interface BookScan extends ScanResult {
  /** The name the books give the work; null when they do not say. */
  title: string | null
  /** Books that are comics: every page is a picture. */
  comics: string[]
  /** Files with a book that another one of them holds as well. */
  doubles: string[]
  /** Why a book could not be opened, by its name. */
  problems: { file: string; message: string }[]
}

/**
 * The books `names` in the folder `root` as one series, volumes in order.
 * `series` is the name to take off the books' own names.
 */
export async function scanBooks(root: string, names: string[], series = basename(root), chosen = false): Promise<BookScan> {
  const comics: string[] = []
  const problems: BookScan['problems'] = []
  let books: { file: string; volume: number | null; book: Book }[] = []
  const among = await booksAmong(root, names, chosen)
  for (const file of among.books) {
    try {
      const book = await openBook(join(root, file))
      if (book.kind === 'epub' && book.book.comic) { comics.push(file); continue }
      books.push({ file, book, volume: volumeOf(file, book, series) })
    } catch (error) {
      problems.push({ file, message: error instanceof ZipError ? error.message : 'This book could not be read.' })
    }
  }
  const doubles = books.length > 1 ? await doublesAmong(books.map(({ file, book }) => volumeFor(join(root, file), file, book))) : new Map<string, string>()
  for (const file of doubles.keys()) await fsp.stat(join(root, file)).then((stat) => leftOut.set(resolve(root, file).toLowerCase(), stampOf(stat)), () => {})
  books = books.filter(({ file }) => !doubles.has(file)).sort((a, b) => (a.volume ?? Infinity) - (b.volume ?? Infinity) || naturalCompare(a.file, b.file))
  const { chapters, counts } = numbered(books, series)
  for (const [file, read] of doubles) {
    const first = chapters.find((chapter) => splitNovelFile(chapter.file)!.name === read)
    if (first) first.alsoIn = [...(first.alsoIn ?? []), file]
  }
  const skipped = [...problems.map((problem) => problem.file), ...[...doubles.keys()].sort(naturalCompare), ...among.left]
  return {
    rootPath: resolve(root), folderName: series, chapters, comics, problems, doubles: [...doubles.keys()], title: titleOf(books.map((entry) => entry.book)),
    // A file for each chapter is a novel without volumes.
    suggestedVolumeMap: chapters.length > books.length && books.length > 1 ? counts : null,
    suggestedKind: 'novel',
    ...(skipped.length ? { skipped } : {})
  }
}

/** Was this file left out when its folder was read last, because another one holds the same book? */
export const isLeftOut = (path: string): Promise<boolean> =>
  fsp.stat(path).then((stat) => leftOut.get(resolve(path).toLowerCase()) === stampOf(stat), () => false)

/** A book as it is held against the others in its folder. */
function volumeFor(path: string, file: string, { kind, book }: Book): Volume {
  return {
    file, epub: kind === 'epub', size: kind === 'epub' ? book.spine.reduce((sum, page) => sum + page.size, 0) : book.text.length,
    chapters: book.chapters.map(({ id, title }, index) => ({ file: `${file}#${id}`, label: labelOf(title, index, book.chapters.length) })),
    words: async (chapter) => (await readBookChapter(path, splitNovelFile(chapter.file)!.id))?.blocks.flatMap((block) => ('t' in block && block.k !== 'h' ? [block.t] : [])).join(' ') ?? ''
  }
}

/** The series a book names, or the title of a single book without its volume ("Overlord, Vol. 1"). */
function titleOf(books: Book[]): string | null {
  const [first] = books
  if (first?.kind !== 'epub') return null
  if (first.book.series) return first.book.series.name
  const { title } = first.book
  if (books.length > 1 || !title || /^(?:unknown|untitled|document\d*|microsoft word.*|calibre.*)$/i.test(title)) return null
  return readChapterName(title).title || title
}

/** "Overlord v03.epub", "الجزء الثاني.txt", or what the book says of itself. */
function volumeOf(file: string, book: Book, series: string): number | null {
  const read = readChapterName(basename(file), series)
  return read.volume ?? read.number ?? (book.kind === 'epub' ? book.book.series?.part : null) ?? (PROLOGUE.test(basename(file)) ? 0 : null)
}

/** What a file is called that holds one chapter without a heading: "My Novel - Chapter 12 - Storm.txt" is "Chapter 12 - Storm". */
function titleOfFile(file: string, series: string): string {
  const name = plainName(basename(file))
  const read = readChapterName(name, series)
  if (read.volume !== null && read.number === null) return `Volume ${read.volume}`
  return [plainName(series), read.title].reduce((rest, title) => {
    const without = title && rest.toLowerCase().startsWith(title.toLowerCase()) ? rest.slice(title.length).replace(/^[\s\-–—:.,]+/, '') : rest
    return without || rest
  }, name)
}

/**
 * Chapters of all books in a row. A novel that counts its chapters itself, from
 * the first book to the last, keeps its numbers; others are counted here.
 */
function numbered(books: { file: string; volume: number | null; book: Book }[], series: string): { chapters: ScannedChapter[]; counts: number[] } {
  const all = books.flatMap(({ file, book: { book } }, index) => {
    const alone = book.chapters.length === 1 && (books.length > 1 || readChapterName(basename(file), series).said)
    return book.chapters.map((chapter) => {
      const title = chapter.title || (alone ? titleOfFile(file, series) : '')
      return { file, index, id: chapter.id, title, own: saidNumber(title), ...('was' in chapter ? { was: chapter.was } : {}) }
    })
  })
  const own = all.filter((chapter) => chapter.own !== null)
  // A prologue has no number and says nothing about that.
  const counted = all.filter((chapter) => chapter.own !== null || !PROLOGUE.test(chapter.title))
  const counting = own.length > 0 && own.length >= counted.length * 0.8 && own.every((chapter, index) => index === 0 || chapter.own! > own[index - 1].own!)
  const volumes = books.map((entry) => entry.volume)
  const keys = new Set<string>()
  const counts = books.map(() => 0)
  let last = 0
  let extra = 0
  const chapters = all.map((chapter, position): ScannedChapter => {
    let number = position + 1
    if (counting) {
      extra = chapter.own === null ? extra + 1 : 0
      number = chapter.own ?? Number((last + extra / 100).toFixed(2))
      if (chapter.own !== null) last = chapter.own
    }
    // A prologue without a number still has to count when it is all its book has.
    if (Number.isInteger(number)) counts[chapter.index]++
    const volume = volumes[chapter.index]
    const book = volume !== null && volumes.indexOf(volume) === volumes.lastIndexOf(volume) ? `v${volume}` : createHash('sha1').update(chapter.file.toLowerCase()).digest('hex').slice(0, 8)
    let key = `${book}-${chapter.id}`
    for (let i = 2; keys.has(key); i++) key = `${book}-${chapter.id}~${i}`
    keys.add(key)
    return { key, number, label: labelOf(chapter.title, position, all.length), file: `${chapter.file}#${chapter.id}`, kind: 'text', variants: [], ...(chapter.was ? { was: chapter.was } : {}) }
  })
  return { chapters, counts: counts.map((count) => Math.max(1, count)) }
}

function labelOf(title: string, position: number, count: number): string {
  if (/^\d{1,4}\.?$/.test(title)) return `Chapter ${parseInt(title, 10)}`
  return title || (count === 1 ? 'The whole book' : position === 0 ? 'Beginning' : `Part ${position + 1}`)
}

/* ---------- reading ---------- */

/** The address a picture of a book is shown from; protocol.ts answers it with `bookPicture`. */
export const bookPictureUrl = (path: string, name: string): string => `manga://novel/${encodeURIComponent(path)}/${encodeURIComponent(name)}`

/** A page with nothing on it that can be read or shown, as the first one of a part often is, still has its name. */
const withItsName = (text: NovelText): NovelText => (text.blocks.length ? text : { ...text, blocks: [{ k: 'h', t: text.title || 'There is nothing to read on this page.' }] })

/** One chapter. Null when the book has no chapter of this id any more. */
export async function readBookChapter(path: string, id: string): Promise<NovelText | null> {
  if (!BOOK_FILE.test(path)) return null
  const { kind, book } = await openBook(path)
  if (kind === 'txt') {
    const chapter = txtChapter(book, id)
    return chapter ? withItsName(readTxtChapter(book, chapter)) : null
  }
  const chapter = book.chapters.find((entry) => entry.id === id)
  return chapter ? withItsName(await readEpubChapter(path, book, chapter, (name) => bookPictureUrl(path, name))) : null
}

/** A picture inside a book: only entries of the archive that are pictures by name; the bytes are checked by the caller. */
export async function bookPicture(path: string, name: string): Promise<{ size: number; stream: Readable } | null> {
  if (!/\.epub$/i.test(path) || !isPageName(name)) return null
  const { kind, book } = await openBook(path)
  const entry = kind === 'epub' ? book.files.get(name) : undefined
  return entry && entry.name === name ? { size: entry.size, stream: await openEntryStream(path, entry) } : null
}

/** The cover of a book, or null when it has none. */
export async function bookCover(path: string): Promise<Buffer | null> {
  if (!/\.epub$/i.test(path)) return null
  const { kind, book } = await openBook(path)
  return kind === 'epub' && book.cover ? readEntry(path, book.cover) : null
}

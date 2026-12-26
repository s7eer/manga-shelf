import { chapterPairs, isSameAs, knowBook, type BookChapter, type KnownBook } from '../../shared/same-book'
import { naturalCompare } from '../../shared/scan-rules'

/**
 * One book that lies in a folder twice: "Name (1).txt", as a browser saves a second download, the edition of last month
 * beside the one of today, or the EPUB and the TXT that a library gives together. Read one after the other the novel
 * would begin a second time after its end. Only one of them is read, and the others are named as left out.
 *
 * Names and headings only make a file suspicious: two translators call their chapters alike. So the texts are compared.
 */
export interface Volume {
  /** Its name in the folder. */
  file: string
  chapters: BookChapter[]
  epub: boolean
  /** About how much there is to read in it. */
  size: number
  /** The words of one of its chapters. */
  words(chapter: BookChapter): Promise<string>
}

const withoutEnding = (file: string): string => file.replace(/\.[a-z]+$/i, '').toLowerCase()
/** A text of the same name that is so much longer is the book, and the EPUB only a sample of it. */
const SAMPLE = 1.5
/** The contents of an EPUB name fewer things than the headings of a text do. */
const IN_EPUB = 1.25

/** Of the same book in two files: how much is in each. An EPUB has the pictures and the italics, so it only gives way to a longer one. */
const worth = ({ chapters, epub }: Volume): number => chapters.length * (epub ? IN_EPUB : 1)
const byWorth = (a: Volume, b: Volume): number => worth(b) - worth(a) || a.file.length - b.file.length || naturalCompare(a.file, b.file)

/** Does the first of two go on where the other one ends? By the numbers its chapters say. */
function goesFurther(one: KnownBook, other: KnownBook): boolean {
  const last = (book: KnownBook): number => [...book.numbers()].reduce((most, number) => Math.max(most, number), 0)
  return last(other) > 0 && last(one) > last(other)
}

/** So many chapters are compared, and so many letters of each. */
const CHAPTERS = 3
const LETTERS = 4000
const PIECE = 12
const ALIKE = 0.8

/** The pieces a text is made of, whatever its lines and signs are. */
function piecesOf(text: string): Set<string> {
  const letters = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, LETTERS)
  const pieces = new Set<string>()
  for (let at = 0; at + PIECE <= letters.length; at++) pieces.add(letters.slice(at, at + PIECE))
  return pieces
}
function readsAlike(one: string, other: string): boolean {
  const [short, long] = [piecesOf(one), piecesOf(other)].sort((a, b) => a.size - b.size)
  let shared = 0
  for (const piece of short) if (long.has(piece)) shared++
  return short.size > 0 && shared >= short.size * ALIKE
}

async function isSameText(one: Volume, other: Volume): Promise<boolean> {
  const pairs = [...chapterPairs(one.chapters, other.chapters)].map(([chapter, was]) => [was, chapter] as const)
  if (!pairs.length) return false
  const some = [...new Set(Array.from({ length: CHAPTERS }, (_, index) => pairs[Math.floor((index * (pairs.length - 1)) / (CHAPTERS - 1))]))]
  const same = await Promise.all(some.map(async ([a, b]) => readsAlike(await one.words(a), await other.words(b))))
  // One chapter can have been written anew.
  return same.filter(Boolean).length * 2 > same.length
}

/** The files that hold a book which another one of them holds too, at least as far as they go. Each with the file that is read instead. */
export async function doublesAmong(volumes: readonly Volume[]): Promise<Map<string, string>> {
  const doubles = new Map<string, string>()
  const leaveOut = (file: string, read: string): void => {
    for (const [other, instead] of doubles) if (instead === file) doubles.set(other, read)
    doubles.set(file, read)
  }
  const books = new Map(volumes.map((volume) => [volume, knowBook(volume.chapters)]))
  const formats = new Map<string, Volume[]>()
  for (const volume of volumes) formats.set(withoutEnding(volume.file), [...(formats.get(withoutEnding(volume.file)) ?? []), volume])
  for (const [epub, text] of [...formats.values()].map((list) => [list.find((volume) => volume.epub), list.find((volume) => !volume.epub)])) {
    if (!epub || !text) continue
    const isText = text.size > epub.size * SAMPLE || goesFurther(books.get(text)!, books.get(epub)!)
    leaveOut((isText ? epub : text).file, (isText ? text : epub).file)
  }
  const kept: Volume[] = []
  for (const volume of volumes.filter(({ file }) => !doubles.has(file)).sort(byWorth)) {
    let same = -1
    for (const [at, other] of kept.entries()) if (same < 0 && isSameAs(books.get(other)!, books.get(volume)!, true) && await isSameText(other, volume).catch(() => false)) same = at
    if (same < 0) { kept.push(volume); continue }
    const [less, more] = goesFurther(books.get(volume)!, books.get(kept[same])!) ? [kept[same], volume] : [volume, kept[same]]
    leaveOut(less.file, more.file)
    kept[same] = more
  }
  return doubles
}

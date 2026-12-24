import { FILE_ENDING } from './chapter-name'
import { splitNovelFile } from './novel'
import { inReadingOrder } from './scan-rules'
import type { Chapter, ScannedChapter, ScanResult, Series } from './types'
import { variantSourcePath } from './variants'

/** One spelling for a place on disk. The chapters of a book lie in one file, and `file` tells them apart. */
const fileOf = (chapter: { file: string; absolutePath?: string }): string => `${chapter.absolutePath ?? ''}|${chapter.file}`.replace(/\//g, '\\').toLowerCase()

/**
 * A fresh scan of a folder, under the keys the library already uses. Reading
 * places, read marks and bookmarks hang on a chapter's key, so a file keeps the
 * key it has, also when its name is understood better than before. A new file
 * whose key is taken goes by its own name, so it is never dropped.
 */
export function keepChapterKeys(old: readonly Pick<Chapter, 'key' | 'file' | 'absolutePath'>[], fresh: ScannedChapter[]): ScannedChapter[] {
  const before = new Map(old.map((chapter) => [fileOf(chapter), chapter.key]))
  const taken = new Set(fresh.flatMap((chapter) => before.get(fileOf(chapter)) ?? []))
  return fresh.map((chapter) => {
    let key = before.get(fileOf(chapter))
    if (key === undefined) {
      const name = chapter.file.replace(FILE_ENDING, '').replace(/\\/g, '/')
      key = taken.has(chapter.key) ? name : chapter.key
      for (let i = 2; taken.has(key); i++) key = `${name}~${i}`
      taken.add(key)
    }
    return key === chapter.key ? chapter : { ...chapter, key }
  })
}

/* ---------- novels: every book is a volume ---------- */

interface Placed {
  key: string
  number: number
  file: string
  absolutePath?: string
}

/** The chapters of each book by where the book lies, in the order of the list. */
function byBook<T extends Placed>(root: string, chapters: readonly T[]): Map<string, T[]> {
  const books = new Map<string, T[]>()
  for (const chapter of chapters) {
    const book = variantSourcePath(root, splitNovelFile(chapter.file)?.name ?? chapter.file, chapter.absolutePath).replace(/\//g, '\\').toLowerCase()
    const known = books.get(book)
    if (known) known.push(chapter)
    else books.set(book, [chapter])
  }
  return books
}

/** The volume a book was recognised as: its keys begin with it (main/novel/files.ts). */
const volumeOf = (book: Placed[]): number => Number(/^v(\d+(?:\.\d+)?)-/.exec(book[0].key)?.[1] ?? NaN)

/** Books in a row, with their chapters counted. One that is there already gets its new chapters where it stands. */
function joined<T extends Placed>(old: Map<string, T[]>, fresh: Map<string, T[]>): T[] {
  const list = [...new Map([...old, ...fresh]).values()]
  if (list.every((book) => Number.isFinite(volumeOf(book)))) list.sort((a, b) => volumeOf(a) - volumeOf(b))
  // Books that count through (the second begins at chapter 13) keep their numbers. Others are counted here.
  const goesOn = list.every((book, index) => index === 0 || book[0].number > list[index - 1][list[index - 1].length - 1].number)
  return goesOn ? list.flat() : list.flat().map((chapter, index) => ({ ...chapter, number: index + 1 }))
}

/**
 * A fresh look at a novel's folder, together with its books that lie elsewhere:
 * that look does not see them, so they stay. Books gone from the folder go.
 */
export function joinBooks<T extends Placed>(root: string, old: readonly T[], found: T[]): T[] {
  const fresh = byBook(root, found)
  const before = [...byBook(root, old)].filter(([book, chapters]) => fresh.has(book) || chapters[0].absolutePath)
  return before.every(([book]) => fresh.has(book)) ? found : joined(new Map(before), fresh)
}

/**
 * The volumes of a novel after its books changed, and their covers: a cover stays
 * with its book, whichever volume that is now. A split the reader typed is left alone.
 */
export function volumesOfBooks(
  before: Pick<Series, 'rootPath' | 'chapters' | 'customCovers' | 'volumeMap' | 'volumeMapSource'>, chapters: readonly Chapter[], scan: ScanResult
): Pick<Series, 'volumeMap' | 'customCovers'> {
  if (before.volumeMapSource === 'manual') return { volumeMap: before.volumeMap, customCovers: before.customCovers }
  const books = [...byBook(before.rootPath, chapters)]
  const old = [...byBook(before.rootPath, before.chapters).keys()]
  const found = [...byBook(scan.rootPath, scan.chapters).keys()]
  const customCovers: Record<string, string> = {}
  for (const [index, [book]] of books.entries()) {
    const cover = before.customCovers?.[String(old.indexOf(book) + 1)] ?? scan.covers?.[String(found.indexOf(book) + 1)]
    if (cover) customCovers[String(index + 1)] = cover
  }
  const sizes = books.map(([, list]) => Math.max(1, list.filter((chapter) => Number.isInteger(chapter.number)).length))
  return { volumeMap: sizes.length > 1 ? sizes : null, customCovers }
}

/**
 * More files for a series that is there: its own chapters together with the new
 * ones, as a scan the series can be brought up to date with.
 */
export function withMoreChapters(series: Pick<Series, 'title' | 'rootPath' | 'chapters'>, more: ScanResult): { scan: ScanResult; added: number } {
  const place = (root: string, chapter: Placed): string => `${variantSourcePath(root, chapter.file, chapter.absolutePath)}|${chapter.file}`.toLowerCase()
  const there = new Set(series.chapters.map((chapter) => place(series.rootPath, chapter)))
  // Files that lie outside the series' own folder say where they are.
  const outside = (chapter: ScannedChapter): ScannedChapter => ({
    ...chapter,
    absolutePath: chapter.absolutePath ?? variantSourcePath(more.rootPath, chapter.file),
    variants: chapter.variants.map((variant) => ({ ...variant, absolutePath: variant.absolutePath ?? variantSourcePath(more.rootPath, variant.file) }))
  })
  const fresh = more.chapters.filter((chapter) => !there.has(place(more.rootPath, chapter)))
  const scan: ScanResult = { rootPath: series.rootPath, folderName: series.title, chapters: [], suggestedVolumeMap: null }
  if (more.suggestedKind !== 'novel') {
    return { scan: { ...scan, chapters: inReadingOrder([...series.chapters, ...fresh.map(outside)], series.title) }, added: fresh.length }
  }
  const own = byBook<ScannedChapter>(series.rootPath, series.chapters)
  const chosen = byBook(more.rootPath, more.chapters)
  for (const [book, chapters] of chosen) {
    // A book the series has is named as it was: its chapters are known by that.
    const path = own.has(book) ? own.get(book)![0].absolutePath : chapters[0].absolutePath ?? variantSourcePath(more.rootPath, splitNovelFile(chapters[0].file)?.name ?? chapters[0].file)
    chosen.set(book, chapters.map((chapter) => ({ ...chapter, absolutePath: path })))
  }
  const chapters = joined(own, chosen)
  const books = [...byBook(series.rootPath, chapters).keys()]
  const covers = [...chosen.keys()].flatMap((book, index) => {
    const cover = more.covers?.[String(index + 1)]
    return cover ? [[String(books.indexOf(book) + 1), cover]] : []
  })
  return { scan: { ...scan, chapters, suggestedKind: 'novel', covers: Object.fromEntries(covers) }, added: fresh.length }
}

/** Two names of one work: only letters and digits count, of any alphabet. */
export function sameTitle(a: string, b: string): boolean {
  const plain = (title: string): string => title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  return plain(a) !== '' && plain(a) === plain(b)
}

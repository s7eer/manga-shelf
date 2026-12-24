import { FILE_ENDING } from './chapter-name'
import { workKey } from './download-folders'
import { splitNovelFile } from './novel'
import { chapterOfName, inReadingOrder } from './scan-rules'
import type { Chapter, ScannedChapter, ScanResult, Series, Variant } from './types'
import { folderNameOf, variantSourcePath } from './variants'

interface Placed {
  key: string
  number: number
  file: string
  absolutePath?: string
  kind?: Chapter['kind']
}

/** The file a chapter lies in, and which chapter of it: only a book holds several ("#" can stand in any other name). */
const partsOf = ({ file, kind }: Pick<Placed, 'file' | 'kind'>): { name: string; id: string } => (kind === 'text' ? splitNovelFile(file) : null) ?? { name: file, id: '' }

const clean = (path: string): string => path.replace(/\//g, '\\').toLowerCase()

/** Where a chapter lies: in full, or as seen from `root` when it lies in there. */
function placeOf(root: string, chapter: Pick<Placed, 'file' | 'absolutePath' | 'kind'>): string {
  if (!chapter.absolutePath) return clean(chapter.file)
  const folder = `${clean(root).replace(/\\+$/, '')}\\`
  const path = clean(chapter.absolutePath)
  const { id } = partsOf(chapter)
  return `${folder.length > 1 && path.startsWith(folder) ? path.slice(folder.length) : path}${id && `#${id.toLowerCase()}`}`
}

/**
 * A fresh scan of the folder `root`, under the keys the library already uses.
 * Reading places, read marks and bookmarks hang on a chapter's key, so a file
 * keeps the key it has, also when its name is understood better than before, and
 * however the library came to know it (downloaded chapters carry their whole
 * path). A new file whose key is taken goes by its own name, so it is never
 * dropped. A chapter that lies elsewhere, and whose number this folder has now,
 * goes on as another edition of it.
 */
export function keepChapterKeys(old: readonly Pick<Chapter, 'key' | 'file' | 'absolutePath' | 'kind'>[], fresh: ScannedChapter[], root = ''): ScannedChapter[] {
  const byPlace = new Map(old.map((chapter) => [placeOf(root, chapter), chapter.key]))
  const keys = fresh.map((chapter) => byPlace.get(placeOf(root, chapter)))
  const taken = new Set(keys)
  // The work was moved, or a file from elsewhere was laid into its folder: then the name of the file has to do.
  const byName = new Map(old.map((chapter) => [clean(chapter.file), chapter.key]))
  fresh.forEach((chapter, index) => {
    const known = byName.get(clean(chapter.file))
    if (keys[index] !== undefined || known === undefined || taken.has(known)) return
    keys[index] = known
    taken.add(known)
  })
  const elsewhere = new Map(old.filter((chapter) => chapter.absolutePath && chapter.kind !== 'text' && !taken.has(chapter.key)).map((chapter) => [chapter.key, chapter]))
  return fresh.map((chapter, index) => {
    let key = keys[index]
    if (key === undefined) {
      const name = chapter.file.replace(FILE_ENDING, '').replace(/\\/g, '/')
      key = taken.has(chapter.key) ? name : chapter.key
      for (let i = 2; taken.has(key); i++) key = `${name}~${i}`
      taken.add(key)
    }
    const other = elsewhere.get(key)
    return { ...chapter, key, ...(other ? { variants: [...chapter.variants, editionOf(other, root)] } : {}) }
  })
}

/**
 * A second copy of a chapter ("[Group B] Chapter 1.cbz") came in as an edition of it (download-import.ts). When the
 * folder is read again it stays one, as long as the chapter itself is still there.
 */
export function withoutEditions(old: readonly Pick<Chapter, 'file' | 'absolutePath' | 'kind' | 'variants'>[], fresh: ScannedChapter[], root: string): ScannedChapter[] {
  const there = new Set(fresh.map((chapter) => placeOf(root, chapter)))
  const copies = new Set(old.flatMap((chapter) => (there.has(placeOf(root, chapter)) ? chapter.variants.map((variant) => placeOf(root, variant)) : [])))
  return copies.size ? fresh.filter((chapter) => !copies.has(placeOf(root, chapter))) : fresh
}

/** A chapter's file as an edition of another. The folder it lies in tells it from the rest: "D:\\Colour\\ch5.cbz" is "Colour". */
function editionOf({ absolutePath, kind }: Pick<Placed, 'absolutePath' | 'kind'>, root: string): Variant {
  const folder = folderNameOf(absolutePath!.replace(/[\\/][^\\/]*$/, ''))
  return { name: folder.toLowerCase() === folderNameOf(root).toLowerCase() ? 'copy' : folder, file: folderNameOf(absolutePath!), kind, absolutePath }
}

/* ---------- novels: every book is a volume ---------- */

/** The chapters of each book by where the book lies, in the order of the list. */
function byBook<T extends Placed>(root: string, chapters: readonly T[]): Map<string, T[]> {
  const books = new Map<string, T[]>()
  for (const chapter of chapters) {
    const book = clean(variantSourcePath(root, partsOf(chapter).name, chapter.absolutePath))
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
  // A file for each chapter is a novel without volumes.
  if (books.length === chapters.length) return { volumeMap: null, customCovers: before.customCovers ?? scan.covers }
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

/** The place of a chapter's file on the disk, and for a book which chapter of it. */
const wholePlace = (root: string, chapter: Pick<Placed, 'file' | 'absolutePath' | 'kind'>): string =>
  placeOf('', { ...chapter, absolutePath: variantSourcePath(root, partsOf(chapter).name, chapter.absolutePath) })

/** Where all chapters of these works lie, with their other editions. Made once, any number of scans can be compared with it. */
export function placesOf(works: readonly Pick<Series, 'rootPath' | 'chapters'>[]): Set<string> {
  return new Set(works.flatMap(({ rootPath, chapters }) => chapters.flatMap((chapter) => [chapter, ...chapter.variants].map((file) => wholePlace(rootPath, file)))))
}
/** Is there nothing in this scan that is not at one of these places? */
export const isAllThere = (scan: ScanResult, places: ReadonlySet<string>): boolean => scan.chapters.every((chapter) => places.has(wholePlace(scan.rootPath, chapter)))

/** Do two files hold the same chapter, by their number and by what their names say of season, part and volume? */
function isSameChapter(a: ScannedChapter, b: ScannedChapter, series: string): boolean {
  if (a.number !== b.number) return false
  const one = chapterOfName(a, series)
  const two = chapterOfName(b, series)
  return !!one && !!two && one.chapter === two.chapter && (one.volume === null || two.volume === null || one.volume === two.volume)
}

/** A second file of a chapter that is there, as one more edition of it. */
function withEdition(chapter: ScannedChapter, other: ScannedChapter, root: string): ScannedChapter {
  const edition = editionOf(other, root)
  const taken = new Set(chapter.variants.map((variant) => variant.name.toLowerCase()))
  let name = edition.name
  for (let count = 2; taken.has(name.toLowerCase()); count++) name = `${edition.name} ${count}`
  return { ...chapter, variants: [...chapter.variants, { ...edition, name }, ...other.variants] }
}

export interface JoinedChapters {
  scan: ScanResult
  /** Chapters that are new in the series. */
  added: number
  /** Files of chapters it had already, kept as other editions of them. */
  editions: number
}

/**
 * More files for a series that is there: its own chapters together with the new
 * ones, as a scan the series can be brought up to date with. A chapter that is
 * there already gets the new file as another edition, as a scan of a folder does.
 */
export function withMoreChapters(series: Pick<Series, 'title' | 'rootPath' | 'chapters'>, more: ScanResult): JoinedChapters {
  const there = placesOf([series])
  const names = new Set(series.chapters.map((chapter) => clean(chapter.file)))
  const whole = (chapter: ScannedChapter): ScannedChapter => ({
    ...chapter, absolutePath: chapter.absolutePath ?? variantSourcePath(more.rootPath, chapter.file),
    variants: chapter.variants.map((variant) => ({ ...variant, absolutePath: variant.absolutePath ?? variantSourcePath(more.rootPath, variant.file) }))
  })
  // Files that lie outside the series' own folder say where they are. A name that is there already gets that of its folder in front ("Colour\\ch1.cbz").
  const named = (chapter: ScannedChapter): ScannedChapter => {
    const folder = chapter.absolutePath!.split(/[\\/]/).at(-2) ?? ''
    let file = chapter.file
    for (let i = 1; names.has(clean(file)); i++) file = `${folder}${i > 1 ? ` ${i}` : ''}\\${chapter.file}`
    names.add(clean(file))
    return { ...chapter, file }
  }
  const fresh = more.chapters.filter((chapter) => !there.has(wholePlace(more.rootPath, chapter)))
  const scan: ScanResult = { rootPath: series.rootPath, folderName: series.title, chapters: [], suggestedVolumeMap: null }
  if (more.suggestedKind !== 'novel') {
    const chapters: ScannedChapter[] = [...series.chapters]
    const byNumber = new Map<number, number[]>()
    chapters.forEach(({ number }, index) => byNumber.set(number, [...(byNumber.get(number) ?? []), index]))
    const added: ScannedChapter[] = []
    for (const chapter of fresh.map(whole)) {
      const twin = byNumber.get(chapter.number)?.find((index) => isSameChapter(chapters[index], chapter, series.title))
      if (twin === undefined) added.push(named(chapter))
      else chapters[twin] = withEdition(chapters[twin], chapter, series.rootPath)
    }
    return { scan: { ...scan, chapters: inReadingOrder([...chapters, ...added], series.title) }, added: added.length, editions: fresh.length - added.length }
  }
  const own = byBook<ScannedChapter>(series.rootPath, series.chapters)
  const chosen = byBook(more.rootPath, more.chapters)
  for (const [book, chapters] of chosen) {
    // A book the series has is named as it was: its chapters are known by that.
    const path = own.has(book) ? own.get(book)![0].absolutePath : chapters[0].absolutePath ?? variantSourcePath(more.rootPath, partsOf(chapters[0]).name)
    chosen.set(book, chapters.map((chapter) => ({ ...chapter, absolutePath: path })))
  }
  const chapters = joined(own, chosen)
  const books = [...byBook(series.rootPath, chapters).keys()]
  const covers = [...chosen.keys()].flatMap((book, index) => {
    const cover = more.covers?.[String(index + 1)]
    return cover ? [[String(books.indexOf(book) + 1), cover]] : []
  })
  return { scan: { ...scan, chapters, suggestedKind: 'novel', covers: Object.fromEntries(covers) }, added: fresh.length, editions: 0 }
}

/** Two names of one work (see workKey). A name of nothing but signs is like no other. */
export const sameTitle = (a: string, b: string): boolean => workKey(a) !== '' && workKey(a) === workKey(b)

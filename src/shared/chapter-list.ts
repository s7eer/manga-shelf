import { FILE_ENDING } from './chapter-name'
import { workKey } from './download-folders'
import { splitNovelFile } from './novel'
import { chapterPairs, foundAgain, isSameBook } from './same-book'
import { chapterOfName, inReadingOrder } from './scan-rules'
import type { Chapter, ScannedChapter, ScanResult, Series, Variant } from './types'
import { folderNameOf, variantSourcePath } from './variants'

type Kept = Pick<Chapter, 'key' | 'label' | 'file' | 'absolutePath' | 'kind'>

interface Placed {
  key: string
  number: number
  label: string
  file: string
  absolutePath?: string
  kind?: Chapter['kind']
}

/** The file a chapter lies in, and which chapter of it: only a book holds several ("#" can stand in any other name). */
const partsOf = ({ file, kind }: Pick<Placed, 'file' | 'kind'>): { name: string; id: string } => (kind === 'text' ? splitNovelFile(file) : null) ?? { name: file, id: '' }

const clean = (path: string): string => path.replace(/\//g, '\\').toLowerCase()

/** A path as it is compared: one file is one, however it is written. */
export const pathKey = (path: string): string => path.replace(/[\\/]+/g, '\\').replace(/(?<=.)\\$/, '').toLowerCase()
/** The file of a chapter, or of another version of it, on the disk. */
export const pathOfChapter = (root: string, chapter: Pick<Placed, 'file' | 'absolutePath' | 'kind'>): string => variantSourcePath(root, partsOf(chapter).name, chapter.absolutePath)

/** Where a chapter lies: in full, or as seen from `root` when it lies in there. */
export function placeOf(root: string, chapter: Pick<Placed, 'file' | 'absolutePath' | 'kind'>): string {
  if (!chapter.absolutePath) return clean(chapter.file)
  const { id } = partsOf(chapter)
  return `${insideOf(root, chapter.absolutePath) ?? clean(chapter.absolutePath)}${id && `#${id.toLowerCase()}`}`
}
/** A path as seen from the folder it lies in; null when it lies elsewhere. */
function insideOf(root: string, path: string): string | null {
  const folder = `${clean(root).replace(/\\+$/, '')}\\`
  return folder.length > 1 && clean(path).startsWith(folder) ? clean(path).slice(folder.length) : null
}

/**
 * A fresh scan of the folder `root`, under the keys the library already uses.
 * Reading places, read marks and bookmarks hang on a chapter's key, so a file
 * keeps the key it has, also when its name is understood better than before, and
 * however the library came to know it (downloaded chapters carry their whole
 * path). A book that was renamed is known by its chapters (same-book.ts). A new
 * file whose key is taken goes by its own name, so it is never dropped. A chapter
 * that lies elsewhere, and whose number this folder has now, goes on as another
 * edition of it.
 */
export function keepChapterKeys(old: readonly Kept[], fresh: ScannedChapter[], root = ''): ScannedChapter[] {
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
  if (fresh.some(({ kind }, index) => kind === 'text' && keys[index] === undefined)) {
    const found = ofKnownBooks(root, old, fresh, new Set(fresh.filter((_, index) => keys[index] !== undefined)), taken)
    fresh.forEach((chapter, index) => { const known = found.get(chapter)?.key; if (known !== undefined) { keys[index] = known; taken.add(known) } })
  }
  // A number may start again in every season or volume. Only a unique match on both sides tells which file was renamed.
  const isUnseen = unseenBy(root, fresh)
  if (keys.includes(undefined) && old.length) {
    const series = folderNameOf(root)
    const after = byNumber(fresh, series)
    for (const [number, was] of byNumber(old, series)) {
      const found = after.get(number)
      if (!found || found.length > 1 || was.length > 1) {
        // The scanner may have given one of the strangers the plain number as its key.
        for (const index of was) if (!isUnseen(old[index])) taken.add(old[index].key)
        continue
      }
      const chapter = old[was[0]]
      if (keys[found[0]] !== undefined || isUnseen(chapter) || taken.has(chapter.key)) continue
      keys[found[0]] = chapter.key
      taken.add(chapter.key)
    }
  }
  const elsewhere = new Map(old.filter((chapter) => chapter.absolutePath && chapter.kind !== 'text' && !taken.has(chapter.key)).map((chapter) => [chapter.key, chapter]))
  // The books that lie elsewhere stay beside these (joinBooks), so what they are known by is not free.
  const held = new Set(old.flatMap((chapter) => (chapter.kind === 'text' && isUnseen(chapter) ? [chapter.key] : [])))
  const isFree = (key: string, { kind }: ScannedChapter): boolean => !taken.has(key) && !(kind === 'text' && held.has(key))
  return fresh.map(({ was: _was, alsoIn: _alsoIn, ...chapter }, index) => {
    let key = keys[index]
    if (key === undefined) {
      const name = chapter.file.replace(FILE_ENDING, '').replace(/\\/g, '/')
      key = isFree(chapter.key, chapter) ? chapter.key : name
      for (let i = 2; !isFree(key, chapter); i++) key = `${name}~${i}`
      taken.add(key)
    }
    const other = elsewhere.get(key)
    return { ...chapter, key, ...(other ? { variants: [...chapter.variants, editionOf(other, root)] } : {}) }
  })
}

function byNumber(chapters: readonly Kept[], series: string): Map<string, number[]> {
  const numbers = new Map<string, number[]>()
  chapters.forEach((chapter, index) => {
    if (chapter.kind === 'text') return
    const read = chapterOfName(chapter, series)
    if (!read) return
    const number = `${read.volume}|${read.chapter}`
    const group = numbers.get(number)
    if (group) group.push(index)
    else numbers.set(number, [index])
  })
  return numbers
}

/**
 * Chapters of books that neither their place nor the name of their file tells: the book was renamed, or its headings
 * are other ones now. Each with the chapter it was. `known` are those that were told already, and `taken` their keys.
 */
function ofKnownBooks(root: string, old: readonly Kept[], fresh: readonly ScannedChapter[], known: ReadonlySet<ScannedChapter>, taken: ReadonlySet<string | undefined>): Map<ScannedChapter, Kept> {
  const before = byBook(root, old.filter(({ kind }) => kind === 'text'))
  const now = byBook(root, fresh.filter(({ kind }) => kind === 'text'))
  const found = new Map<ScannedChapter, Kept>()
  const gone = new Map([...before].filter(([book, chapters]) => !now.has(book) && !chapters.some(({ key }) => taken.has(key))))
  const strange: ScannedChapter[][] = []
  for (const [book, chapters] of now) {
    const untold = chapters.filter((chapter) => !known.has(chapter))
    const isLeft = (chapter: ScannedChapter): boolean => !found.has(chapter)
    const was = before.get(book) ?? []
    const cut = new Set(was.map((chapter) => partsOf(chapter).id))
    const pieces = new Map(was.flatMap((chapter) => (taken.has(chapter.key) ? [] : [[partsOf(chapter).id, chapter] as const])))
    // Cut in other places now: the place goes to the first chapter that begins in the piece where it was, and to no other.
    for (const chapter of untold) {
      const one = chapter.was && pieces.get(chapter.was)
      if (one) { found.set(chapter, one); pieces.delete(chapter.was!) }
    }
    for (const [chapter, one] of chapterPairs([...pieces.values()], untold.filter((chapter) => isLeft(chapter) && !(chapter.was && cut.has(chapter.was))))) found.set(chapter, one)
    // The same book in a file beside it, which was read until now.
    for (const other of (chapters[0].alsoIn ?? []).map((name) => clean(variantSourcePath(root, name)))) {
      for (const [chapter, one] of chapterPairs(gone.get(other) ?? [], untold.filter(isLeft))) found.set(chapter, one)
      gone.delete(other)
    }
    // The rest may be known from another file, which was read while this one was away.
    const strangers = untold.filter(isLeft)
    if (strangers.length) strange.push(strangers)
  }
  // A book that may still lie elsewhere only gives way to a file that has as much.
  const isUnseen = unseenBy(root, fresh)
  for (const [chapter, one] of foundAgain(gone.values(), strange, (was, is) => !isUnseen(was[0]) || is.length >= was.length)) found.set(chapter, one)
  return found
}

/** Tells of a chapter whether it lies where the look that found `fresh` does not see it. Files that were chosen say where they are; a look at a folder sees that folder only. */
function unseenBy(root: string, fresh: readonly ScannedChapter[]): (chapter: Pick<Placed, 'absolutePath'>) => boolean {
  const chosen = fresh.some(({ absolutePath }) => absolutePath)
  return ({ absolutePath }) => !chosen && !!absolutePath && insideOf(root, absolutePath) === null
}

/**
 * A second copy of a chapter ("[Group B] Chapter 1.cbz") came in as an edition of it (download-import.ts). When the
 * folder is read again it stays one, as long as the chapter itself is still there.
 */
export function withoutEditions(old: readonly Pick<Chapter, 'file' | 'absolutePath' | 'kind' | 'variants'>[], fresh: ScannedChapter[], root: string): ScannedChapter[] {
  const there = new Set(fresh.map((chapter) => placeOf(root, chapter)))
  // One that lies where the chapter itself would is no copy: the work is read from that folder now.
  const copies = new Set(old.flatMap((chapter) => (there.has(placeOf(root, chapter)) ? chapter.variants.map((variant) => placeOf(root, variant)).filter((place) => place !== placeOf(root, chapter)) : [])))
  return copies.size ? fresh.filter((chapter) => !copies.has(placeOf(root, chapter))) : fresh
}

/** A chapter's file as an edition of another. The folder it lies in tells it from the rest: "D:\\Colour\\ch5.cbz" is "Colour". */
function editionOf({ absolutePath, kind }: Pick<Placed, 'absolutePath' | 'kind'>, root: string): Variant {
  const folder = folderNameOf(absolutePath!.replace(/[\\/][^\\/]*$/, ''))
  return { name: folder.toLowerCase() === folderNameOf(root).toLowerCase() ? 'copy' : folder, file: folderNameOf(absolutePath!), kind, absolutePath }
}

/* ---------- novels: every book is a volume ---------- */

/** The chapters of each book by where the book lies, in the order of the list. */
function byBook<T extends Pick<Placed, 'file' | 'absolutePath' | 'kind'>>(root: string, chapters: readonly T[]): Map<string, T[]> {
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
  const all = byBook(root, old)
  // A file nobody knew has the keys of a book that lay elsewhere: it is that book, which was moved here or chosen anew.
  const again = new Set([...fresh].flatMap(([book, chapters]) => (all.has(book) ? [] : chapters.map(({ key }) => key))))
  const before = [...all].filter(([book, chapters]) => fresh.has(book) || (chapters[0].absolutePath && !chapters.some(({ key }) => again.has(key))))
  // The shorter edition may still lie in the folder when a longer one from elsewhere has taken its place.
  const elsewhere = before.filter(([book]) => !fresh.has(book))
  for (const [book, chapters] of elsewhere.length ? fresh : []) if (!all.has(book) && elsewhere.some(([, other]) => other.length > chapters.length && isSameBook(other, chapters))) fresh.delete(book)
  return elsewhere.length ? joined(new Map(before), fresh) : found
}

/**
 * Books that are added to a novel which has them already in other files, with their chapters under the keys they have: a
 * longer edition stands in the place of the one before it, and a shorter one is left out, unless the file before it is
 * `gone`. Null when there are none.
 */
function newEditions<T extends Pick<Series, 'title' | 'rootPath' | 'chapters'>>(series: T, more: ScanResult, gone: ReadonlySet<string>): { series: T; more: ScanResult; added: number; replaced: number } | null {
  const own = byBook<ScannedChapter>(series.rootPath, series.chapters)
  const chosen = byBook(more.rootPath, more.chapters)
  const known = foundAgain([...own].flatMap(([book, chapters]) => (chosen.has(book) ? [] : [chapters])), [...chosen].flatMap(([book, chapters]) => (own.has(book) ? [] : [chapters])))
  if (!known.size) return null
  let added = 0
  let replaced = 0
  const others: ScannedChapter[] = []
  for (const chapters of chosen.values()) {
    const keys = new Set(chapters.flatMap((chapter) => known.get(chapter)?.key ?? []))
    const same = [...own].find(([, before]) => before.some(({ key }) => keys.has(key)))
    if (!same) { others.push(...chapters); continue }
    const isGone = gone.has(pathKey(same[0]))
    if (chapters.length < same[1].length && !isGone) continue
    const absolutePath = chapters[0].absolutePath ?? variantSourcePath(more.rootPath, partsOf(chapters[0]).name)
    own.set(same[0], chapters.map((chapter) => ({ ...chapter, key: known.get(chapter)?.key ?? chapter.key, absolutePath })))
    const unknown = chapters.filter((chapter) => !known.has(chapter)).length
    added += unknown
    if (isGone) replaced += chapters.length - unknown
  }
  return { series: { ...series, chapters: [...own.values()].flat() }, more: { ...more, chapters: others }, added, replaced }
}

/**
 * The volumes of a novel after its books changed, and their covers: a cover stays
 * with its book, whichever volume that is now. A split the reader typed is left alone.
 */
export function volumesOfBooks(
  before: Pick<Series, 'rootPath' | 'chapters' | 'away' | 'awayCovers' | 'customCovers' | 'volumeMap' | 'volumeMapSource'>, chapters: readonly Chapter[], scan?: ScanResult
): Pick<Series, 'volumeMap' | 'customCovers' | 'awayCovers'> {
  if (before.volumeMapSource === 'manual') return { volumeMap: before.volumeMap, customCovers: before.customCovers }
  const books = [...byBook(before.rootPath, chapters)]
  const old = [...byBook(before.rootPath, before.chapters)]
  // A file for each chapter is a novel without volumes.
  if (books.length === chapters.length && old.length === before.chapters.length && !before.awayCovers && !before.volumeMap) {
    return { volumeMap: null, customCovers: before.customCovers ?? scan?.covers }
  }
  const found = scan?.covers ? [...byBook(scan.rootPath, scan.chapters).keys()] : []
  const still = new Set(books.map(([book]) => book))
  const waiting = new Map(Object.entries(before.awayCovers ?? {}))
  const byPath = new Map<string, string>()
  const byKey = new Map<string, string>()
  for (const [index, [, list]] of old.entries()) {
    const cover = before.customCovers?.[String(index + 1)]
    if (cover) waiting.set(list[0].key, cover)
  }
  // A book under a different name can be recognised by any chapter it kept.
  for (const [book, list] of [...old, ...byBook(before.rootPath, before.away ?? [])]) {
    const first = list.find(({ key }) => waiting.has(key))?.key
    if (!first) continue
    if (still.has(book)) byPath.set(book, first)
    else for (const chapter of list) byKey.set(chapter.key, first)
  }
  const customCovers: Record<string, string> = {}
  for (const [index, [book, list]] of books.entries()) {
    const first = byPath.get(book) ?? list.map(({ key }) => byKey.get(key) ?? key).find((key) => waiting.has(key))
    const cover = (first && waiting.get(first)) ?? scan?.covers?.[String(found.indexOf(book) + 1)]
    if (first) waiting.delete(first)
    if (cover) customCovers[String(index + 1)] = cover
  }
  const sizes = books.map(([, list]) => Math.max(1, list.filter((chapter) => Number.isInteger(chapter.number)).length))
  const known = new Set([...before.chapters, ...(before.away ?? []), ...chapters].map(({ key }) => key))
  for (const key of [...waiting.keys()]) if (!known.has(key)) waiting.delete(key)
  const awayCovers = waiting.size ? Object.fromEntries(waiting) : undefined
  return { volumeMap: sizes.length > 1 ? sizes : null, customCovers, awayCovers }
}

/** The place of a chapter's file on the disk, and for a book which chapter of it. */
const wholePlace = (root: string, chapter: Pick<Placed, 'file' | 'absolutePath' | 'kind'>): string =>
  placeOf('', { ...chapter, absolutePath: pathOfChapter(root, chapter) })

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
  /** Files that took the place of one that is gone. */
  replaced: number
}

/**
 * More files for a series that is there: its own chapters together with the new
 * ones, as a scan the series can be brought up to date with. A chapter that is
 * there already gets the new file as another edition, as a scan of a folder does.
 * When its own file is among those that are `gone` (as `pathKey` writes them), the
 * new one is its file from now on: an extra version of nothing cannot be read.
 */
export function withMoreChapters(series: Pick<Series, 'title' | 'rootPath' | 'chapters'>, more: ScanResult, gone: ReadonlySet<string> = new Set()): JoinedChapters {
  const there = placesOf([series])
  const names = new Set(series.chapters.map((chapter) => clean(chapter.file)))
  const editions = more.suggestedKind === 'novel' ? newEditions(series, more, gone) : null
  if (editions) {
    const rest = withMoreChapters(editions.series, editions.more, gone)
    return { ...rest, added: rest.added + editions.added, replaced: rest.replaced + editions.replaced }
  }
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
    let replaced = 0
    const isGone = (file: Pick<Placed, 'file' | 'absolutePath' | 'kind'>): boolean => gone.size > 0 && gone.has(pathKey(pathOfChapter(series.rootPath, file)))
    // "Extra" has no number to know it by, but a file of that name that is gone has come back somewhere else.
    const lost = new Map(gone.size ? chapters.flatMap((chapter, index) => (isGone(chapter) ? [[clean(chapter.file), index] as const] : [])) : [])
    for (const chapter of fresh.map(whole)) {
      const twin = byNumber.get(chapter.number)?.find((index) => isSameChapter(chapters[index], chapter, series.title)) ?? lost.get(clean(chapter.file))
      if (twin === undefined) added.push(named(chapter))
      else if (isGone(chapters[twin])) {
        const { key, label, variants } = chapters[twin]
        names.delete(clean(chapters[twin].file))
        chapters[twin] = { ...named(chapter), key, label, variants: [...variants, ...chapter.variants] }
        replaced++
      } else chapters[twin] = withEdition({ ...chapters[twin], variants: chapters[twin].variants.filter((known) => clean(known.file) !== clean(chapter.file) || !isGone(known)) }, chapter, series.rootPath)
    }
    return { scan: { ...scan, chapters: inReadingOrder([...chapters, ...added], series.title) }, added: added.length, editions: fresh.length - added.length - replaced, replaced }
  }
  const before = byBook<ScannedChapter>(series.rootPath, series.chapters)
  const chosen = byBook(more.rootPath, more.chapters)
  for (const [book, chapters] of chosen) {
    // A book the series has is named as it was: its chapters are known by that.
    const path = before.has(book) ? before.get(book)![0].absolutePath : chapters[0].absolutePath ?? variantSourcePath(more.rootPath, partsOf(chapters[0]).name)
    chosen.set(book, chapters.map((chapter) => ({ ...chapter, absolutePath: path })))
  }
  let replaced = 0
  // A book that is gone and lies somewhere else now stays where it stood in the row.
  const own = new Map([...before].map(([book, chapters]): [string, ScannedChapter[]] => {
    const again = gone.has(pathKey(book)) ? [...chosen].find(([, others]) => others[0].key === chapters[0].key || clean(partsOf(others[0]).name) === clean(partsOf(chapters[0]).name)) : undefined
    if (again) replaced += again[1].length
    return again ?? [book, chapters]
  }))
  const chapters = joined(own, chosen)
  const books = [...byBook(series.rootPath, chapters).keys()]
  const covers = [...chosen.keys()].flatMap((book, index) => {
    const cover = more.covers?.[String(index + 1)]
    return cover ? [[String(books.indexOf(book) + 1), cover]] : []
  })
  return { scan: { ...scan, chapters, suggestedKind: 'novel', covers: Object.fromEntries(covers) }, added: fresh.length - replaced, editions: 0, replaced }
}

/** Two names of one work (see workKey). A name of nothing but signs is like no other. */
export const sameTitle = (a: string, b: string): boolean => workKey(a) !== '' && workKey(a) === workKey(b)

import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { isBareNumber, isBox, isPlaceName, readNamesIn } from '../shared/chapter-groups'
import { sameTitle } from '../shared/chapter-list'
import { isWholeVolume, namesItsWork, type ChapterName } from '../shared/chapter-name'
import { isEditionName, isFormName } from '../shared/editions'
import { knownVolumeMap } from '../shared/known-series'
import { splitNovelFile } from '../shared/novel'
import { BOOK_FILE, chapterKindOfFile, isPageName, naturalCompare, parseChapterEntries, readNames, type ChapterEntry } from '../shared/scan-rules'
import type { EditionFolder, ScanResult } from '../shared/types'
import type { CoverStore } from './covers'
import { readChapterFolder } from './chapter-folder'
import { nameOfFolder } from './drives'
import { bookCover, booksBeside, scanBooks } from './novel/files'
import { scanFolder, withEditions } from './scanner'

/**
 * What a person chose or dropped on the window, as works to add: a folder of
 * chapters, a folder with many series in it, single files of comics, or books.
 * Files are only read.
 */

/** A folder that holds more works than this is a drive, not a shelf. The rest is counted, so that it can be said. */
const MOST_WORKS = 1000
/** Works that are looked at together. */
const AT_ONCE = 4

export async function scanChosen(paths: readonly string[], covers: Pick<CoverStore, 'importBytes'>, editions: EditionFolder[] = []): Promise<ScanResult[]> {
  const files: string[] = []
  const folders: string[] = []
  const scans: ScanResult[] = []
  const pictures = new Set<string>()
  for (const path of new Set(paths.map((entry) => resolve(entry)))) {
    const stat = await fsp.stat(path).catch(() => null)
    if (!stat) continue
    if (stat.isDirectory()) folders.push(path)
    // A few pages of a chapter mean the chapter: its folder.
    else if (isPageName(basename(path))) pictures.add(dirname(path))
    else files.push(path)
  }
  // Several chapters go together like files. One alone is looked at as the folder it is.
  const chapters = folders.length > 1 ? await chaptersAmong(folders) : []
  for (const path of folders) if (!chapters.includes(path)) scans.push(...await scanWorks(path))
  for (const folder of pictures) scans.push(await scanFolder(folder))
  scans.push(...await scanFiles(files, chapters))
  return Promise.all(scans.map(async (scan) => withCovers(editions.length ? { ...scan, chapters: await withEditions(scan.chapters, editions) } : scan, covers)))
}

/** Those of these folders that hold the pictures of a chapter that says of what it is one. */
async function chaptersAmong(folders: string[]): Promise<string[]> {
  const names = readNames(folders.map((path) => ({ name: basename(path), kind: 'images' })))
  const pictures = await Promise.all(folders.map((path, index) => namesItsWork(names[index]) && readChapterFolder(path).then((found) => found.pictures, () => false)))
  return folders.filter((_, index) => pictures[index])
}

/** The works in a folder: the folder itself, the folders inside that are works of their own, and what lies loose beside those. */
async function scanWorks(folder: string): Promise<ScanResult[]> {
  const own = await scanFolder(folder)
  const loosePictures = own.picturesLeft ?? 0
  if (loosePictures) delete own.picturesLeft
  const { works, books } = await readChapterFolder(folder)
  const names = works.sort(naturalCompare).slice(0, MOST_WORKS)
  if (works.length > names.length) own.beyond = works.length - names.length
  const inside: ScanResult[] = []
  for (let at = 0; at < names.length; at += AT_ONCE) {
    const found = await Promise.all(names.slice(at, at + AT_ONCE).map((name) => worksIn(join(folder, name)).catch(() => [])))
    inside.push(...found.flat())
  }
  const others = [...await novelsBeside(own, books), ...inside]
  const mine = await asWorks(own, others.length > 0)
  // Nothing at all: the empty answer stands for the folder.
  if (!mine.length && !others.length) return [own]
  // The folder itself comes first, when it is a work or has something to say.
  const result = mine[0]?.rootPath === own.rootPath && !mine[0].loose ? [...mine, ...inOrder(others)] : inOrder([...mine, ...others])
  if (loosePictures && result.length) result[0] = { ...result[0], picturesLeft: (result[0].picturesLeft ?? 0) + loosePictures }
  return result
}

/** The works of one folder further in, and the novels beside them. */
async function worksIn(folder: string): Promise<ScanResult[]> {
  const scan = await scanFolder(folder)
  const novels = await novelsBeside(scan, (scan.skipped ?? []).filter((name) => BOOK_FILE.test(name)))
  return [...await asWorks(scan, false), ...novels]
}

/** By the names they are offered under. */
const inOrder = (works: ScanResult[]): ScanResult[] => works.sort((a, b) => naturalCompare(a.folderName, b.folderName))

/** The novels that lie beside the comics of `own`: they can be read too, only not as one work with them. They are no longer among the files it leaves out. */
async function novelsBeside(own: ScanResult, books: string[]): Promise<ScanResult[]> {
  if (!own.chapters.length || own.suggestedKind === 'novel') return []
  // An EPUB of pictures is a chapter of the comics already.
  const taken = new Set(filesIn(own))
  const names = (await booksBeside(own.rootPath, books)).filter((name) => !taken.has(name))
  if (!names.length) return []
  const novels = (await scanFiles(names.map((name) => join(own.rootPath, name)))).filter((scan) => scan.chapters.length)
  const read = new Set(novels.flatMap(filesIn))
  own.skipped = own.skipped?.filter((name) => !read.has(name))
  return novels.map(({ skipped: _named, ...novel }) => novel)
}

/** One folder as what a person sees in it: a work under a name that says something, or several that lie side by side. */
async function asWorks(scan: ScanResult, besideWorks: boolean): Promise<ScanResult[]> {
  // Without chapters it still says which files cannot be opened, and how many folders it did not look at.
  if (!scan.chapters.length) return scan.skipped?.length || scan.beyond ? [scan] : []
  return isOneWork(scan, besideWorks) ? [{ ...scan, folderName: titleOfFolder(scan) }] : scanSideBySide(scan)
}

/** The work a folder is only a place in: One Punch Man for "One Punch Man\\Volume 3\\Chapter 5". Null when what lies around it can hold anything. */
function workAround(path: string): string | null {
  const above = dirname(path), name = basename(above)
  if (!name || isBox(name) || resolve(above).toLowerCase() === homedir().toLowerCase()) return null
  return isPlaceName(name) || isEditionName(name) ? workAround(above) : name
}

/**
 * "Berserk\\Arabic" is no work called "Arabic", but Berserk in Arabic; "Novels\\Overlord v01.epub" is Overlord. Whoever chose
 * the folder of one chapter, "One Punch Man\\Chapter 5", has a chapter of One Punch Man, and so has "One Punch Man Chapter 5". Of
 * "Downloads" the chapters say what it is.
 */
function titleOfFolder(scan: ScanResult): string {
  const own = scan.folderName
  const isChapter = scan.chapters.length === 1 && scan.chapters[0].absolutePath === scan.rootPath
  if (isPlaceName(own) || (isChapter && isBareNumber(own))) return workAround(scan.rootPath) ?? own
  // "Downloads", "مانهوا مترجمة"
  const saysNothing = !isEditionName(own) && (isBox(own) || own.split(/\s+/).every(isEditionName))
  const said = isChapter || saysNothing ? titleIn(scan, isChapter ? namesItsWork : ({ title }) => !!title) : ''
  if (said) return said
  if (!isEditionName(own)) {
    // Calibre calls the folder of a book "The Quiet Sea (12)", with the book's number in its own list, and the file "The Quiet Sea - Some Writer.epub".
    const title = scan.suggestedKind === 'novel' ? /^(.*\S) \(\d+\)$/.exec(own)?.[1] : undefined
    return title && filesIn(scan).every((name) => name.toLowerCase().startsWith(`${title.toLowerCase()} - `)) ? title : own
  }
  const titles = readNames(filesIn(scan).map((name) => ({ name, kind: 'text' }))).map((read) => read.title)
  const inFiles = titles.every((title) => sameTitle(title, titles[0])) ? titles[0] : ''
  if (inFiles && (isFormName(own) || sameTitle(inFiles, own))) return inFiles
  const work = inFiles || basename(dirname(scan.rootPath))
  return work ? `${work} (${own})` : own
}

/** The one title in the names of its files, when each of them `says` it. '' when there is none, or several. */
function titleIn(scan: ScanResult, says: (name: ChapterName) => boolean): string {
  const names = readNames(filesIn(scan).map((name) => ({ name, kind: 'text' })))
  return names.every((name) => says(name) && sameTitle(name.title, names[0].title)) ? names[0].title : ''
}

/** The files and picture folders a scan is made of, by their names in its folder. */
const filesIn = (scan: ScanResult): string[] => [...new Set(scan.chapters.flatMap((chapter) =>
  (chapter.kind === 'text' ? [splitNovelFile(chapter.file)!.name] : [chapter.file, ...chapter.variants.flatMap((variant) => (variant.absolutePath ? [] : [variant.file]))])))]

/**
 * Are the files of a folder one work, or several that lie side by side? A work
 * is called like its folder, or its files only say the chapter. With series in
 * folders beside them everything else is a work under its own name. Without any,
 * other titles tell it, unless the chapters go right on from one to the next.
 */
function isOneWork(scan: ScanResult, besideWorks: boolean): boolean {
  const files = filesIn(scan)
  if (scan.chapters[0].absolutePath === scan.rootPath || files.some((file) => /[\\/]/.test(file))) return true
  const read = readNamesIn(scan.folderName, files.map((name) => ({ name, kind: 'text' })))
  const untitled = read.filter(({ title }) => !title).length
  if (untitled >= files.length / 2 || read.some(({ title }) => sameTitle(title, scan.folderName))) return true
  if (besideWorks) return false
  // "Look Back.cbz" is a chapter with a name; a book with a name is a book.
  const named = scan.suggestedKind === 'novel' ? read : read.filter((name) => name.title && (name.said || isWholeVolume(name)))
  if (named.every(({ title }) => sameTitle(title, named[0].title))) return true
  const numbers = named.map((name) => name.number ?? name.volume ?? Number.NaN).sort((a, b) => a - b)
  return numbers.every((number, index) => Number.isFinite(number) && (index === 0 || (number > numbers[index - 1] && number - numbers[index - 1] <= 1)))
}

/** What lies loose in a folder, as works by their own names. Files and chapter folders go by their titles; any other folder of pictures is a work. */
async function scanSideBySide(scan: ScanResult): Promise<ScanResult[]> {
  const paths = filesIn(scan).map((file) => join(scan.rootPath, file))
  const pictures = new Set(scan.chapters.flatMap((chapter) => [chapter, ...chapter.variants]).filter((entry) => entry.kind === 'images').map((entry) => join(scan.rootPath, entry.file)))
  const folders = [...pictures], chapters = await chaptersAmong(folders)
  const works = [...await Promise.all(folders.filter((path) => !chapters.includes(path)).map((path) => scanFolder(path))), ...await scanFiles(paths.filter((path) => !pictures.has(path)), chapters)]
  if (works.length && (scan.skipped?.length || scan.beyond || scan.picturesLeft)) works[0] = {
    ...works[0],
    ...(scan.skipped?.length ? { skipped: [...(works[0].skipped ?? []), ...scan.skipped] } : {}),
    ...(scan.beyond !== undefined ? { beyond: scan.beyond } : {}),
    ...(scan.picturesLeft ? { picturesLeft: (works[0].picturesLeft ?? 0) + scan.picturesLeft } : {})
  }
  return works
}

/** Single files, and `folders` that are a chapter each. Comics go together when their names carry the same title, books when they lie in one folder. */
export async function scanFiles(paths: string[], folders: string[] = []): Promise<ScanResult[]> {
  const comics = new Map<string, { root: string; title: string; entries: ChapterEntry[] }>()
  const books = new Map<string, string[]>()
  const skipped: string[] = []
  /** Comics that lie in one folder: "Chapter 12.cbz" does not say of what, then the folder does. */
  const addComics = (root: string, entries: ChapterEntry[]) => {
    const names = readNamesIn(basename(root), entries)
    for (const [index, entry] of entries.entries()) {
      const title = names[index].title || nameOfFolder(root)
      const key = `${root}|${title}`.toLowerCase()
      const group = comics.get(key) ?? { root, title, entries: [] }
      group.entries.push(entry)
      comics.set(key, group)
    }
  }
  const chapters = new Map<string, ChapterEntry[]>()
  const addChapter = (path: string, kind: ChapterEntry['kind']) => chapters.set(dirname(path), [...(chapters.get(dirname(path)) ?? []), { name: basename(path), kind }])
  for (const path of folders) addChapter(path, 'images')
  for (const path of paths) {
    const kind = chapterKindOfFile(basename(path))
    const root = dirname(path)
    if (kind) addChapter(path, kind)
    else if (BOOK_FILE.test(path)) books.set(root, [...(books.get(root) ?? []), basename(path)])
    else skipped.push(basename(path))
  }
  for (const [root, entries] of chapters) addComics(root, entries)
  const novels: ScanResult[] = []
  for (const [root, names] of books) {
    for (const group of sameNovel(root, names)) {
      const scan = await scanBooks(root, group.names, group.title, true)
      addComics(root, scan.comics.map((name) => ({ name, kind: 'zip' })))
      skipped.push(...scan.problems.map(({ file, message }) => `${file}: ${message}`), ...scan.doubles)
      if (scan.chapters.length) novels.push({ rootPath: root, folderName: scan.title ?? group.title, chapters: scan.chapters, suggestedVolumeMap: scan.suggestedVolumeMap, suggestedKind: 'novel' })
    }
  }
  const scans = [
    ...[...comics.values()].map(({ root, title, entries }): ScanResult => ({
      rootPath: root, folderName: title, chapters: parseChapterEntries(entries, title), suggestedVolumeMap: knownVolumeMap(title)
    })),
    ...novels
  ].map((scan): ScanResult => ({
    ...scan, loose: true,
    // The folder is not the series' own, so every chapter says where its file is.
    chapters: scan.chapters.map((chapter) => ({
      ...chapter, absolutePath: join(scan.rootPath, scan.suggestedKind === 'novel' ? splitNovelFile(chapter.file)!.name : chapter.file),
      variants: chapter.variants.map((variant) => ({ ...variant, absolutePath: join(scan.rootPath, variant.file) }))
    }))
  }))
  if (skipped.length && !scans.length) return [{ rootPath: dirname(paths[0]), folderName: '', chapters: [], suggestedVolumeMap: null, skipped, loose: true }]
  if (skipped.length) scans[0].skipped = skipped
  return scans
}

/** "Overlord v01.epub" and "Overlord v02.epub" are one novel; two titles are two. */
function sameNovel(root: string, names: string[]): { title: string; names: string[] }[] {
  const groups = new Map<string, { title: string; names: string[] }>()
  const read = readNames(names.map((name) => ({ name, kind: 'text' })))
  for (const [index, name] of names.entries()) {
    const title = read[index].title || (names.length > 1 ? nameOfFolder(root) : name.replace(/\.[a-z]+$/i, ''))
    const group = groups.get(title.toLowerCase()) ?? { title, names: [] }
    group.names.push(name)
    groups.set(title.toLowerCase(), group)
  }
  return [...groups.values()]
}

/** A novel has no pages to draw a cover from: the one in each book is kept beside the covers a person chose. */
export async function withCovers(scan: ScanResult, covers: Pick<CoverStore, 'importBytes'>): Promise<ScanResult> {
  if (scan.suggestedKind !== 'novel') return scan
  const books = [...new Set(scan.chapters.map((chapter) => chapter.absolutePath ?? join(scan.rootPath, splitNovelFile(chapter.file)!.name)))]
  // The same books give the same names, so adding them twice stores nothing twice.
  const prefix = `book-${createHash('sha1').update(books[0]?.toLowerCase() ?? '').digest('hex').slice(0, 12)}`
  const found: Record<string, string> = {}
  // Without volumes one cover stands for the whole novel.
  for (const [index, book] of books.slice(0, scan.suggestedVolumeMap ? 500 : 1).entries()) {
    const bytes = await bookCover(book).catch(() => null)
    const name = bytes && await covers.importBytes(prefix, index + 1, bytes).catch(() => null)
    if (name) found[String(index + 1)] = name
  }
  return Object.keys(found).length ? { ...scan, covers: found } : scan
}

import { promises as fsp, type Dirent } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { isWholeVolume, plainName, readChapterName } from '../shared/chapter-name'
import type { DownloadChapter, DownloadLayout } from '../shared/download-folders'
import { chapterKindOfFile, COMIC_ARCHIVE, isIgnoredDownloadName, parseChapterEntries, readNames, type ChapterEntry } from '../shared/scan-rules'
import type { ChapterKind } from '../shared/types'
import { readChapterFolder, SKIPPED_FOLDER } from './chapter-folder'
import { drives } from './drives'

/**
 * What lies in a download folder, as series with their chapters. Downloaders
 * write in two ways, often into the same folder: a folder per series with the
 * chapters in it, or files such as "Series - Ch 12.cbz" side by side. Both are
 * always read. Nothing is written.
 *
 * A download folder can also be somebody's ordinary Downloads folder, so a
 * group only counts when one of its names shows that it is a comic:
 * "Homework 03.pdf" does not, "Naruto - Chapter 3" and every .cbz do.
 */
export interface SeriesScan {
  name: string
  /** The folder of the series, or the download folder itself for files that lie side by side. */
  seriesPath: string
  layout: DownloadLayout
  chapters: DownloadChapter[]
}

/** True for a chapter folder that was reported before; its pictures need not be looked at again. */
export type KnownFolder = (series: string, path: string) => boolean
/** True for the title of a series in the library. */
export type KnownTitle = (title: string) => boolean

/** Papers of studies and offices: the word stands where the title of a manga would. */
const PAPER = /(?<!\p{L})(?:home ?works?|hw|assignments?|lectures?|lec|slides?|syllabus|midterms?|quiz(?:zes)?|exams?|summary|worksheets?|textbooks?|invoices?|receipts?|reports?|(?:ال)?(?:واجب(?:ات)?|محاضر(?:[ةه]|ات)|ملخص(?:ات)?|اختبار(?:ات)?|تمارين|شرائح|مذكر[ةه]|فاتور[ةه]))(?!\p{L})/iu
/** The number of a course: "EE330", "MATH 204". */
const COURSE = /^\p{Lu}{2,4}[\s-]?\d{3}(?!\d)/u
const CHAPTER_OF_A_TEXTBOOK = /(?:chapter|ch|فصل)[\s.]*\d+\s+(?:solutions?|slides?|summary|notes|exercises|problems|answers|review|حلول|ملخص|تمارين)(?!\p{L})/iu
export const isPaper = (title: string): boolean => PAPER.test(title) || COURSE.test(title)
/** What can only be a comic: pictures in folders, and archives made for them. A PDF or ZIP can be anything. */
const isComicForSure = ({ name, kind }: ChapterEntry): boolean => kind === 'images' || COMIC_ARCHIVE.test(name)

/** The name alone shows a chapter: "Chapter 3", "#12", "S2E5", "012", "Series - 012", "Vol. 3", "Oneshot". */
export function namesChapter(name: string, kind: ChapterKind): boolean {
  if (COMIC_ARCHIVE.test(name)) return true
  const read = readChapterName(name)
  if (read.said || isWholeVolume(read)) return true
  const plain = plainName(name)
  return /^\d{1,4}(?:\.\d+)?$/.test(plain) || /[-–—]\s*\d{1,4}(?:\.\d+)?(?=$|[\s._\-[(])/.test(plain) || (kind === 'images' && /one-?shot/i.test(plain))
}

/** The same for a single file at the top, where bills and homework lie as well: a PDF or ZIP has to say of what it is a chapter. A "#12" or "- 003" can be anything. */
function namesChapterAlone(name: string): boolean {
  if (COMIC_ARCHIVE.test(name)) return true
  const { said, title } = readChapterName(name)
  return said && !!title && !/#/.test(name) && !isPaper(title) && !CHAPTER_OF_A_TEXTBOOK.test(plainName(name))
}

/** Is a file a further chapter of a series that is in the library, by its title and any number? */
function continuesOne(name: string, isInLibrary: KnownTitle): boolean {
  const { number, title } = readChapterName(name)
  return number !== null && !!title && !isPaper(title) && isInLibrary(title)
}

function chaptersOf(folder: string, series: string, entries: ChapterEntry[]): DownloadChapter[] {
  return parseChapterEntries(entries, series).map((chapter) => ({
    name: chapter.file,
    path: join(folder, chapter.file),
    kind: chapter.kind ?? 'pdf',
    number: chapter.number,
    key: chapter.key,
    label: chapter.label,
    ...(chapter.variants.length ? { variants: chapter.variants.map((variant) => ({ ...variant, absolutePath: join(folder, variant.file) })) } : {})
  }))
}

/** One folder of a series, and the series in the folders inside it ("Inkwell (EN)/Berserk/Ch. 1"). */
async function seriesIn(root: string, path: string, layout: DownloadLayout, known: KnownFolder, inner = false): Promise<SeriesScan[]> {
  const folder = join(root, path)
  const found = await readChapterFolder(folder, { known: (chapter) => known(path, chapter), ignore: isIgnoredDownloadName }).catch(() => null)
  if (!found) return []
  const name = basename(path)
  const groups: SeriesScan[] = []
  // Deeper down, and in a folder of loose files, only what is a comic beyond doubt.
  const entries = inner || layout === 'flat' ? found.entries.filter(isComicForSure) : found.entries
  const papers = isPaper(name) || entries.some((entry) => !isComicForSure(entry) && isPaper(readChapterName(basename(entry.name)).title))
  if (entries.some((entry) => (!papers || isComicForSure(entry)) && namesChapter(basename(entry.name), entry.kind))) {
    groups.push({ name, seriesPath: folder, layout: 'series', chapters: chaptersOf(folder, name, entries) })
  }
  if (!inner) for (const work of found.works) groups.push(...await seriesIn(root, join(path, work), layout, known, true))
  return groups
}

/** Files, and picture folders, that lie at the top of the download folder. */
function looseChapters(root: string, entries: ChapterEntry[]): SeriesScan[] {
  const groups = new Map<string, { name: string; entries: ChapterEntry[] }>()
  const names = readNames(entries)
  for (const [index, entry] of entries.entries()) {
    // "Chapter 12.cbz" says nothing of the series: then the folder is the series.
    const name = names[index].title || basename(root)
    const group = groups.get(name.toLowerCase()) ?? { name, entries: [] }
    group.entries.push(entry)
    groups.set(name.toLowerCase(), group)
  }
  return [...groups.values()].map((group) => ({ name: group.name, seriesPath: root, layout: 'flat', chapters: chaptersOf(root, group.name, group.entries) }))
}

/**
 * Everything in a download folder. Throws when the folder itself cannot be read.
 * `isInLibrary` knows the titles of the library: "One Piece - 1051.pdf" can be
 * anything, but not when One Piece is there.
 */
export async function scanDownloadFolder(folder: string, layout: DownloadLayout, known: KnownFolder = () => false, isInLibrary: KnownTitle = () => false): Promise<SeriesScan[]> {
  const root = resolve(folder)
  if (!(await drives.isThere(root))) throw new Error('The drive of this download folder is not there.')
  const list: Dirent[] = await fsp.readdir(root, { withFileTypes: true })
  const loose: ChapterEntry[] = []
  const groups: SeriesScan[] = []
  for (const entry of list) {
    if (isIgnoredDownloadName(entry.name)) continue
    if (entry.isFile()) {
      const kind = chapterKindOfFile(entry.name)
      if (kind && (namesChapterAlone(entry.name) || continuesOne(entry.name, isInLibrary))) loose.push({ name: entry.name, kind })
    } else if (entry.isDirectory()) {
      const found = await seriesIn(root, entry.name, layout, known)
      if (found.length) groups.push(...found)
      // "Berserk - Chapter 12/001.jpg": a chapter folder without a folder for its series.
      else if (readChapterName(entry.name).said && (await readChapterFolder(join(root, entry.name), { ignore: isIgnoredDownloadName }).catch(() => null))?.pictures) loose.push({ name: entry.name, kind: 'images' })
    }
  }
  return [...groups, ...looseChapters(root, loose)]
}

/** What the app made itself (saved-chapters.ts). */
export interface OwnChapters {
  /** The chapter folders it knows inside this one. */
  inside(folder: string): string[]
  /** A chapter folder it does not know yet, from another PC or because everything was moved, may say so itself. Then it is known. */
  learn(folder: string): Promise<unknown>
}

const foldersIn = (path: string): Promise<string[]> => fsp.readdir(path, { withFileTypes: true })
  .then((list) => list.filter((entry) => entry.isDirectory() && !SKIPPED_FOLDER.test(entry.name)).map((entry) => entry.name))

/** Says of a folder of a work which chapters in it the library lacks (shared/download-import.ts). */
export type Joins = (seriesPath: string) => ((chapter: string) => boolean) | null

/** Where to look for chapters of the app that no list knows: in all folders of works, or in these. `foreign` keeps the chapter folders that say nothing of it. */
export interface WideLook {
  works: 'all' | ReadonlySet<string>
  foreign: Set<string>
  joins?: Joins
}

/**
 * The folder the app saves chapters of sites in: only those count, in <folder>\<work>\<chapter>. It can be a whole drive, so
 * the rest of it is only looked into with a `look`, one folder after the other and each one once. Throws when the folder is not there.
 */
export async function scanOwnFolder(folder: string, own: OwnChapters, look?: WideLook): Promise<SeriesScan[]> {
  const root = resolve(folder)
  if (!(await drives.isThere(root))) throw new Error('The drive of this download folder is not there.')
  await fsp.stat(root)
  const works = !look ? [] : look.works === 'all' ? await foldersIn(root) : [...look.works].filter((name) => !SKIPPED_FOLDER.test(name))
  const chapters = new Map(own.inside(root).map((path) => [path.toLowerCase(), path]))
  for (const work of works) {
    const seriesPath = join(root, work)
    let lacks: ((chapter: string) => boolean) | undefined
    /** The library is only asked once something in the folder is called like a chapter. */
    const isLacking = (name: string): boolean => namesChapter(name, 'images') && (lacks ??= look!.joins?.(seriesPath) ?? (() => false))(name)
    for (const name of await foldersIn(seriesPath).catch(() => [])) {
      const path = join(seriesPath, name)
      const key = path.toLowerCase()
      if (chapters.has(key) || look!.foreign.has(key)) continue
      if (await own.learn(path) || isLacking(name)) chapters.set(key, path)
      else look!.foreign.add(key)
    }
  }
  const groups = new Map<string, SeriesScan>()
  for (const path of chapters.values()) {
    const seriesPath = dirname(path)
    const name = basename(seriesPath)
    const group = groups.get(seriesPath.toLowerCase()) ?? { name, seriesPath, layout: 'series', chapters: [] }
    // Each name by itself: the app wrote it so that it can be read alone.
    group.chapters.push(...chaptersOf(seriesPath, name, [{ name: basename(path), kind: 'images' }]))
    groups.set(seriesPath.toLowerCase(), group)
  }
  return [...groups.values()]
}

/** Which of the two ways a folder is mostly written in; "series" when it is empty or missing. */
export async function detectDownloadLayout(folder: string): Promise<DownloadLayout> {
  const groups = await scanDownloadFolder(folder, 'series').catch(() => [])
  return groups.length > 0 && groups.every((group) => group.layout === 'flat') ? 'flat' : 'series'
}

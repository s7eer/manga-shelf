import { promises as fsp } from 'node:fs'
import { basename, dirname, extname, join, parse } from 'node:path'
import { sameTitle } from '../../shared/chapter-list'
import { readChapterName } from '../../shared/chapter-name'
import { fileOfChapter, openedKey, type GivenFiles, type GivenWork, type OpenProblem, type Surroundings } from '../../shared/opened'
import { BOOK_FILE, chapterKindOfFile, isNeverChapter, isPageName } from '../../shared/scan-rules'
import { isTranslationFile } from '../../shared/translation-ending'
import type { ScanResult } from '../../shared/types'
import { variantSourcePath } from '../../shared/variants'
import { scanChosen, scanFiles } from '../add-files'
import { driveOf, Drives, isShare } from '../drives'
import { errorCode } from '../fs-safe'
import { folderImages } from '../pages'
import { ownPictures } from '../scanner'
import type { KnownFile } from './opened-places'

/** Nothing is kept of a book that is only looked into, also not its cover. */
const NO_COVERS = { importBytes: async (): Promise<string> => '' }
/** Windows takes up to twenty seconds to say that a computer on the network is switched off. A drive that has to start first is quicker. */
const SLOW_MS = 20_000
/** A file that lies in a cloud is only fetched when it is read: whether another program holds it is not worth that wait. */
const HELD_MS = 3000

export interface LookedAt extends Omit<GivenFiles, 'id' | 'works'> {
  works: Omit<GivenWork, 'places'>[]
  /** The sizes of what was given, for telling a file from another one of its name. */
  known: KnownFile[]
}

export interface EverydayFolders {
  /** Folders of Windows for all kinds of things: Downloads, the desktop. */
  everything: readonly string[]
  /** What lies in here is gone soon: programs put a file here that is opened out of an archive or a mail. */
  temporary: readonly string[]
}

/** They are called like this where Windows does not know them by itself, and nobody names a work so. Two are made by programs that load files. */
const FOR_EVERYTHING = /^(?:downloads?|desktop|documents|telegram desktop|compressed|new folder.*|التنزيلات|سطح المكتب|المستندات|مجلد جديد.*)$/i
const EMPTIED = /[\\/](?:INetCache|Temporary Internet Files)[\\/]/i

export function surroundingsOf(folder: string, { everything, temporary }: EverydayFolders): Surroundings {
  const key = openedKey(folder)
  if (EMPTIED.test(`${folder}\\`) || temporary.some((place) => `${key}\\`.startsWith(`${openedKey(place)}\\`))) return 'temporary'
  return parse(folder).root === folder || FOR_EVERYTHING.test(basename(folder)) || everything.some((place) => openedKey(place) === key) ? 'everything' : 'own'
}

type Seen = { path: string; folder: boolean; size: number } | { path: string; problem: string }

function whyNot(error: unknown): string {
  switch (errorCode(error)) {
    case 'ENOENT': case 'ENOTDIR': return 'It is not there any more. Was it moved or deleted?'
    case 'EACCES': case 'EPERM': return 'Windows does not let Manga Shelf read it.'
    case 'EBUSY': return 'Another program is using it. Close it there and try again.'
    default: return 'It could not be read. Check that its drive is connected and try again.'
  }
}

const canOpen = (name: string): boolean => !!chapterKindOfFile(name) || BOOK_FILE.test(name) || isPageName(name)

const inTime = <T>(work: Promise<T>, ms: number): Promise<T | 'slow'> => {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([work, new Promise<'slow'>((done) => { timer = setTimeout(() => done('slow'), ms) })]).finally(() => clearTimeout(timer))
}

async function readByte(path: string): Promise<void> {
  const file = await fsp.open(path, 'r')
  try { await file.read(Buffer.alloc(1), 0, 1, 0) } finally { await file.close().catch(() => {}) }
}

/** Some programs still hand on names of eight letters ("PROGRA~1"): the library knows a file by its whole name. */
async function wholeName(path: string): Promise<string> {
  if (!/~\d/.test(path)) return path
  const whole = await inTime(fsp.realpath(path).catch(() => path), HELD_MS)
  // A drive that stands for a folder on the network stays what it is.
  return whole !== 'slow' && driveOf(whole) === driveOf(path) ? whole : path
}

/** What stands in the way of one of them is said at once, before a reader opens for it. */
async function see(path: string, drives: Drives): Promise<Seen> {
  const no = (problem: string): Seen => ({ path, problem })
  const { root } = parse(path)
  const there = await inTime(drives.isThere(path), SLOW_MS)
  if (there !== true && isShare(driveOf(path))) return no(`${root.replace(/\\$/, '')} does not answer. Is that computer switched on?`)
  if (there !== true) return no(`Drive ${root.slice(0, 2).toUpperCase()} ${there === 'slow' ? 'does not answer. Try again in a moment.' : 'is not there. Connect it and try again.'}`)
  try {
    const stat = await fsp.stat(path)
    if (stat.isDirectory()) return { path, folder: true, size: 0 }
    if (!canOpen(basename(path))) return no('Manga Shelf cannot open this kind of file.')
    if (!stat.size) return no('The file is empty. Its download may have failed.')
    // Another program can hold a file so that nobody else may read it.
    await inTime(readByte(path), HELD_MS)
    return { path, folder: false, size: stat.size }
  } catch (error) {
    return no(whyNot(error))
  }
}

const readable = (scans: ScanResult[]): ScanResult[] => scans.filter((scan) => scan.chapters.length > 0)
/** The files a work is made of: archives, books, folders of pictures. */
export const filesOfScan = (scan: ScanResult): string[] => [...new Set(scan.chapters.flatMap((chapter) => [
  fileOfChapter(scan, chapter).path, ...chapter.variants.map((variant) => variantSourcePath(scan.rootPath, variant.file, variant.absolutePath))
]))]

/** "Berserk\\Volume 1\\Chapter 3.cbz" is Berserk: a folder that only counts is called like the one around it. */
function titleOfFolder(folder: string, folders: EverydayFolders): string {
  const [own, above] = [basename(folder), dirname(folder)]
  const { title, number, volume, season } = readChapterName(own)
  return !title && (number ?? volume ?? season) !== null && surroundingsOf(above, folders) === 'own' ? titleOfFolder(above, folders) : own
}

/** A folder of pictures is a chapter: the work is the folder around it, unless it has a name of its own. */
const calledByWork = (scan: ScanResult, folders: EverydayFolders): ScanResult =>
  (scan.chapters.length === 1 && scan.chapters[0].absolutePath === scan.rootPath ? { ...scan, folderName: titleOfFolder(scan.rootPath, folders) || scan.folderName } : scan)

/**
 * Works out of single files. The other comics of the same title in their folder come along as the chapters before and
 * after them, so that the next one is a page further. In a folder for everything only a title in the name says what belongs together.
 */
async function fromFiles(files: string[], folders: EverydayFolders): Promise<{ works: LookedAt['works']; problems: OpenProblem[] }> {
  const inFolders = new Map(await Promise.all([...new Set(files.filter((file) => chapterKindOfFile(basename(file))).map((file) => dirname(file)))].map(async (folder) => {
    const entries = (await fsp.readdir(folder, { withFileTypes: true }).catch(() => [])).filter(({ name }) => !isNeverChapter(name))
    return [openedKey(folder), {
      comics: entries.filter((entry) => entry.isFile() && chapterKindOfFile(entry.name)).map(({ name }) => join(folder, name)),
      others: entries.some((entry) => entry.isDirectory() || BOOK_FILE.test(entry.name))
    }] as const
  })))
  const given = new Set(files.map(openedKey))
  // As they are called in their folder. Nobody asks for each of them whether it is there: on a network that takes a second for a thousand.
  const comics = new Map([...files, ...[...inFolders.values()].flatMap((folder) => folder.comics)].map((path) => [openedKey(path), path]))
  const scans = await scanFiles([...comics.values()])
  const works: LookedAt['works'] = []
  for (const scan of readable(scans)) {
    const all = filesOfScan(scan)
    const own = all.filter((file) => given.has(openedKey(file)))
    if (!own.length) continue
    const around = surroundingsOf(scan.rootPath, folders)
    const beside = inFolders.get(openedKey(scan.rootPath))
    const untitled = scan.suggestedKind !== 'novel' && scan.folderName === basename(scan.rootPath)
    if (around === 'own' || !untitled) {
      // A folder called "To read" holds one work today and two tomorrow.
      const isItsFolder = around === 'own' && (untitled || sameTitle(basename(scan.rootPath), scan.folderName))
      const alone = isItsFolder && beside && !beside.others && beside.comics.length === all.length
      works.push({ scan: untitled ? { ...scan, folderName: titleOfFolder(scan.rootPath, folders) } : scan, given: own, around, ...(alone ? { alone } : {}) })
      continue
    }
    // "Chapter 12.cbz" in Downloads: of what, nobody knows.
    for (const alone of readable(await scanFiles(own))) {
      works.push({ scan: own.length > 1 ? alone : { ...alone, folderName: basename(own[0], extname(own[0])) }, given: own, around })
    }
  }
  const taken = new Set(works.flatMap((work) => work.given.map(openedKey)))
  const said = scans.flatMap((scan) => scan.skipped ?? [])
  const problems = files.filter((file) => !taken.has(openedKey(file))).flatMap((file): OpenProblem[] => {
    const name = basename(file)
    // One of two copies is left out without a word.
    if (said.includes(name)) return []
    return [{ name, message: said.find((words) => words.startsWith(`${name}: `))?.slice(name.length + 2) ?? 'It could not be read.' }]
  })
  return { works, problems }
}

/** What was given, as works that can be read, in the order in which it was given, and why the rest cannot. */
export async function lookAtFiles(given: readonly string[], folders: EverydayFolders, drives = new Drives(undefined, 0)): Promise<LookedAt> {
  const paths = await Promise.all(given.filter((path) => !isTranslationFile(path)).map(wholeName))
  const seen = await Promise.all(paths.map((path) => see(path, drives)))
  const problems: OpenProblem[] = seen.flatMap((entry) => ('problem' in entry ? [{ name: basename(entry.path) || entry.path, message: entry.problem }] : []))
  const works: LookedAt['works'] = []
  const shelves: string[] = []
  const there = seen.flatMap((entry) => ('problem' in entry ? [] : [entry]))
  for (const { path } of there.filter(({ folder }) => folder)) {
    const found = readable(await scanChosen([path], NO_COVERS))
    if (found.length > 1) shelves.push(path)
    else if (found.length) works.push({ scan: calledByWork(found[0], folders), given: [path], around: surroundingsOf(path, folders) })
    else problems.push({ name: basename(path) || path, message: 'There is nothing to read in this folder.' })
  }
  // Several pages of a chapter mean the chapter, opened at the first of them. What else lies beside them was not given.
  const pictures = there.filter(({ path, folder }) => !folder && isPageName(basename(path))).map(({ path }) => path)
  for (const path of pictures.filter((entry, index) => pictures.findIndex((other) => openedKey(dirname(other)) === openedKey(dirname(entry))) === index)) {
    const folder = dirname(path)
    const chapter = ownPictures(folder)
    const scan = calledByWork({ rootPath: folder, folderName: chapter.label, chapters: [chapter], suggestedVolumeMap: null }, folders)
    works.push({ scan, given: [folder], around: surroundingsOf(folder, folders), page: Math.max(1, (await folderImages(folder)).indexOf(basename(path)) + 1) })
  }
  const files = there.filter(({ path, folder }) => !folder && !isPageName(basename(path))).map(({ path }) => path)
  if (files.length) {
    const found = await fromFiles(files, folders)
    works.push(...found.works)
    problems.push(...found.problems)
  }
  const order = paths.map(openedKey)
  const at = (work: { given: string[] }): number => Math.min(...work.given.map((path) => { const index = order.findIndex((key) => key === openedKey(path) || key.startsWith(`${openedKey(path)}\\`)); return index < 0 ? order.length : index }))
  return { works: works.sort((a, b) => at(a) - at(b)), shelves, translations: given.filter(isTranslationFile), problems, known: there.flatMap(({ path, folder, size }) => (folder ? [] : [{ path, size }])) }
}

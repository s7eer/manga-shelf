import { promises as fsp, type Dirent } from 'node:fs'
import { join } from 'node:path'
import { readChapterName } from '../shared/chapter-name'
import { BOOK_FILE, chapterKindOfFile, isIgnoredDownloadName, isPageName, isUnreadableFile, type ChapterEntry } from '../shared/scan-rules'

/**
 * What a folder holds, the way people keep their chapters: files and picture
 * folders at the top, volumes and seasons as folders with the chapters in
 * them, a colour edition in a folder of its own, or only the pictures of one
 * chapter. Used by the scan, the download folders and auto-import alike.
 * Folders are only read.
 */
export interface ChapterFolder {
  entries: ChapterEntry[]
  /** The folder holds pictures and nothing else: it is one chapter itself. */
  pictures: boolean
  /** Books made of text (.epub, .txt), by name. */
  books: string[]
  /** Folders inside that are works of their own. */
  works: string[]
  /** Files that look like comics or books and cannot be opened. */
  unreadable: string[]
}

/** Folders that are never chapters (Windows system folders, macOS resource forks, hidden ones). */
export const SKIPPED_FOLDER = /^(?:\$recycle\.bin|system volume information|__macosx|\..*)$/i
/** Series, season, volume: deeper than that nobody keeps chapters. */
const DEEPEST = 3

const EMPTY: ChapterFolder = { entries: [], pictures: false, books: [], works: [], unreadable: [] }

/** Season and number of the chapters, to see whether two folders hold the same ones. */
const numbersOf = (entries: ChapterEntry[]): Set<string> => {
  const numbers = new Set<string>()
  for (const { name } of entries) {
    const parts = name.split(/[\\/]/).map((part) => readChapterName(part))
    const { number, special } = parts[parts.length - 1]
    if (number !== null && !special) numbers.add(`${parts.reduce<number | null>((season, part) => part.season ?? season, null) ?? 1}|${number}`)
  }
  return numbers
}
const shared = (a: Set<string>, b: Set<string>): number => [...a].filter((id) => b.has(id)).length

/** "Volume 2", "Season 1", "الموسم الثاني", "Chapters 1-50", "001-050": a folder that sorts chapters. */
function sortsChapters(name: string): boolean {
  const read = readChapterName(name)
  return read.season !== null || read.volume !== null || read.said || /^[\d\s.\-–~]+$/.test(name)
}

/** 1, 2, 3 in one folder and 4, 5, 6 in the next: one series, whatever the folders are called. */
function goOn(groups: Set<string>[]): boolean {
  const all = groups.flatMap((group) => [...group]).map((id) => Number(id.split('|')[1])).sort((a, b) => a - b)
  return groups.every((group) => group.size > 0) && new Set(all).size === all.length && all.every((number, index) => index === 0 || number - all[index - 1] <= 1)
}

/**
 * `known` names chapter folders that were looked into before, so a folder that
 * is read again and again does not open every one of them each time.
 */
export async function readChapterFolder(folder: string, known: (path: string) => boolean = () => false, depth = 0): Promise<ChapterFolder> {
  let list: Dirent[]
  try {
    list = await fsp.readdir(folder, { withFileTypes: true })
  } catch (error) {
    if (depth === 0) throw error
    return EMPTY
  }
  const found: ChapterFolder = { entries: [], pictures: false, books: [], works: [], unreadable: [] }
  let pictures = 0
  const folders: string[] = []
  for (const entry of list) {
    if (isIgnoredDownloadName(entry.name)) continue
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDER.test(entry.name)) folders.push(entry.name)
    } else if (entry.isFile()) {
      const kind = chapterKindOfFile(entry.name)
      if (kind) found.entries.push({ name: entry.name, kind })
      else if (isPageName(entry.name)) pictures++
      else if (BOOK_FILE.test(entry.name)) found.books.push(entry.name)
      else if (isUnreadableFile(entry.name)) found.unreadable.push(entry.name)
    }
  }

  const inside: { name: string; entries: ChapterEntry[]; books: string[] }[] = []
  await Promise.all(folders.map(async (name) => {
    if (known(name)) { found.entries.push({ name, kind: 'images' }); return }
    const look = depth < DEEPEST ? await readChapterFolder(join(folder, name), (path) => known(join(name, path)), depth + 1) : EMPTY
    if (look.pictures) found.entries.push({ name, kind: 'images' })
    else if (look.entries.length || look.books.length) {
      inside.push({ name, entries: look.entries.map((entry) => ({ ...entry, name: join(name, entry.name) })), books: look.books.map((book) => join(name, book)) })
    }
    found.works.push(...look.works.map((work) => join(name, work)))
    found.unreadable.push(...look.unreadable.map((file) => join(name, file)))
  }))
  inside.sort((a, b) => (a.name < b.name ? -1 : 1))

  // The pictures are the chapter, unless they lie beside chapters like covers do.
  const beside = found.entries.length + inside.length
  found.pictures = pictures > 0 && (beside === 0 || (depth > 0 && pictures > 2 && pictures > beside * 2))
  if (found.pictures) return { ...found, entries: [], books: [], works: [] }
  sortInside(found, inside, depth)
  return found
}

/** Which folders inside hold more chapters of this series, which another edition, and which are works of their own. */
function sortInside(found: ChapterFolder, inside: { name: string; entries: ChapterEntry[]; books: string[] }[], depth: number): void {
  const take = (group: (typeof inside)[number], edition?: string) => {
    found.entries.push(...group.entries.map((entry) => (edition ? { ...entry, edition } : entry)))
    found.books.push(...group.books)
  }
  const strangers = inside.filter(({ name }) => !sortsChapters(name))
  for (const group of inside) if (!strangers.includes(group)) take(group)
  if (found.entries.length || found.books.length) {
    const own = numbersOf(found.entries)
    for (const group of strangers) {
      const theirs = numbersOf(group.entries)
      const twice = shared(theirs, own)
      if (!twice) { take(group); theirs.forEach((id) => own.add(id)) }
      else if (twice >= theirs.size / 2) take(group, group.name)
      else found.works.push(group.name)
    }
  } else if ((depth > 0 && strangers.length === 1) || (strangers.length > 1 && !found.works.length && goOn(strangers.map((group) => numbersOf(group.entries))))) {
    for (const group of strangers) take(group)
  } else found.works.push(...strangers.map((group) => group.name))
}

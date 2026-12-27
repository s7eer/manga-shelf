import { promises as fsp, type Dirent } from 'node:fs'
import { basename, join } from 'node:path'
import { BOOK_FILE, chapterKindOfFile, isNeverChapter, isPageName, isUnreadableFile, OTHER_PICTURE, type ChapterEntry } from '../shared/scan-rules'
import { sortFolders, type InnerFolder } from './folder-sort'

/**
 * What a folder holds, the way people keep their chapters: files and picture
 * folders at the top, volumes and seasons as folders with the chapters in
 * them, a colour edition in a folder of its own, only the pictures of one
 * chapter, or many series side by side. Used by the scan, the download folders
 * and auto-import alike. Folders are only read.
 */
export interface ChapterFolder {
  entries: ChapterEntry[]
  /** The folder holds pictures and nothing else: it is one chapter itself. */
  pictures: boolean
  /** Books made of text (.epub, .txt), by name. */
  books: string[]
  /** Works of their own, by the folder each of them begins in ("Inkwell (EN)\\Naruto"). */
  works: string[]
  /** Files that look like comics or books and cannot be opened. */
  unreadable: string[]
  /** Set when there is nothing here but one folder further in ("Naruto\\Naruto"): the work begins there. */
  core?: string
  /** Loose page images beside chapters that were left out. */
  picturesLeft: number
}

export interface FolderRules {
  /** Names chapter folders that were looked into before, so a folder that is read again and again does not open every one of them each time. */
  known?(path: string): boolean
  /** Names that are passed over. Where files still arrive there are more of them. */
  ignore?(name: string): boolean
}

/** Folders that are never chapters (Windows system folders, macOS resource forks, hidden ones). */
export const SKIPPED_FOLDER = /^(?:\$recycle\.bin|system volume information|__macosx|\..*)$/i
/** Site, series, volume, chapter: deeper than that nobody keeps them. */
const DEEPEST = 4

const EMPTY: ChapterFolder = { entries: [], pictures: false, books: [], works: [], unreadable: [], picturesLeft: 0 }

export async function readChapterFolder(folder: string, { known = () => false, ignore = isNeverChapter }: FolderRules = {}, depth = 0): Promise<ChapterFolder> {
  let list: Dirent[]
  try {
    list = await fsp.readdir(folder, { withFileTypes: true })
  } catch (error) {
    if (depth === 0) throw error
    return EMPTY
  }
  const found: ChapterFolder = { entries: [], pictures: false, books: [], works: [], unreadable: [], picturesLeft: 0 }
  let pictures = 0
  let others = 0
  let picturesLeft = 0
  const folders: string[] = []
  for (const entry of list) {
    if (ignore(entry.name)) continue
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDER.test(entry.name)) folders.push(entry.name)
    } else if (entry.isFile()) {
      const kind = chapterKindOfFile(entry.name)
      if (kind) found.entries.push({ name: entry.name, kind })
      else if (isPageName(entry.name)) pictures++
      else if (OTHER_PICTURE.test(entry.name)) others++
      else if (BOOK_FILE.test(entry.name)) found.books.push(entry.name)
      else if (isUnreadableFile(entry.name)) found.unreadable.push(entry.name)
    }
  }

  const inside: InnerFolder[] = []
  await Promise.all(folders.map(async (name) => {
    if (known(name)) { found.entries.push({ name, kind: 'images' }); return }
    const look = depth < DEEPEST ? await readChapterFolder(join(folder, name), { known: (path) => known(join(name, path)), ignore }, depth + 1) : EMPTY
    const unreadable = look.unreadable.map((file) => (file ? join(name, file) : name))
    if (!look.pictures) picturesLeft += look.picturesLeft
    if (look.pictures) found.entries.push({ name, kind: 'images' })
    if (look.entries.length || look.books.length) {
      inside.push({
        name, unreadable, work: look.core ? join(name, look.core) : name,
        entries: look.entries.map((entry) => ({ ...entry, name: join(name, entry.name) })), books: look.books.map((book) => join(name, book))
      })
    } else found.unreadable.push(...unreadable)
    found.works.push(...look.works.map((work) => join(name, work)))
  }))
  inside.sort((a, b) => (a.name < b.name ? -1 : 1))

  if (isOneChapter(found, inside, pictures, depth)) return { ...EMPTY, pictures: true, unreadable: found.unreadable }
  picturesLeft += pictures
  const nothingHere = !found.entries.length && !found.books.length && !found.works.length
  // A chapter of pictures nobody can show here is named by its folder.
  if (nothingHere && !inside.length && !pictures && others) found.unreadable.push(depth ? '' : basename(folder))
  const { parts, editions, works } = sortFolders(found, inside, basename(folder), found.works.length > 0)
  if (depth > 0 && nothingHere && inside.length === 1 && works.length) {
    // Whether this is a wrapper of a work or a volume with the folder of a program in it is seen from outside.
    parts.push(...works.splice(0))
    found.core = inside[0].work
  }
  for (const part of [...parts, ...editions]) {
    found.entries.push(...(editions.includes(part) ? part.entries.map((entry) => ({ ...entry, edition: part.name })) : part.entries))
    found.books.push(...part.books)
    found.unreadable.push(...part.unreadable)
  }
  found.works.push(...works.map(({ work }) => work))
  found.picturesLeft = picturesLeft
  return found
}

/** Pictures are a chapter, unless they lie beside chapters or a book like covers do. A text beside many pictures is a note of the people who made them. */
function isOneChapter(found: ChapterFolder, inside: InnerFolder[], pictures: number, depth: number): boolean {
  if (!pictures || found.books.some((name) => pictures < 3 || /\.epub$/i.test(name))) return false
  const beside = found.entries.length + found.works.length + inside.reduce((sum, { entries, books }) => sum + entries.length + books.length, 0)
  return beside === 0 || (depth > 0 && pictures > 2 && pictures > beside * 2)
}

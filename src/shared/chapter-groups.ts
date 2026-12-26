/**
 * Who made a chapter, where a program writes that in front of it: "Lamp Scans_Chapter 1098" (Mihon, Suwayomi, Komikku).
 *
 * Alone such a name looks like "Naruto_Chapter 12", the file of a work called so. The folder tells them apart: in one
 * that is called like a work, "One Piece", those in front are groups. Where anything can lie, "Downloads", they are works.
 */
import { FILE_ENDING, plainName, readChapterName, type ChapterName } from './chapter-name'
import { isFormName } from './editions'
import { readNames, type ChapterEntry } from './scan-rules'

/** Folders that hold whatever comes: named after a place, a kind, the reader's plans, or the program that filled them. */
const BOX = new RegExp(`^(?:(?:(?:my|new|old|all|other) )?(?:${[
  'downloads?|mangas?|manhwas?|manhuas?|comics?|books?|files|folder|library|collection|shelf|stuff',
  'shou?nen|shou?jo|seinen|josei|favou?rites?|(?:currently )?reading|to read|one[- ]?shots?'
].join('|')})|${[
  'drive \\p{L}|onedrive|telegram(?: desktop)?|desktop|documents|pictures|photos|images|unsorted|misc|temp|inbox',
  'mihon|tachiyomi|komikku|suwayomi|kotatsu|hakuneko',
  '(?:ال)?تنزيلات|(?:ال)?تحميلات|تحميل|مجلد جديد|(?:ال)?مكتب[ةه]|سطح المكتب|(?:ال)?صور|(?:ال)?مستندات|(?:ال)?مانها'
].join('|')})$`, 'iu')

/** Is this a folder in which anything can lie, and no work of that name? "" is the top of a drive, and "Downloads (2)" is like "Downloads". */
export function isBox(folder: string): boolean {
  const name = folder.replace(/[\s_]+/g, ' ').trim()
  const plain = name.replace(/\s*\(?\d{1,4}\)?$/, '')
  return !name || BOX.test(plain) || isFormName(plain)
}

/** Is a folder called like a place in a work, "Volume 3", "Season 2", "Chapter 5", and not like a work? */
export function isPlaceName(name: string): boolean {
  const { title, said, volume, season } = readChapterName(name)
  return !title && (said || volume !== null || season !== null)
}
/** Nothing but a number: a chapter as a rule, and the title of "86". */
export const isBareNumber = (name: string): boolean => /^\d{1,4}(?:\.\d+)?$/.test(plainName(name))

/** Is it called like people who make chapters, and not like a work: "Lamp Scans", "فريق النجوم"? */
export const isGroupName = (name: string): boolean => /(?<!\p{L})(?:scans?|scanlat(?:ions?|ors?)|teams?|groups?|(?:fan)?subs?|translat(?:ions?|ors?)|فريق|ترجم[ةه])(?!\p{L})|(?:scans?|scanlations?|translations?)$/iu.test(name.replace(/_/g, ' ').trim())

/** The group in front of a chapter, or null. "One_Piece_Chapter_5" only writes its blanks like that. */
export function groupIn(name: string): string | null {
  const text = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1).replace(FILE_ENDING, '')
  for (let at = text.indexOf('_'); at > 0; at = text.indexOf('_', at + 1)) {
    const [group, rest] = [text.slice(0, at), text.slice(at + 1)]
    if (group.includes('_') && !group.includes(' ')) return null
    // Nothing but the chapter stands behind it, and no "_" between the word and its number.
    if (/^\D*_/.test(rest)) continue
    const { title, said, volume } = readChapterName(rest)
    if (!title && (said || volume !== null)) return group
  }
  return null
}

/** What the names in a folder say, each read beside the others. In the folder of a work the group in front of a chapter is no title. */
export function readNamesIn(folder: string, entries: ChapterEntry[], series = ''): ChapterName[] {
  const read = readNames(entries, series)
  if (isBox(folder) || !read.some(({ title }) => title)) return read
  const groups = read.map(({ title }, index) => (title ? groupIn(entries[index].name) : null))
  return read.every(({ title }, index) => !title || groups[index]) ? read.map((entry) => (entry.title ? { ...entry, title: '' } : entry)) : read
}

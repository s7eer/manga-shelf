import { promises as fsp, type Dirent } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { chapterKindOfFile, isPageName, parseChapterEntries } from '../shared/scan-rules'
import { applyEditionVariants, normalizeEditionFolders, type EditionEntry, type EditionScan } from '../shared/editions'
import { knownVolumeMap } from '../shared/known-series'
import { splitNovelFile } from '../shared/novel'
import type { EditionFolder, ScannedChapter, ScanResult } from '../shared/types'
import { readChapterFolder, SKIPPED_FOLDER } from './chapter-folder'
import { nameOfFolder } from './drives'
import { scanBooks } from './novel/files'

/** True when `folder` directly contains at least one page image. Unreadable folders count as empty. */
async function hasImages(folder: string): Promise<boolean> {
  try {
    const entries = await fsp.readdir(folder, { withFileTypes: true })
    return entries.some((entry) => entry.isFile() && isPageName(entry.name))
  } catch {
    return false
  }
}

/** One configured edition folder, with the chapter entries it currently holds. */
export interface EditionFolderScan extends EditionScan {
  exists: boolean
}

/**
 * Read the chapter entries in an edition folder without ever writing to it.
 * A missing, disconnected or unreadable folder is reported as `exists: false`
 * rather than throwing; the series then simply keeps using its main files.
 */
export async function scanEditionFolder(folder: string): Promise<EditionFolderScan> {
  const path = resolve(folder)
  let entries: Dirent[]
  try {
    const stat = await fsp.stat(path)
    if (!stat.isDirectory()) return { name: basename(path), path, exists: false, entries: [] }
    entries = await fsp.readdir(path, { withFileTypes: true })
  } catch {
    return { name: basename(path), path, exists: false, entries: [] }
  }
  const found: EditionEntry[] = []
  const folders: string[] = []
  for (const entry of entries) {
    if (entry.isFile()) {
      const kind = chapterKindOfFile(entry.name)
      if (kind) found.push({ name: entry.name, kind })
    } else if (entry.isDirectory() && !SKIPPED_FOLDER.test(entry.name)) {
      folders.push(entry.name)
    }
  }
  const withImages = await Promise.all(folders.map((name) => hasImages(join(path, name))))
  folders.forEach((name, i) => { if (withImages[i]) found.push({ name, kind: 'images' }) })
  return { name: basename(path), path, exists: true, entries: found }
}

/**
 * Read-only scan of a series folder: PDF files, archives and picture folders,
 * also inside folders for volumes and seasons, or the pictures of one chapter.
 * Configured edition folders are read too and their matching chapters become
 * variants. What cannot be opened is named in `skipped`. Never writes inside
 * any folder.
 */
/** Chapters together with their other versions from the edition folders the person named. */
export async function withEditions(chapters: ScannedChapter[], editions: EditionFolder[]): Promise<ScannedChapter[]> {
  const scans = await Promise.all(editions.map(async (edition) => ({ ...await scanEditionFolder(edition.path), name: edition.name })))
  return applyEditionVariants(chapters, scans.filter((scan) => scan.exists))
}

/** `novel`: the work is one, and in the library. Only its books are looked for: a comic beside them is another work. */
export async function scanFolder(path: string, editions: EditionFolder[] = [], novel = false): Promise<ScanResult> {
  const rootPath = resolve(path)
  const stat = await fsp.stat(rootPath)
  if (!stat.isDirectory()) throw new Error(`Not a folder: ${rootPath}`)
  const folderName = nameOfFolder(rootPath)
  const configured = normalizeEditionFolders(editions)
  const found = await readChapterFolder(rootPath)
  // An edition folder the person named lies inside the series: it is read below, under their name for it.
  const named = configured.map((edition) => resolve(edition.path).toLowerCase() + '\\')
  const entries = novel ? [] : found.entries.filter((entry) => !named.some((folder) => `${resolve(rootPath, entry.name).toLowerCase()}\\`.startsWith(folder)))

  // A folder of books is a novel. Beside comics, only books that are comics themselves belong to the series.
  const books = found.pictures || !found.books.length ? null
    : await scanBooks(rootPath, entries.length ? found.books.filter((name) => /\.epub$/i.test(name)) : found.books, folderName)
  if (books?.chapters.length && !entries.length) return withoutNotes({ ...books, skipped: [...(books.skipped ?? []), ...books.comics, ...found.unreadable], ...(found.picturesLeft ? { picturesLeft: found.picturesLeft } : {}) })
  if (books && !novel) {
    entries.push(...books.comics.map((name) => ({ name, kind: 'zip' as const })))
    found.unreadable.push(...books.problems.map((problem) => problem.file), ...new Set(books.chapters.map((chapter) => splitNovelFile(chapter.file)!.name)))
  }
  const chapters = found.pictures && !novel ? [ownPictures(rootPath)] : parseChapterEntries(entries, folderName)
  return {
    rootPath,
    folderName,
    chapters: await withEditions(chapters, configured),
    suggestedVolumeMap: knownVolumeMap(folderName),
    ...(found.unreadable.length ? { skipped: found.unreadable } : {}),
    ...(found.picturesLeft ? { picturesLeft: found.picturesLeft } : {})
  }
}

/** Only what a scan result is made of, and `skipped` only when there is something in it. */
function withoutNotes({ rootPath, folderName, chapters, suggestedVolumeMap, suggestedKind, skipped = [], picturesLeft }: ScanResult): ScanResult {
  return { rootPath, folderName, chapters, suggestedVolumeMap, suggestedKind, ...(skipped.length ? { skipped } : {}), ...(picturesLeft ? { picturesLeft } : {}) }
}

/** A folder that is one chapter: its pictures lie in it. A whole drive has no name. */
export function ownPictures(rootPath: string): ScannedChapter {
  const [chapter] = parseChapterEntries([{ name: basename(rootPath) || `Drive ${rootPath.charAt(0)}`, kind: 'images' }])
  return { ...chapter, absolutePath: rootPath }
}

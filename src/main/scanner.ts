import { promises as fsp, type Dirent } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { chapterKindOfFile, isPageName, parseChapterEntries } from '../shared/scan-rules'
import { applyEditionVariants, normalizeEditionFolders, type EditionEntry, type EditionScan } from '../shared/editions'
import { knownVolumeMap } from '../shared/known-series'
import type { EditionFolder, ScannedChapter, ScanResult } from '../shared/types'
import { readChapterFolder, SKIPPED_FOLDER } from './chapter-folder'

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
export async function scanFolder(path: string, editions: EditionFolder[] = []): Promise<ScanResult> {
  const rootPath = resolve(path)
  const stat = await fsp.stat(rootPath)
  if (!stat.isDirectory()) throw new Error(`Not a folder: ${rootPath}`)
  const folderName = basename(rootPath)
  const configured = normalizeEditionFolders(editions)
  const found = await readChapterFolder(rootPath)
  // An edition folder the person named lies inside the series: it is read below, under their name for it.
  const named = configured.map((edition) => resolve(edition.path).toLowerCase() + '\\')
  const entries = found.entries.filter((entry) => !named.some((folder) => `${resolve(rootPath, entry.name).toLowerCase()}\\`.startsWith(folder)))

  const editionScans: EditionScan[] = []
  if (configured.length) {
    const scans = await Promise.all(configured.map((edition) => scanEditionFolder(edition.path)))
    scans.forEach((scan, i) => {
      if (scan.exists) editionScans.push({ name: configured[i].name, path: scan.path, entries: scan.entries })
    })
  }

  const chapters = found.pictures ? [ownPictures(rootPath)] : parseChapterEntries(entries, folderName)
  return {
    rootPath,
    folderName,
    chapters: applyEditionVariants(chapters, editionScans),
    suggestedVolumeMap: knownVolumeMap(folderName),
    ...(found.unreadable.length ? { skipped: found.unreadable } : {})
  }
}

/** A folder that is one chapter: its pictures lie in it. */
function ownPictures(rootPath: string): ScannedChapter {
  const [chapter] = parseChapterEntries([{ name: basename(rootPath), kind: 'images' }])
  return { ...chapter, absolutePath: rootPath }
}

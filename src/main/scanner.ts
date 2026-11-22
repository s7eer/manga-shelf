import { promises as fsp } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { chapterKindOfFile, isPageName, parseChapterEntries, type ChapterEntry } from '../shared/scan-rules'
import { knownVolumeMap } from '../shared/known-series'
import type { ScanResult } from '../shared/types'

/** Folders that are never chapters (Windows system folders, macOS resource forks, hidden ones). */
const SKIPPED_FOLDER = /^(?:\$recycle\.bin|system volume information|__macosx|\..*)$/i

/** True when `folder` directly contains at least one page image. Unreadable folders count as empty. */
async function hasImages(folder: string): Promise<boolean> {
  try {
    const entries = await fsp.readdir(folder, { withFileTypes: true })
    return entries.some((entry) => entry.isFile() && isPageName(entry.name))
  } catch {
    return false
  }
}

/**
 * Read-only scan of a series folder. Chapters are PDF, CBZ and ZIP files, and
 * subfolders that contain images. Never writes inside the folder.
 */
export async function scanFolder(path: string): Promise<ScanResult> {
  const rootPath = resolve(path)
  const stat = await fsp.stat(rootPath)
  if (!stat.isDirectory()) throw new Error(`Not a folder: ${rootPath}`)
  const entries = await fsp.readdir(rootPath, { withFileTypes: true })
  const chapters: ChapterEntry[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const kind = chapterKindOfFile(entry.name)
    if (kind) chapters.push({ name: entry.name, kind })
  }
  const folders = entries.filter((entry) => entry.isDirectory() && !SKIPPED_FOLDER.test(entry.name)).map((entry) => entry.name)
  const withImages = await Promise.all(folders.map((name) => hasImages(join(rootPath, name))))
  folders.forEach((name, i) => { if (withImages[i]) chapters.push({ name, kind: 'images' }) })
  const folderName = basename(rootPath)
  return {
    rootPath,
    folderName,
    chapters: parseChapterEntries(chapters),
    suggestedVolumeMap: knownVolumeMap(folderName)
  }
}

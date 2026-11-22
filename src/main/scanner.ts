import { promises as fsp } from 'node:fs'
import { basename, resolve } from 'node:path'
import { parseChapterFiles } from '../shared/scan-rules'
import { knownVolumeMap } from '../shared/known-series'
import type { ScanResult } from '../shared/types'

/** Read-only scan of a folder's PDF files. Never writes inside the folder. */
export async function scanFolder(path: string): Promise<ScanResult> {
  const rootPath = resolve(path)
  const stat = await fsp.stat(rootPath)
  if (!stat.isDirectory()) throw new Error(`Not a folder: ${rootPath}`)
  const entries = await fsp.readdir(rootPath, { withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name)
  const folderName = basename(rootPath)
  return {
    rootPath,
    folderName,
    chapters: parseChapterFiles(files),
    suggestedVolumeMap: knownVolumeMap(folderName)
  }
}

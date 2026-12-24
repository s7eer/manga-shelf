import { asOneScan, filesOfWork, isLoose } from '../../../shared/loose-files'
import { isOfText } from '../../../shared/novel'
import type { EditionFolder, ScanResult, Series } from '../../../shared/types'

/**
 * A fresh look at a work on disk: at its folder, or, for a work made of single
 * files, at these files only. `movedTo` is the place the person shows when its
 * folder is not found.
 */
export async function scanWork(series: Series, editions: EditionFolder[] = series.editions ?? [], movedTo?: string): Promise<ScanResult> {
  if (!isLoose(series)) return window.mangaShelf.scanFolder(movedTo ?? series.rootPath, editions, isOfText(series))
  const scan = asOneScan(series, await window.mangaShelf.scanChosen(filesOfWork(series, movedTo), editions))
  if (!scan) throw new Error(movedTo ? 'These chapters are not in that folder.' : 'These files can’t be found. Check that the drive is connected.')
  return scan
}

/** Is this one of the folders the app watches for downloads? Files that were chosen one by one name a folder too, and that can be any. */
export const isDownloadFolder = async (folder: string): Promise<boolean> =>
  (await window.mangaShelf.getDownloadFolders()).some((entry) => entry.path.toLowerCase() === folder.toLowerCase())

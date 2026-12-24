import { asOneScan, filesOfWork, isLoose } from '../../../shared/loose-files'
import type { EditionFolder, ScanResult, Series } from '../../../shared/types'

/**
 * A fresh look at a work on disk: at its folder, or, for a work made of single
 * files, at these files only. `movedTo` is the place the person shows when its
 * folder is not found.
 */
export async function scanWork(series: Series, editions: EditionFolder[] = series.editions ?? [], movedTo?: string): Promise<ScanResult> {
  if (!isLoose(series)) return window.mangaShelf.scanFolder(movedTo ?? series.rootPath, editions)
  const scan = asOneScan(series, await window.mangaShelf.scanChosen(filesOfWork(series, movedTo), editions))
  if (!scan) throw new Error(movedTo ? 'These chapters are not in that folder.' : 'These files can’t be found. Check that the drive is connected.')
  return scan
}

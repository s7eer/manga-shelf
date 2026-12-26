import { chaptersIn } from '../../../shared/found-again'
import { asOneScan, filesOfWork, isLoose } from '../../../shared/loose-files'
import { NEARLY_ALL } from '../../../shared/moved-work'
import { isNovel } from '../../../shared/kinds'
import { isOfText } from '../../../shared/novel'
import { joinLooks, type WholeLook } from '../../../shared/more-folders'
import type { EditionFolder, ScanResult, Series } from '../../../shared/types'

/**
 * A fresh look at a work on disk: at its folder, or, for a work made of single
 * files, at these files only. `movedTo` is the place the person shows when its
 * folder is not found.
 */
export async function scanWork(series: Series, editions: EditionFolder[] = series.editions ?? [], movedTo?: string): Promise<ScanResult> {
  if (!isLoose(series)) return window.mangaShelf.scanFolder(movedTo ?? series.rootPath, editions, isOfText(series))
  const named = asOneScan(series, await window.mangaShelf.scanChosen(filesOfWork(series, movedTo), editions))
  const scan = movedTo ? await fullest(series, named, movedTo, editions) : named
  if (!scan) throw new Error(movedTo ? 'These chapters are not in that folder.' : 'These files can’t be found. Check that the drive is connected.')
  return scan
}

/** A fresh look at all of a work: also at the other folders that belong to it, and at them alone while its own is not there. */
export async function lookAtWork(series: Series, editions: EditionFolder[] = series.editions ?? []): Promise<WholeLook> {
  const others = isLoose(series) ? [] : series.folders ?? []
  const own = await scanWork(series, editions).catch((error) => { if (!others.length) throw error; return null })
  return joinLooks(series, own, await Promise.all(others.map((folder) => window.mangaShelf.scanFolder(folder, [], isOfText(series)).catch(() => null))))
}

/** Files that were moved can have other names now, or lie in a folder of their own: then that folder is looked through for the most of them. */
async function fullest(series: Series, named: ScanResult | null, folder: string, editions: EditionFolder[]): Promise<ScanResult | null> {
  const holds = (scan: ScanResult): number => chaptersIn(series, scan).there.size
  if (named && holds(named) >= series.chapters.length * NEARLY_ALL) return named
  const others = (await window.mangaShelf.scanChosen([folder], editions)).filter((scan) => scan.chapters.length && isNovel(series) === (scan.suggestedKind === 'novel'))
  return [...(named ? [named] : []), ...others].map((scan) => ({ scan, count: holds(scan) })).filter(({ count }) => count).sort((a, b) => b.count - a.count)[0]?.scan ?? null
}

/** Is this one of the folders the app watches for downloads? Files that were chosen one by one name a folder too, and that can be any. */
export const isDownloadFolder = async (folder: string): Promise<boolean> =>
  (await window.mangaShelf.getDownloadFolders()).some((entry) => entry.path.toLowerCase() === folder.toLowerCase())

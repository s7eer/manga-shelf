import { withMoreChapters } from './chapter-list'
import type { DownloadSource } from './download-folders'
import type { ScanResult, Series } from './types'

/**
 * Works made of single files: chosen one by one, or lying in a download folder
 * beside those of others. Their folder must never be read as if it were the
 * work, or the work takes in everything that lies in it.
 */
export const isLoose = (series: Pick<Series, 'downloadSource'>): boolean => series.downloadSource?.layout === 'flat'

/** What marks chosen files as such a work in the library. Undefined for a folder. */
export const looseSource = (scan: ScanResult): DownloadSource | undefined =>
  (scan.loose ? { folder: scan.rootPath, layout: 'flat', name: scan.folderName } : undefined)

/** The files and folders of such a work, each once; in `movedTo` when that is where they are now. */
export function filesOfWork(series: Pick<Series, 'chapters'>, movedTo?: string): string[] {
  const files = [...new Set(series.chapters.flatMap((chapter) => chapter.absolutePath ?? []))]
  return movedTo ? files.map((file) => `${movedTo.replace(/[\\/]+$/, '')}\\${file.split(/[\\/]/).pop()}`) : files
}

/** What was found of them, as one scan. Files of another name were added to the work later: they are found as works of their own. */
export function asOneScan(series: Series, found: ScanResult[]): ScanResult | null {
  const [first, ...others] = found.filter((scan) => scan.chapters.length)
  return first ? others.reduce((all, more) => withMoreChapters({ ...series, rootPath: all.rootPath, chapters: all.chapters }, more).scan, first) : null
}

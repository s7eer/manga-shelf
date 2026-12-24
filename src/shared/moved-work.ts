import { keepChapterKeys } from './chapter-list'
import { workKey } from './download-folders'
import { isLoose } from './loose-files'
import type { ScanResult, Series } from './types'
import { folderNameOf } from './variants'

/** What speaks against a folder that somebody shows for a work. */
export interface MoveDoubts {
  /** It is the folder of this other work in the library. */
  ofWork?: string
  /** Many chapters of the work are not in it. */
  found?: { there: number; of: number }
  /** It has this name, and neither the work nor its old folder is called like that. */
  called?: string
}

/** A few chapters are always missing: read ones that were deleted, a copy that is not done. */
const NEARLY_ALL = 0.9

const pathKey = (path: string): string => path.replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase()
const isAlike = (a: string, b: string): boolean => {
  const [one, two] = [workKey(a), workKey(b)]
  return !!one && !!two && (one.includes(two) || two.includes(one))
}

/**
 * Does the folder that was looked at (`scan`) hold this work? Null when nothing speaks against it. Files are called
 * "Chapter 1.cbz" in every second folder, so the names of the folders count as well, and the other works.
 */
export function moveDoubts(series: Series, scan: ScanResult, works: readonly Series[]): MoveDoubts | null {
  if (pathKey(scan.rootPath) === pathKey(series.rootPath)) return null
  const doubts: MoveDoubts = {}
  // What lies outside of its own folder does not move with it.
  const own = series.chapters.filter(({ absolutePath }) => !absolutePath || isLoose(series) || pathKey(absolutePath).startsWith(`${pathKey(series.rootPath)}\\`))
  const found = new Set(keepChapterKeys(own, scan.chapters, scan.rootPath).map(({ key }) => key))
  const there = own.filter(({ key }) => found.has(key)).length
  if (there < own.length * NEARLY_ALL) doubts.found = { there, of: own.length }
  if (!isLoose(series)) {
    const other = works.find((work) => work.id !== series.id && !work.web && !isLoose(work) && pathKey(work.rootPath) === pathKey(scan.rootPath))
    const name = folderNameOf(scan.rootPath)
    if (other) doubts.ofWork = other.title
    else if (![series.title, folderNameOf(series.rootPath), ...(series.aliases ?? [])].some((known) => isAlike(known, name))) doubts.called = name
  }
  return Object.keys(doubts).length ? doubts : null
}

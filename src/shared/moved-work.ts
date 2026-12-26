import { keepChapterKeys, pathKey } from './chapter-list'
import { workKey } from './download-folders'
import { isLoose, looseSource } from './loose-files'
import type { Chapter, ScanResult, Series } from './types'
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
export const NEARLY_ALL = 0.9

export const isAlike = (a: string, b: string): boolean => {
  const [one, two] = [workKey(a), workKey(b)]
  return !!one && !!two && (one.includes(two) || two.includes(one))
}
/** What of this path lies inside the folder; null when it lies elsewhere. */
const behind = (folder: string, path: string): string | null => {
  const [whole, start] = [path.replace(/[\\/]+/g, '\\'), `${pathKey(folder).replace(/\\$/, '')}\\`]
  return pathKey(path).startsWith(start) ? whole.slice(start.length) : null
}

/** Is this the folder, or something in it? */
export const liesIn = (folder: string, path: string): boolean => behind(folder, path) !== null || pathKey(path) === pathKey(folder)

/** The chapters that go with the folder of a work. When all of it lies elsewhere, that is the work. */
export function ownChapters(series: Pick<Series, 'rootPath' | 'chapters' | 'downloadSource'>): Chapter[] {
  if (isLoose(series)) return series.chapters
  const own = series.chapters.filter(({ absolutePath }) => !absolutePath || liesIn(series.rootPath, absolutePath))
  return own.length ? own : series.chapters
}

/**
 * Does the folder that was looked at (`scan`) hold this work? Null when nothing speaks against it. Files are called
 * "Chapter 1.cbz" in every second folder, so the names of the folders count as well, and the other works.
 */
export function moveDoubts(series: Series, scan: ScanResult, works: readonly Series[]): MoveDoubts | null {
  if (pathKey(scan.rootPath) === pathKey(series.rootPath)) return null
  const doubts: MoveDoubts = {}
  // What lies outside of its own folder does not move with it.
  const own = ownChapters(series)
  const found = new Set(keepChapterKeys(own, scan.chapters, scan.rootPath).map(({ key }) => key))
  const there = own.filter(({ key }) => found.has(key)).length
  if (there < own.length * NEARLY_ALL) doubts.found = { there, of: own.length }
  // Single files are looked for by name. When others were found instead, it counts like with a folder what those are called.
  const files = new Set(scan.chapters.map(({ file }) => file.toLowerCase()))
  if (!isLoose(series) || !own.some(({ file }) => files.has(file.toLowerCase()))) {
    const other = scan.loose ? undefined : works.find((work) => work.id !== series.id && !work.web && !isLoose(work) && pathKey(work.rootPath) === pathKey(scan.rootPath))
    const name = scan.loose ? scan.folderName : folderNameOf(scan.rootPath)
    const names = [series.title, isLoose(series) ? series.downloadSource!.name : folderNameOf(series.rootPath), ...(series.aliases ?? [])]
    if (other) doubts.ofWork = other.title
    else if (!names.some((known) => isAlike(known, name))) doubts.called = name
  }
  return Object.keys(doubts).length ? doubts : null
}

/** Where a work lies, and what it goes by there, when `scan` is what holds it now. */
export function placedAt(series: Series, scan: ScanResult): Pick<Series, 'rootPath' | 'downloadSource' | 'editions'> {
  const { rootPath } = scan
  const source = series.downloadSource
  // Chosen files keep the name they go by. In a folder of its own the folder is the work; one that has left its download folder no longer goes with that.
  const downloadSource = scan.loose ? (isLoose(series) ? { ...source!, folder: rootPath } : looseSource(scan))
    : source && !isLoose(series) && behind(source.folder, rootPath) !== null ? source : undefined
  const editions = series.editions?.map((edition) => {
    const inner = behind(series.rootPath, edition.path)
    return inner === null || isLoose(series) ? edition : { ...edition, path: `${rootPath.replace(/[\\/]+$/, '')}\\${inner}` }
  })
  return { rootPath, downloadSource, ...(editions ? { editions } : {}) }
}

/** Where the work may lie in a folder that somebody shows for it: in one of the same name, with what was around it or without, or in one called like the work. */
export function placesInside(series: Pick<Series, 'rootPath' | 'title'>, folder: string): string[] {
  const parts = series.rootPath.split(/[\\/]+/).filter(Boolean)
  const names = [1, 2, 3].filter((count) => count < parts.length).map((count) => parts.slice(-count).join('\\'))
  return [...new Set([...names, series.title])].map((name) => `${folder.replace(/[\\/]+$/, '')}\\${name}`)
}

/**
 * Where another work may lie now, when this one went from the folder `old` to `now`: as far from it as before, the
 * folder both lay in first, and at last a folder of its name beside the new one.
 */
export function otherPlaces(rootPath: string, old: string, now: string): string[] {
  const parts = (path: string): string[] => path.replace(/[\\/]+/g, '\\').replace(/^\\(?=[^\\])/, '\\\\').replace(/\\$/, '').split('\\')
  const [from, to] = [parts(old), parts(now)]
  let alike = 0
  while (alike < Math.min(from.length, to.length) - 1 && from[from.length - 1 - alike].toLowerCase() === to[to.length - 1 - alike].toLowerCase()) alike++
  const places: string[] = []
  for (let up = 1; up <= Math.max(1, alike); up++) {
    const inner = behind(from.slice(0, -up).join('\\'), rootPath)
    if (inner) places.push([...to.slice(0, -up), inner].join('\\'))
  }
  places.push([...to.slice(0, -1), folderNameOf(rootPath)].join('\\'))
  const seen = new Set([pathKey(rootPath)])
  return places.filter((path) => !seen.has(pathKey(path)) && seen.add(pathKey(path)))
}

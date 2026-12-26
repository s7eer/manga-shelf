/**
 * A work whose chapters lie in more than one folder: the first disk was full, or somebody else's copy goes on where the
 * own one ends. The folder that was added to it is remembered (`Series.folders`), so that it is looked at like the first
 * one, stands in the settings of the work, and can be taken out there again.
 *
 * Chapters from there carry their whole path. Those that a downloader puts into its folder, or that were chosen one by
 * one, do so as well, but nobody looks for more beside them.
 */
import { pathKey, pathOfChapter, withMoreChapters } from './chapter-list'
import { isNovel } from './kinds'
import { isLoose } from './loose-files'
import { liesIn, placedAt } from './moved-work'
import type { Chapter, ScanResult, Series } from './types'
import { folderNameOf } from './variants'

/** More than this is a mistake, and slows every look at the work. */
export const MOST_FOLDERS = 20

type Parted = Pick<Series, 'rootPath' | 'chapters' | 'folders'>

const filesOf = (chapter: Chapter): Pick<Chapter, 'file' | 'kind' | 'absolutePath'>[] => [chapter, ...chapter.variants]
const isIn = (folder: string) => ({ absolutePath }: Pick<Chapter, 'absolutePath'>): boolean => !!absolutePath && liesIn(folder, absolutePath)

/** The part of a work that lies in one of its other folders, as if that were all of it. */
export function partIn(series: Parted, folder: string): Pick<Series, 'rootPath' | 'chapters'> {
  return { rootPath: folder, chapters: series.chapters.flatMap((chapter) => filesOf(chapter).filter(isIn(folder)).map((file): Chapter => ({ key: chapter.key, number: chapter.number, label: chapter.label, variants: [], ...file }))) }
}

const looked = (rootPath: string, chapters: Chapter[]): ScanResult => ({ rootPath, folderName: folderNameOf(rootPath), chapters, suggestedVolumeMap: null })
/** Does this chapter lie in the folder of the work itself? */
const isOwn = ({ rootPath }: Parted) => ({ absolutePath }: Pick<Chapter, 'absolutePath'>): boolean => !absolutePath || liesIn(rootPath, absolutePath)

/**
 * The work with its folders as they matter: one in its own is looked at anyway, and one in which nothing of it lies any
 * more is forgotten. When its own is that one, because everything was moved over to another, the other is its own now.
 */
export function inOrder(series: Series): Series {
  const { folders = [], ...rest } = series
  const others = folders.filter((path, index) => !liesIn(series.rootPath, path)
    && folders.findIndex((other) => pathKey(other) === pathKey(path)) === index && series.chapters.some((chapter) => filesOf(chapter).some(isIn(path))))
  const next = isLoose(series) || series.chapters.some(isOwn(series)) ? undefined : others.find((path) => series.chapters.some(isIn(path)))
  if (next) return inOrder({ ...rest, ...placedAt(series, looked(next, [])), folders: others })
  return others.length ? { ...rest, folders: others.slice(0, MOST_FOLDERS) } : rest
}

/** The work with one more folder. */
export const withFolder = (series: Series, folder: string): Series => inOrder({ ...series, folders: [...(series.folders ?? []), folder] })

/** The work without one of its other folders: the chapters and extra versions that lie there leave it. */
export function withoutFolder(series: Series, folder: string): Series {
  const others = (series.folders ?? []).filter((path) => pathKey(path) !== pathKey(folder))
  const chapters = series.chapters.filter((chapter) => !isIn(folder)(chapter))
    .map((chapter) => (chapter.variants.some(isIn(folder)) ? { ...chapter, variants: chapter.variants.filter((variant) => !isIn(folder)(variant)) } : chapter))
  const { folders: _before, ...rest } = series
  return { ...rest, chapters, ...(others.length ? { folders: others } : {}) }
}

export interface WholeLook {
  scan: ScanResult
  /** Chapters that lay in one of the other folders and are not there any more. */
  lost: ReadonlySet<string>
  /** Its own folder is not there, or empty all of a sudden, and only the others were looked at. */
  stillMissing: boolean
}

/**
 * A look at the work's own folder together with those at its others, as one. One that is not there (null), or that is
 * empty all of a sudden, says nothing about its chapters: they stay.
 */
export function joinLooks(series: Series, found: ScanResult | null, others: readonly (ScanResult | null)[]): WholeLook {
  const before = series.chapters.filter(isOwn(series))
  const stillMissing = others.length > 0 && !found?.chapters.length && before.length > 0
  const own = found && !stillMissing ? found : { ...looked(series.rootPath, before), ...(isNovel(series) ? { suggestedKind: 'novel' as const } : {}) }
  let scan = own
  const lost = new Set<string>()
  for (const other of others) {
    if (!other?.chapters.length) continue
    scan = { ...own, chapters: withMoreChapters({ title: series.title, rootPath: own.rootPath, chapters: scan.chapters as Chapter[] }, other).scan.chapters }
    const there = new Set(other.chapters.flatMap((chapter) => [chapter, ...chapter.variants]).map((file) => pathKey(pathOfChapter(other.rootPath, file))))
    for (const chapter of series.chapters) if (isIn(other.rootPath)(chapter) && !there.has(pathKey(pathOfChapter(series.rootPath, chapter)))) lost.add(chapter.key)
  }
  return { scan, lost, stillMissing }
}

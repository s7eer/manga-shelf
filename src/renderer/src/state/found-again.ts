/**
 * What is being added can be a work of the library whose files were moved (shared/found-again.ts). Here the disk is
 * asked, and the work is put where it is now: with its place, its marks and its covers, and with an Undo.
 */
import { apart, shortPath } from '../../../shared/apart'
import { pathKey, pathOfChapter, withMoreChapters } from '../../../shared/chapter-list'
import type { DownloadSource } from '../../../shared/download-folders'
import { findAgain, lostOf, pathsOfWork, worksLike, type FoundAgain, type LostFiles } from '../../../shared/found-again'
import { withFolder } from '../../../shared/more-folders'
import { inReadingOrder } from '../../../shared/scan-rules'
import type { ScanResult, Series } from '../../../shared/types'
import { plural } from '../components/common'
import { showNotice, type NoticeAction } from '../components/Notices'
import type { LibraryActions } from './library'
import { requestOpenSeries } from './open-series'

/** Of these works, what their files are up to. Works that are read on a site have none. `inHaste`: somebody waits for the answer. */
export async function lostFilesOf(works: readonly Series[], inHaste = false): Promise<Map<string, LostFiles>> {
  const asked = works.map((series) => ({ series, paths: pathsOfWork(series).map(({ path }) => path) })).filter(({ paths }) => paths.length)
  if (!asked.length) return new Map()
  const states = await window.mangaShelf.fileStates(asked.flatMap(({ paths }) => paths), inHaste).catch((error) => {
    // Without an answer nothing is said to be gone: then all is as if nobody had asked.
    console.error('Looking for the files of the library failed', error)
    return []
  })
  let at = 0
  return new Map(asked.map(({ series, paths }) => [series.id, lostOf(series, states.slice(at, at += paths.length))]))
}

export interface Again extends FoundAgain {
  lost: LostFiles
}

/** Which of these scans are works of the library that have lost their files. */
export async function findOnDisk(scans: readonly ScanResult[], works: readonly Series[], inHaste = false): Promise<Map<ScanResult, Again>> {
  const like = worksLike(scans, works)
  const lost = await lostFilesOf(like, inHaste)
  return new Map([...findAgain(scans, like, lost)].map(([scan, again]) => [scan, { ...again, lost: lost.get(again.series.id)! }]))
}

/** What of the library changes a work that was found. */
export type Doing = Pick<LibraryActions, 'changeSeries' | 'relocateSeries' | 'rescanSeries' | 'seriesById' | 'updateSeries'>

export interface Joined {
  added: number
  editions: number
  replaced: number
  undo(): void
}

/** Puts more files into a work. Where its own file is gone the new one takes its place, otherwise it is an extra version. */
export function joinFiles(actions: Doing, id: string, more: ScanResult, lost?: LostFiles): Joined | null {
  const series = actions.seriesById(id)
  if (!series) return null
  const { scan, ...counts } = withMoreChapters(series, more, lost?.paths)
  // Its own folder stays gone, unless all that lay there lies here now.
  const stillMissing = lost?.all && scan.chapters.some((chapter) => lost.paths.has(pathKey(pathOfChapter(scan.rootPath, chapter))))
  actions.rescanSeries(id, scan, { lost: lost?.keys, changed: counts.replaced ? 'all' : undefined, stillMissing })
  // A folder goes on being filled; of files that were chosen one by one only these belong to the work.
  if (!more.loose) actions.changeSeries(id, (now) => withFolder(now, more.rootPath))
  const after = new Set(actions.seriesById(id)?.chapters.map((chapter) => chapter.key))
  return {
    ...counts,
    undo: () => {
      // What came in from elsewhere since then stays.
      const since = actions.seriesById(id)?.chapters.filter((chapter) => !after.has(chapter.key)) ?? []
      const { rootPath, downloadSource, editions, folders, away, volumeMap, customCovers, awayCovers } = series
      actions.updateSeries(id, { chapters: inReadingOrder([...series.chapters, ...since], series.title), rootPath, downloadSource, editions, folders, away, volumeMap, customCovers, awayCovers })
    }
  }
}

/** A work that is read from another place now, or some chapters of it. */
export interface Moved {
  id: string
  title: string
  place: string
  chapters?: number
  undo(): void
}

/** The work is read from where its files were found (`source`: in this download folder). Says so with `tellMoved`. */
export function takeAgain(actions: Doing, scan: ScanResult, { series, whole, lost }: Again, source?: DownloadSource): Moved {
  const moved = { id: series.id, title: series.title, place: scan.rootPath }
  if (whole) return { ...moved, undo: actions.relocateSeries(series.id, scan, { lost: lost.keys, source }) }
  const joined = joinFiles(actions, series.id, scan, lost)
  return { ...moved, chapters: joined ? joined.replaced + joined.added : 0, undo: () => joined?.undo() }
}

/** The folder all of these lie in; null when they only share a drive. */
function folderAround(places: readonly string[]): string | null {
  const [first, ...others] = places.map((place) => place.split('\\').slice(0, -1))
  let shared = first.length
  for (const parts of others) while (first.slice(0, shared).some((part, index) => part.toLowerCase() !== parts[index]?.toLowerCase())) shared--
  return shared > 1 ? first.slice(0, shared).join('\\') : null
}

/** Says where works are read from now, in one notice for all of them. `beside`: they came along with one that was spoken of just before. */
export function tellMoved(moved: readonly Moved[], beside = false): void {
  if (!moved.length) return
  const undo: NoticeAction = { label: 'Undo', run: () => { for (const one of [...moved].reverse()) one.undo() } }
  if (moved.length === 1) {
    const [{ id, title, place, chapters }] = moved
    const what = chapters === undefined ? `“${apart(title)}” is` : `${plural(chapters, 'chapter')} of “${apart(title)}” ${chapters === 1 ? 'is' : 'are'}`
    showNotice(`${what} read from ${shortPath(place)} now.`, [undo, { label: 'Open', run: () => requestOpenSeries(id) }])
    return
  }
  const folder = folderAround(moved.map(({ place }) => place))
  showNotice(`${moved.length} ${beside ? 'more ' : ''}series are read from ${folder ? shortPath(folder) : 'their new folders'} now.`, [undo])
}

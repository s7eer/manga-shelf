/**
 * Works whose files are not where the library knows them, found again among files that are being added.
 *
 * Somebody moves a manga, buys a larger drive or renames a folder, and then adds it as they did the first time. These
 * files are the work itself, with its place and its marks: no second work, and no extra version of files that are gone.
 * "Chapter 1.cbz" lies in every second folder, so the chapters alone say nothing: the name has to be the same as well.
 * Which files are gone is asked on the disk (main/files-gone.ts); the rules are here.
 */
import { keepChapterKeys, pathOfChapter, pathKey } from './chapter-list'
import { readChapterName } from './chapter-name'
import { workKey } from './download-folders'
import { isEditionName } from './editions'
import { isNovel } from './kinds'
import { isLoose } from './loose-files'
import { splitNovelFile } from './novel'
import { isAlike, NEARLY_ALL, ownChapters } from './moved-work'
import { isSameAs, knowBook, type KnownBook } from './same-book'
import type { Chapter, ScanResult, Series } from './types'
import { folderNameOf } from './variants'

/** Of a file: it is there, it is gone, or it is away with its whole drive, perhaps only unplugged. */
export type FileState = 'there' | 'gone' | 'away'

export interface LostFiles {
  /** None of its own chapters is where it was. */
  all: boolean
  /** The drive they lie on is not connected: perhaps nothing was moved at all. */
  unplugged: boolean
  /** The chapters whose file is not there. */
  keys: ReadonlySet<string>
  /** Every file that is not there, those of extra versions too (as `pathKey` writes them). */
  paths: ReadonlySet<string>
}

export const NOTHING_LOST: LostFiles = { all: false, unplugged: false, keys: new Set(), paths: new Set() }

/** The chapters of a work, with those whose file has left its folder already: they may turn up elsewhere. */
const everOf = ({ chapters, away = [] }: Series): Chapter[] => [...chapters, ...away]

/** The files of a work, with the chapter each belongs to: what the disk is asked about. */
export function pathsOfWork(series: Series): { key: string; path: string; extra?: true }[] {
  if (series.web) return []
  return everOf(series).flatMap((chapter) => [
    { key: chapter.key, path: pathOfChapter(series.rootPath, chapter) },
    ...chapter.variants.map((variant) => ({ key: chapter.key, path: pathOfChapter(series.rootPath, variant), extra: true as const }))
  ])
}

/** What the answers mean for the work; they stand in the order of `pathsOfWork`. */
export function lostOf(series: Series, states: readonly FileState[]): LostFiles {
  const files = pathsOfWork(series).map((file, index) => ({ ...file, state: states[index] ?? 'there' })).filter(({ state }) => state !== 'there')
  const keys = new Set(files.flatMap(({ key, extra }) => (extra ? [] : [key])))
  const own = ownChapters(series)
  return {
    all: own.length > 0 && own.every(({ key }) => keys.has(key)),
    unplugged: files.some(({ state }) => state === 'away'),
    keys, paths: new Set(files.map(({ path }) => pathKey(path)))
  }
}

export interface FoundAgain {
  series: Series
  /** The work lies there now. Otherwise only some of its chapters do, in place of files that are gone. */
  whole: boolean
}

/** Does a name say which work it is? "Volume 2" and "Arabic" need the folder around them. */
const speaks = (name: string): boolean => !isEditionName(name) && (readChapterName(name).title !== '' || /^\d{1,4}$/.test(name))
const around = (path: string): string => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '')

/** What each book of a novel is known by. */
function booksOf(chapters: readonly { file: string; label: string }[]): KnownBook[] {
  const books = new Map<string, { file: string; label: string }[]>()
  for (const chapter of chapters) {
    const name = splitNovelFile(chapter.file)?.name ?? chapter.file
    const known = books.get(name)
    if (known) known.push(chapter)
    else books.set(name, [chapter])
  }
  return [...books.values()].map(knowBook)
}

/** Works by what they are called, so that hundreds of folders are compared with thousands of works at once. */
class Names {
  private readonly works = new Map<string, Set<Series>>()
  private readonly novels: { series: Series; books: KnownBook[] }[] = []

  constructor(works: readonly Series[]) {
    for (const series of works) {
      if (series.web) continue
      if (isNovel(series)) this.novels.push({ series, books: booksOf(everOf(series)) })
      for (const name of [series.title, ...(series.aliases ?? [])]) this.note(`name ${workKey(name)}`, series)
      this.note(`folder ${folderNameOf(series.rootPath).toLowerCase()}`, series)
      this.note(`around ${pathKey(around(series.rootPath))}`, series)
    }
  }

  private note(id: string, series: Series): void {
    const known = this.works.get(id)
    if (known) known.add(series)
    else this.works.set(id, new Set([series]))
  }

  /** The works a scan may be, and how surely by its name: 3 its folder is called the same, 2 the work is, 1 it was renamed where it lies. */
  like(scan: ScanResult): Map<Series, number> {
    const found = new Map<Series, number>()
    const novel = scan.suggestedKind === 'novel'
    const add = (id: string, sure: number, test: (series: Series) => boolean = () => true): void => {
      for (const series of this.works.get(id) ?? []) if (!found.has(series) && isNovel(series) === novel && test(series)) found.set(series, sure)
    }
    const folder = folderNameOf(scan.rootPath)
    const name = workKey(scan.folderName)
    if (!scan.loose) add(`folder ${folder.toLowerCase()}`, 3, (series) => speaks(folder) || folderNameOf(around(series.rootPath)).toLowerCase() === folderNameOf(around(scan.rootPath)).toLowerCase())
    if (name) add(`name ${name}`, 2)
    // A novel is known by the names of its chapters, whatever its file is called now.
    if (novel) {
      const books = booksOf(scan.chapters)
      for (const { series, books: own } of this.novels) if (!found.has(series) && own.some((one) => books.some((other) => isSameAs(one, other)))) found.set(series, 2)
    }
    if (!scan.loose) add(`around ${pathKey(around(scan.rootPath))}`, 1, (series) => pathKey(series.rootPath) !== pathKey(scan.rootPath) && [series.title, folderNameOf(series.rootPath)].some((known) => isAlike(known, folder)))
    return found
  }
}

/** The works these scans may be, by their names: only their files have to be looked for on the disk. */
export function worksLike(scans: readonly ScanResult[], works: readonly Series[]): Series[] {
  const names = new Names(works)
  return [...new Set(scans.flatMap((scan) => [...names.like(scan).keys()]))]
}

/** Which chapters of a work a scan holds, by their files or their numbers; `own`: those that go with its folder. */
export function chaptersIn(series: Series, scan: ScanResult): { own: string[]; there: Set<string> } {
  const known = everOf(series)
  const found = new Set(keepChapterKeys(known, scan.chapters, scan.rootPath).map(({ key }) => key))
  return { own: ownChapters(series).map(({ key }) => key), there: new Set(known.flatMap(({ key }) => (found.has(key) ? [key] : []))) }
}

/** Is this scan the work, whose files are lost? Null when it is not. */
function judge(series: Series, scan: ScanResult, lost: LostFiles, sure: number): (FoundAgain & { share: number }) | null {
  // Its own folder with other files in it was not moved: a look at that folder says what they are.
  if (!lost.keys.size || (!scan.loose && !isLoose(series) && pathKey(scan.rootPath) === pathKey(series.rootPath))) return null
  const { own, there } = chaptersIn(series, scan)
  if (!there.size) return null
  const share = own.filter((key) => there.has(key)).length / own.length
  const gone = own.filter((key) => lost.keys.has(key))
  // One file can be left behind: the chapter that was open while its folder was moved.
  const moved = share >= NEARLY_ALL && gone.length >= own.length * NEARLY_ALL && own.every((key) => lost.keys.has(key) || there.has(key))
  // Its folder was only renamed: then hardly more lies in it than before. A sequel is called alike too, and begins at chapter 1 as well.
  if (sure === 1) return moved && !lost.unplugged && scan.chapters.length - there.size <= Math.max(3, own.length * (1 - NEARLY_ALL)) ? { series, whole: true, share } : null
  if (moved || (share > 0 && lost.all && !lost.unplugged)) return { series, whole: true, share }
  return [...there].every((key) => lost.keys.has(key)) ? { series, whole: false, share } : null
}

/** The same for a scan that is known to belong to this work. */
export const isAgain = (series: Series, scan: ScanResult, lost: LostFiles): FoundAgain | null => judge(series, scan, lost, 3)

/** Which of these scans are works of the library that have lost their files. `lost` knows those that were asked about. Each work is found once. */
export function findAgain(scans: readonly ScanResult[], works: readonly Series[], lost: ReadonlyMap<string, LostFiles>): Map<ScanResult, FoundAgain> {
  const names = new Names(works.filter((series) => lost.get(series.id)?.keys.size))
  const pairs = scans.flatMap((scan) => [...names.like(scan)].flatMap(([series, sure]) => {
    const again = judge(series, scan, lost.get(series.id)!, sure)
    return again ? [{ scan, sure, ...again }] : []
  })).sort((a, b) => Number(b.whole) - Number(a.whole) || b.sure - a.sure || b.share - a.share)
  const found = new Map<ScanResult, FoundAgain>()
  const taken = new Set<string>()
  for (const { scan, series, whole } of pairs) {
    if (found.has(scan) || taken.has(series.id)) continue
    found.set(scan, { series, whole })
    taken.add(series.id)
  }
  return found
}

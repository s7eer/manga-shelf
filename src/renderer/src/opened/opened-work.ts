/** Works that are open without being in the library: made of what was given to the program, and changed by reading. No React. */
import { keepChapterKeys } from '../../../shared/chapter-list'
import { looseSource } from '../../../shared/loose-files'
import { chaptersIn, noteOf, openedId, openedKey, recall, startAmong, type FoundFile, type GivenChapters, type GivenWork, type OpenedPlace, type OpenedWork } from '../../../shared/opened'
import type { NextUp } from '../../../shared/next-up'
import { pairFacts } from '../../../shared/page-facts'
import type { Chapter, Progress, ScannedChapter, Series } from '../../../shared/types'

/** The volumes of a work that is known count its chapters from the first one, and of single files that one is seldom there. */
const volumesOf = ({ loose, suggestedKind, suggestedVolumeMap }: GivenWork['scan']): number[] | null => (loose && suggestedKind !== 'novel' ? null : suggestedVolumeMap)

const seriesOf = ({ scan }: GivenWork, chapters: Chapter[]): Series => ({
  id: openedId(scan), title: scan.folderName, rootPath: scan.rootPath, volumeMap: volumesOf(scan), spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: Date.now(),
  ...(looseSource(scan) ? { downloadSource: looseSource(scan) } : {}), ...(scan.suggestedKind ? { workKind: { kind: scan.suggestedKind, from: 'file' as const } } : {})
})

const about = ({ around, alone }: GivenWork): Pick<OpenedWork, 'around' | 'alone'> => ({ around, ...(alone ? { alone } : {}) })

export const toOpened = (given: GivenWork): OpenedWork => ({ ...recall(seriesOf(given, given.scan.chapters as Chapter[]), given.places), ...about(given) })

/** More files of a work arrived while it is open: they stand among its chapters, and those that are there stay what they are. */
export function grown(work: OpenedWork, given: GivenWork): OpenedWork {
  const old = new Map(work.series.chapters.map((chapter) => [chapter.key, chapter]))
  const chapters = keepChapterKeys(work.series.chapters, given.scan.chapters, given.scan.rootPath).map((chapter: ScannedChapter): Chapter => {
    const oldChapter = old.get(chapter.key)
    const { pageCount, widePages, ...known } = oldChapter ?? {}
    const variants = chapter.variants.map((variant) => {
      const saved = oldChapter?.variants.find((entry) => entry.name === variant.name && entry.file === variant.file)
      return saved
        ? { ...variant, ...(saved.pageCount ? { pageCount: saved.pageCount } : {}), ...(saved.widePages ? { widePages: saved.widePages } : {}), ...pairFacts(saved) }
        : variant
    })
    return { ...chapter, ...(pageCount ? { pageCount } : {}), ...(widePages ? { widePages } : {}), ...pairFacts(known), variants }
  })
  const { view, readingDirection, spreadOffset, workKind } = work.series
  const next = recall(seriesOf(given, chapters), given.places)
  // It keeps its name: the first file alone may have been called by itself, and all of them by their folder.
  const { id, title, downloadSource } = work.series
  return {
    ...next, ...about(given), ...(work.progress ? { progress: work.progress } : {}),
    series: { ...next.series, id, title, ...(downloadSource ? { downloadSource } : {}), view, readingDirection, spreadOffset, ...(workKind ? { workKind } : {}) }
  }
}

/** The chapters that were given, in reading order. Of a folder that is all of them. */
export function givenChapters(work: Pick<Series, 'chapters' | 'rootPath'>, given: readonly string[]): GivenChapters {
  const own = chaptersIn(work, new Set(given.map(openedKey)))
  return own.size ? own : new Map(work.chapters.map(({ key }) => [key, undefined]))
}

/** Where the reader opens for what was given. Only that counts: a chapter beside it may have been read later. */
export function startOf({ series, files }: Pick<OpenedWork, 'series' | 'files'>, { given, page }: Pick<GivenWork, 'given' | 'page'>): NextUp | null {
  const those = givenChapters(series, given)
  const keys = new Set(those.keys())
  const own = recall({ ...series, chapters: series.chapters.filter(({ key }) => keys.has(key)) }, [...files.values()])
  const start = startAmong(own.series, keys, own.progress, own.read)
  if (!start) return null
  const edition = those.get(start.chapter.key)
  // Whoever opens a picture wants to see that one.
  return { ...start, ...(edition === undefined ? {} : { variant: edition }), ...(page ? { page, share: undefined, step: 'resume' as const } : {}) }
}

/** Where the reader opens for files of the library. What was read of them before they came there counts until they are read there. */
export function startInLibrary({ series, chapters }: FoundFile, places: readonly OpenedPlace[], place: Progress | undefined, read: readonly string[]): NextUp | null {
  const keys = new Set(chapters.keys())
  const before = recall({ ...series, chapters: series.chapters.filter(({ key }) => keys.has(key) && !read.includes(key)) }, places)
  return startAmong(series, keys, place && keys.has(place.chapterKey) ? place : before.progress, [...read, ...before.read])
}

/** The place of an opened work is where it was opened, until somebody reads on. */
export function openedAt(work: OpenedWork, { chapter, page, share, variant, step }: NextUp): OpenedWork {
  const { progress: _before, ...rest } = work
  return step === 'resume' ? { ...rest, progress: { chapterKey: chapter.key, page, ...(share ? { share } : {}), variant, updatedAt: Date.now() } } : rest
}

/** Something was read or changed: the work after it, and what is to be remembered of the file it happened in. */
export function changed(work: OpenedWork, chapterKey: string | undefined, change: (work: OpenedWork) => OpenedWork, now = Date.now()): { work: OpenedWork; note: OpenedPlace | null } {
  const next = change(work)
  const note = next === work || !chapterKey ? null : noteOf(next, chapterKey, now)
  return { work: note ? { ...next, files: new Map(next.files).set(openedKey(note.path), note) } : next, note }
}

/** The work that is open already and has one of these files. */
export const openWith = (works: Iterable<OpenedWork>, files: readonly string[]): OpenedWork | undefined => {
  const wanted = new Set(files.map(openedKey))
  return [...works].find(({ series }) => (!series.downloadSource && wanted.has(openedKey(series.rootPath))) || chaptersIn(series, wanted).size > 0)
}

/** What it is called in a list: "Naruto · Chapter 700", or only its title where the chapter says the same. */
export function givenName({ scan, given }: Pick<GivenWork, 'scan' | 'given'>): string[] {
  const [first] = givenChapters(scan as Pick<Series, 'chapters' | 'rootPath'>, given).keys()
  const label = scan.chapters.find(({ key }) => key === first)?.label
  return scan.suggestedKind === 'novel' || !scan.loose || !label || label === scan.folderName ? [scan.folderName] : [scan.folderName, label]
}

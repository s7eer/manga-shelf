/**
 * Files and folders that are given to the program from outside, by the Explorer or a second start (docs/opening-files.md).
 * They are read without being in the library. What is remembered of them belongs to the file, however it was opened:
 * alone, together with others, or with its folder.
 */
import { readKnownKind } from './kinds'
import { nextUp, type NextUp } from './next-up'
import { splitNovelFile } from './novel'
import { pairFacts } from './page-facts'
import { readTurned } from './turned-pages'
import type { Bookmark, Chapter, Library, Progress, ScanResult, Series } from './types'
import { variantSourcePath } from './variants'
import { readWorkView } from './work-view'

/** How the work was shown, as far as that was chosen while reading. */
export type OpenedLook = Partial<Pick<Series, 'view' | 'readingDirection' | 'spreadOffset' | 'workKind'>>

export interface OpenedMark {
  /** As in OpenedPlace. */
  chapter: string
  page: number
  share?: number
}

/** What is remembered of one file. */
export interface OpenedPlace {
  /** The file, or the folder whose pictures are the chapter. */
  path: string
  /** Its size: one day another file may be called like it. Absent for a folder, and while nobody has looked. */
  size?: number
  /** When it was read last (ms). */
  at: number
  /** The chapter inside a book; empty when the file is the chapter. */
  chapter: string
  page: number
  share?: number
  /** The edition that was open, where a folder has several of one chapter. */
  variant?: string
  /** How many pages that chapter has, once they were counted, where somebody shifted their pairs, and which are turned (PageFacts). */
  pages?: number
  pairedFrom?: number[]
  turned?: string
  /** The chapters that were read to their end, named like `chapter`. */
  read: string[]
  bookmarks: OpenedMark[]
  look: OpenedLook
}

/** The folder a file lies in: one of its own, one for everything (Downloads), or one that Windows empties. */
export type Surroundings = 'own' | 'everything' | 'temporary'

/** One work among the things that were given. */
export interface GivenWork {
  scan: ScanResult
  /** Which of its files were given; its folder, when that was. The other chapters lie beside them. */
  given: string[]
  /** The page of the picture that was given. */
  page?: number
  around: Surroundings
  /** Its folder holds nothing else. */
  alone?: true
  places: OpenedPlace[]
}

export interface OpenProblem {
  name: string
  message: string
}

/** What was given to the program at one time: by one start, or by several that Windows made for one press. */
export interface GivenFiles {
  id: number
  works: GivenWork[]
  /** Folders with several works in them: nobody has said which one to read. */
  shelves: string[]
  /** Finished translations (translation-file.ts): the window finds the chapters they belong to. */
  translations: string[]
  problems: OpenProblem[]
}

export interface OpenedApi {
  /** The name of what was given and not taken yet, or null. Answered at once: the window asks before it draws anything. */
  givenName(): string | null
  /** What was given since the last time; null when that is nothing. */
  takeGiven(): Promise<GivenFiles | null>
  /** Something was given while the window is open. */
  onGiven(listener: () => void): () => void
  /** Look at what was given last once more: a drive is connected now. onGiven tells. */
  lookAgain(): Promise<void>
  rememberOpened(place: OpenedPlace): void
}

const ONLY_OPENED = 'opened:'
/** The same files of one folder are one work, however often and with whatever others they are opened. */
export const openedId = ({ rootPath, folderName, loose }: Pick<ScanResult, 'rootPath' | 'folderName' | 'loose'>): string =>
  `${ONLY_OPENED}${openedKey(rootPath)}${loose ? `|${folderName.toLowerCase()}` : ''}`
/** It is read without being in the library. */
export const isOnlyOpened = ({ id }: Pick<Series, 'id'>): boolean => id.startsWith(ONLY_OPENED)

/** Two spellings of one path are the same. */
export const openedKey = (path: string): string => path.replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase()

type Placed = Pick<Chapter, 'file' | 'kind' | 'absolutePath'>

/** Where a chapter lies: its file, and which chapter that is inside a book. */
export function fileOfChapter({ rootPath }: Pick<Series, 'rootPath'>, { file, kind, absolutePath }: Placed): { path: string; chapter: string } {
  const book = kind === 'text' ? splitNovelFile(file) : null
  return { path: variantSourcePath(rootPath, book?.name ?? file, absolutePath), chapter: book?.id ?? '' }
}

/** A work that is open without being in the library, as the readers want it, with what is known of its files. */
export interface OpenedWork {
  series: Series
  progress?: Progress
  read: string[]
  bookmarks: Bookmark[]
  /** What is remembered of each of its files, by `openedKey`. */
  files: Map<string, OpenedPlace>
  /** As in GivenWork. */
  around?: Surroundings
  alone?: true
}

/** The place, the marks and the look of a work, put together from what is remembered of its files. */
export function recall(series: Series, places: readonly OpenedPlace[]): OpenedWork {
  const files = new Map(places.map((place) => [openedKey(place.path), place]))
  const read: string[] = []
  const bookmarks: Bookmark[] = []
  let last: { key: string; place: OpenedPlace } | undefined
  const chapters = series.chapters.map((chapter) => {
    const at = fileOfChapter(series, chapter)
    const place = files.get(openedKey(at.path))
    if (!place) return chapter
    if (place.read.includes(at.chapter)) read.push(chapter.key)
    for (const { chapter: inside, ...mark } of place.bookmarks) {
      if (inside === at.chapter) bookmarks.push({ id: `${chapter.key}|${mark.page}|${mark.share ?? 0}`, chapterKey: chapter.key, ...mark, variant: null, createdAt: place.at })
    }
    if (place.chapter !== at.chapter) return chapter
    if (!last || place.at > last.place.at) last = { key: chapter.key, place }
    if (!place.pages) return chapter
    const edition = place.variant ? chapter.variants.find(({ name }) => name === place.variant) : undefined
    if (place.variant && !edition) return chapter
    if (edition) {
      return edition.pageCount ? chapter : { ...chapter, variants: chapter.variants.map((variant) => (variant === edition ? { ...variant, pageCount: place.pages, ...pairFacts(place) } : variant)) }
    }
    return chapter.pageCount ? chapter : { ...chapter, pageCount: place.pages, ...pairFacts(place) }
  })
  const place = last?.place
  return {
    series: { ...series, ...place?.look, chapters }, read, bookmarks, files,
    ...(last && place ? { progress: { chapterKey: last.key, page: place.page, ...(place.share ? { share: place.share } : {}), variant: place.variant ?? null, updatedAt: place.at } } : {})
  }
}

/** A chapter of a work was read further, finished or marked: what is remembered of its file from now on. */
export function noteOf(work: OpenedWork, chapterKey: string, now: number): OpenedPlace | null {
  const { series, progress, files } = work
  const chapter = series.chapters.find(({ key }) => key === chapterKey)
  if (!chapter) return null
  const { path } = fileOfChapter(series, chapter)
  const key = openedKey(path)
  const inside = new Map(series.chapters.flatMap((entry) => { const at = fileOfChapter(series, entry); return openedKey(at.path) === key ? [[entry.key, at.chapter]] : [] }))
  const old = files.get(key)
  const here = progress && inside.has(progress.chapterKey) ? progress : undefined
  const open = here ? series.chapters.find((entry) => entry.key === here.chapterKey) : undefined
  const edition = open && here?.variant ? open.variants.find(({ name }) => name === here.variant) : undefined
  /** What the file's place tells of its pages comes from the chapter whose place it is: the one read, the one it remembers, or the one changed. */
  const pastKey = old ? [...inside].find(([, id]) => id === old.chapter)?.[0] : undefined
  const past = pastKey ? series.chapters.find(({ key: entryKey }) => entryKey === pastKey) : undefined
  const pastEdition = past && old?.variant ? past.variants.find(({ name }) => name === old.variant) : undefined
  const facts = here ? (edition ?? open) : past ? (pastEdition ?? past) : old ? undefined : chapter
  const { pageCount: pages, pairedFrom, turned } = facts ?? {}
  const keptFacts = facts ? (pages ? { pages, ...pairFacts({ pairedFrom, turned }) } : {}) : old?.pages ? { pages: old.pages, ...pairFacts(old) } : {}
  const { view, readingDirection, spreadOffset, workKind } = series
  return {
    path, ...(old?.size === undefined ? {} : { size: old.size }), at: now,
    ...(here
      ? { chapter: inside.get(here.chapterKey)!, page: here.page, ...(here.share ? { share: here.share } : {}), ...(here.variant ? { variant: here.variant } : {}), ...keptFacts }
      : old ? { chapter: old.chapter, page: old.page, ...(old.share ? { share: old.share } : {}), ...(old.variant ? { variant: old.variant } : {}), ...keptFacts }
      : { chapter: inside.get(chapterKey)!, page: 1, ...keptFacts }),
    // A book can lack chapters today that it had before: what was read of them stays known.
    read: [...new Set([...(old?.read ?? []).filter((id) => ![...inside.values()].includes(id)), ...work.read.flatMap((entry) => inside.get(entry) ?? [])])],
    bookmarks: work.bookmarks.flatMap(({ chapterKey: entry, page, share }) => (inside.has(entry) ? [{ chapter: inside.get(entry)!, page, ...(share ? { share } : {}) }] : [])),
    look: { ...(view ? { view } : {}), readingDirection, ...(spreadOffset ? { spreadOffset } : {}), ...(workKind ? { workKind } : {}) }
  }
}

/** Where reading begins, or goes on, among these chapters of a work. */
export function startAmong(series: Pick<Series, 'chapters' | 'title'>, keys: ReadonlySet<string>, place: Progress | undefined, read: readonly string[]): NextUp | null {
  const chapters = series.chapters.filter(({ key }) => keys.has(key))
  return nextUp({ chapters, title: series.title }, place && keys.has(place.chapterKey) ? place : undefined, new Set(read.filter((key) => keys.has(key))))
}

/** Chapters by their keys, and which edition of each was given: null for the chapter itself, undefined where a folder leaves that open. */
export type GivenChapters = Map<string, string | null | undefined>

export interface FoundFile {
  series: Series
  /** Those in that file or folder. */
  chapters: GivenChapters
}

/** Which of these chapters lie in one of the files (`openedKey`). */
export function chaptersIn({ rootPath, chapters }: Pick<Series, 'rootPath' | 'chapters'>, files: ReadonlySet<string>): GivenChapters {
  const isGiven = (part: Placed): boolean => files.has(openedKey(fileOfChapter({ rootPath }, part).path))
  return new Map(chapters.flatMap((chapter): [string, string | null][] => {
    if (isGiven(chapter)) return [[chapter.key, null]]
    const edition = chapter.variants.find(isGiven)
    return edition ? [[chapter.key, edition.name]] : []
  }))
}

/**
 * The work of the library that has all of these files, or this folder: the one that was read last, when several do.
 * `folders`: false for a picture, whose folder is only a work here when its pictures are a chapter.
 */
export function findInLibrary({ series, progress }: Pick<Library, 'series' | 'progress'>, paths: readonly string[], folders = true): FoundFile | null {
  const files = new Set(paths.map(openedKey))
  const isFolderOf = (work: Series): boolean => files.size === 1 && [work.rootPath, ...(work.folders ?? [])].some((folder) => files.has(openedKey(folder)))
  const found = series.flatMap((work): FoundFile[] => {
    if (folders && !work.web && work.downloadSource?.layout !== 'flat' && isFolderOf(work)) {
      return [{ series: work, chapters: new Map(work.chapters.map(({ key }) => [key, undefined])) }]
    }
    // On a site `file` is an address: only what was saved from it lies on the disk.
    const here = { rootPath: work.rootPath, chapters: work.web ? work.chapters.filter(({ absolutePath }) => absolutePath) : work.chapters }
    const chapters = chaptersIn(here, files)
    if (!chapters.size) return []
    const has = new Set(here.chapters.filter(({ key }) => chapters.has(key)).flatMap((chapter) => [chapter, ...chapter.variants].map((part) => openedKey(fileOfChapter(here, part).path))))
    return [...files].every((file) => has.has(file)) ? [{ series: work, chapters }] : []
  })
  return found.sort((a, b) => (progress[b.series.id]?.updatedAt ?? 0) - (progress[a.series.id]?.updatedAt ?? 0))[0] ?? null
}

const isCount = (value: unknown, most: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= most
const isShare = (value: unknown): value is number => typeof value === 'number' && value > 0 && value <= 1
const isWord = (value: unknown, most = 400): value is string => typeof value === 'string' && value.length <= most
const MOST_CHAPTERS = 5000
const MOST_MARKS = 500
const MOST_PAGES = 200_000
/** The longest path Windows knows. */
const LONGEST_PATH = 32_767

/** Read from the window or from the disk: what is not a place is none, and what is wrong in one is left out. */
export function readOpenedPlace(raw: unknown): OpenedPlace | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { path, size, at, chapter, page, share, variant, pages, pairedFrom, turned, read, bookmarks, look } = raw as Record<string, unknown>
  if (!isWord(path, LONGEST_PATH) || !/^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/i.test(path) || typeof at !== 'number' || !Number.isFinite(at) || !isWord(chapter) || !isCount(page, MOST_PAGES)) return null
  const { view, readingDirection, spreadOffset, workKind } = (typeof look === 'object' && look !== null ? look : {}) as Record<string, unknown>
  const [knownView, knownKind] = [readWorkView(view), readKnownKind(workKind)]
  return {
    path, at, chapter, page,
    ...(typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? { size } : {}),
    ...(isShare(share) ? { share } : {}), ...(isWord(variant) && variant ? { variant } : {}), ...(isCount(pages, MOST_PAGES) ? { pages } : {}),
    ...pairFacts({ pairedFrom: (Array.isArray(pairedFrom) ? pairedFrom : []).filter((entry): entry is number => isCount(entry, MOST_PAGES)).slice(0, MOST_PAGES), turned: isCount(pages, MOST_PAGES) ? readTurned(turned, pages) : undefined }),
    read: (Array.isArray(read) ? read : []).filter((entry): entry is string => isWord(entry)).slice(0, MOST_CHAPTERS),
    bookmarks: (Array.isArray(bookmarks) ? bookmarks : []).slice(0, MOST_MARKS).flatMap((entry: Record<string, unknown> | null): OpenedMark[] =>
      (entry && isWord(entry.chapter) && isCount(entry.page, MOST_PAGES) ? [{ chapter: entry.chapter, page: entry.page, ...(isShare(entry.share) ? { share: entry.share } : {}) }] : [])),
    look: {
      ...(knownView ? { view: knownView } : {}), ...(readingDirection === 'ltr' || readingDirection === 'rtl' ? { readingDirection } : {}),
      ...(spreadOffset === true ? { spreadOffset } : {}), ...(knownKind ? { workKind: knownKind } : {})
    }
  }
}

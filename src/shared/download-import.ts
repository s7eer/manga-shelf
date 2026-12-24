/**
 * Putting downloaded chapters into a series. Pure rules, no React: what is new,
 * what is there already, and what is a second copy of a chapter. Nothing is left
 * out without being counted, so the caller can say what happened.
 */
import { workKey, type DownloadChapter, type DownloadSeriesEvent } from './download-folders'
import { seriesTitleFromDownloadFile } from './scan-rules'
import type { Bookmark, Chapter, Library, Series, Variant } from './types'
import { variantSourcePath } from './variants'

const pathKey = (path: string): string => path.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/** Where every chapter and edition of a series lies on disk. */
function pathsOf(series: Pick<Series, 'rootPath' | 'chapters'>): Set<string> {
  const paths = new Set<string>()
  for (const chapter of series.chapters) {
    paths.add(pathKey(variantSourcePath(series.rootPath, chapter.file, chapter.absolutePath)))
    for (const variant of chapter.variants) paths.add(pathKey(variantSourcePath(series.rootPath, variant.file, variant.absolutePath)))
  }
  return paths
}

/** "[Group] Chapter 12 [Arabic].cbz" is the "Arabic" edition; without such a word it is a "copy". */
function editionName(item: DownloadChapter, chapter: Chapter): string {
  const tag = [...item.name.matchAll(/[[(]([^\])]{2,24})[\])]/g)].map((match) => match[1].trim()).filter((text) => /\p{L}{2}/u.test(text)).pop() ?? 'copy'
  const taken = new Set(chapter.variants.map((variant) => variant.name.toLowerCase()))
  let name = tag
  for (let count = 2; taken.has(name.toLowerCase()); count++) name = `${tag} ${count}`
  return name
}

/** Chapter order drives the volumes; it stays like that of a folder scan. */
export const byNumber = (a: Chapter, b: Chapter): number => {
  const an = Number.isFinite(a.number) ? a.number : Number.POSITIVE_INFINITY
  const bn = Number.isFinite(b.number) ? b.number : Number.POSITIVE_INFINITY
  return an - bn || a.file.localeCompare(b.file)
}

export interface PlacedDownloads {
  chapters: Chapter[]
  /** Keys of the chapters that are new in the series. */
  added: string[]
  /** Keys of the chapters that got a second copy, kept as an edition. */
  editions: string[]
}

/**
 * A chapter whose file is known is left alone; a new number becomes a chapter; a
 * number that is there with another file becomes an edition of that chapter.
 */
export function placeDownloads(series: Pick<Series, 'rootPath' | 'chapters'>, items: DownloadChapter[]): PlacedDownloads {
  const known = pathsOf(series)
  const chapters = new Map(series.chapters.map((chapter) => [chapter.key, chapter]))
  const added: string[] = []
  const editions: string[] = []
  for (const item of items) {
    if (known.has(pathKey(item.path)) || !Number.isFinite(item.number)) continue
    known.add(pathKey(item.path))
    const there = chapters.get(item.key)
    if (!there) {
      chapters.set(item.key, {
        key: item.key, number: item.number, label: item.label || `Chapter ${item.key}`,
        file: item.name, kind: item.kind, absolutePath: item.path, variants: []
      })
      added.push(item.key)
      continue
    }
    const variant: Variant = { name: editionName(item, there), file: item.name, kind: item.kind, absolutePath: item.path }
    chapters.set(item.key, { ...there, variants: [...there.variants, variant] })
    editions.push(item.key)
  }
  if (!added.length && !editions.length) return { chapters: series.chapters, added, editions }
  return { chapters: [...chapters.values()].sort(byNumber), added, editions }
}

/** Says of a chapter's file whether it belongs to one downloaded work. */
export type FromDownload = (path: string) => boolean

/** The files of one downloaded work: everything in its folder, or the flat files that carry its name. */
export function filesOf(download: Pick<DownloadSeriesEvent, 'folder' | 'layout' | 'name' | 'seriesPath'>): FromDownload {
  if (download.layout === 'series') {
    const inside = `${pathKey(download.seriesPath)}\\`
    return (path) => pathKey(path).startsWith(inside)
  }
  const root = pathKey(download.folder)
  return (path) => {
    const at = pathKey(path)
    const cut = at.lastIndexOf('\\')
    return at.slice(0, cut) === root && workKey(seriesTitleFromDownloadFile(at.slice(cut + 1))) === workKey(download.name)
  }
}

/** The chapters of a series that came from this download. */
export const chaptersFrom = (series: Pick<Series, 'chapters' | 'web'>, belongs: FromDownload): Chapter[] =>
  series.web ? [] : series.chapters.filter((chapter) => chapter.absolutePath && belongs(chapter.absolutePath))

/**
 * The user said that a download is a work of its own, but some of its chapters
 * were put into another series earlier. They leave it, and what was read of them
 * (marks, place, bookmarks) goes along to the new series.
 */
export function moveOut(library: Library, fromId: string, toId: string, belongs: FromDownload): Library {
  const from = library.series.find((series) => series.id === fromId)
  const to = library.series.find((series) => series.id === toId)
  if (!from || !to || fromId === toId) return library
  const leaving = chaptersFrom(from, belongs)
  if (!leaving.length) return library
  const target = new Map(to.chapters.map((chapter) => [pathKey(variantSourcePath(to.rootPath, chapter.file, chapter.absolutePath)), chapter.key]))
  /** Key in the old series → key in the new one. */
  const keys = new Map(leaving.map((chapter) => [chapter.key, target.get(pathKey(chapter.absolutePath!)) ?? chapter.key]))
  const read = library.read[fromId] ?? []
  const bookmarks = library.bookmarks[fromId] ?? []
  const place = library.progress[fromId]
  const progress = { ...library.progress }
  if (place && keys.has(place.chapterKey)) {
    progress[toId] ??= { ...place, chapterKey: keys.get(place.chapterKey)! }
    delete progress[fromId]
  }
  const moved = (entry: Bookmark): Bookmark => ({ ...entry, chapterKey: keys.get(entry.chapterKey)! })
  return {
    ...library,
    series: library.series.map((series) => {
      if (series.id !== fromId) return series
      const newChapters = series.newChapters?.filter((key) => !keys.has(key))
      const { newChapters: _old, ...rest } = series
      return { ...rest, chapters: series.chapters.filter((chapter) => !leaving.includes(chapter)), ...(newChapters?.length ? { newChapters } : {}) }
    }),
    progress,
    read: { ...library.read, [fromId]: read.filter((key) => !keys.has(key)), [toId]: [...new Set([...(library.read[toId] ?? []), ...read.flatMap((key) => keys.get(key) ?? [])])] },
    bookmarks: {
      ...library.bookmarks,
      [fromId]: bookmarks.filter((entry) => !keys.has(entry.chapterKey)),
      [toId]: [...(library.bookmarks[toId] ?? []), ...bookmarks.filter((entry) => keys.has(entry.chapterKey)).map(moved)]
    }
  }
}

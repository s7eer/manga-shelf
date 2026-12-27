/**
 * Putting downloaded chapters into a series. Pure rules, no React: what is new,
 * what is there already, and what is a second copy of a chapter. Nothing is left
 * out without being counted, so the caller can say what happened.
 */
import { FILE_ENDING } from './chapter-name'
import { pathKey } from './chapter-list'
import { matchDownloadSeries, samePath, takesDownloads, workKey, type DownloadChapter, type DownloadSeriesEvent } from './download-folders'
import { pairFacts, withKnownFacts } from './page-facts'
import { chapterOfName, inReadingOrder, parseDownloadChapterName, seriesTitleFromDownloadFile } from './scan-rules'
import type { Bookmark, Chapter, Library, Series, Variant } from './types'
import { folderNameOf, mergeVariantLists, variantSourcePath } from './variants'

/** Where every chapter and edition of a series lies on disk. */
function pathsOf(series: Pick<Series, 'rootPath' | 'chapters'>): Set<string> {
  const paths = new Set<string>()
  for (const chapter of series.chapters) {
    paths.add(pathKey(variantSourcePath(series.rootPath, chapter.file, chapter.absolutePath)))
    for (const variant of chapter.variants) paths.add(pathKey(variantSourcePath(series.rootPath, variant.file, variant.absolutePath)))
  }
  return paths
}

/**
 * Does a work of files on the shelf take these chapters? It has one of them, or their folder is its own. Then they go on
 * joining it, also when the notes in them speak of a work on a site: up to version 1.9.5 a new PC made a folder work of them.
 */
export function isFolderOfWork(works: readonly Pick<Series, 'web' | 'rootPath' | 'chapters'>[], seriesPath: string, items: readonly Pick<DownloadChapter, 'path'>[]): boolean {
  const paths = items.map(({ path }) => pathKey(path))
  return works.some((series) => {
    if (series.web) return false
    if (samePath(series.rootPath, seriesPath)) return true
    const own = pathsOf(series)
    return paths.some((path) => own.has(path))
  })
}

/**
 * A chapter that joined a work of files has no note. On a new PC no list knows it either, and only the name of its folder says
 * whose it is: tells which chapters in this folder the work of that name does not have yet. Null when there is no such work.
 */
export function lacks(works: readonly Series[], seriesPath: string, mappings?: Readonly<Record<string, string>>): ((chapter: string) => boolean) | null {
  const match = matchDownloadSeries(folderNameOf(seriesPath), works.filter(takesDownloads), mappings)
  const work = match.kind === 'exact' || match.kind === 'mapped' ? works.find(({ id }) => id === match.seriesId) : undefined
  if (!work || samePath(work.rootPath, seriesPath)) return null
  const numbers = new Set(work.chapters.map(({ number }) => number))
  return (chapter) => { const read = parseDownloadChapterName(chapter); return read !== null && !numbers.has(read.number) }
}

/** "[Group] Chapter 12 [Arabic].cbz" is the "Arabic" edition; without such a word it is a "copy". */
function editionName(item: DownloadChapter, chapter: Chapter): string {
  const tag = [...item.name.matchAll(/[[(]([^\])]{2,24})[\])]/g)].map((match) => match[1].trim()).filter((text) => /\p{L}{2}/u.test(text)).pop() ?? 'copy'
  const taken = new Set(chapter.variants.map((variant) => variant.name.toLowerCase()))
  let name = tag
  for (let count = 2; taken.has(name.toLowerCase()); count++) name = `${tag} ${count}`
  return name
}

export interface PlacedDownloads {
  chapters: Chapter[]
  /** Keys of the chapters that are new in the series. */
  added: string[]
  /** Keys of the chapters that got a second copy, kept as an edition. */
  editions: string[]
  /** How many got another file in place of one that is gone. */
  replaced: number
}

/**
 * A chapter whose file is known is left alone. A file that holds a chapter that is
 * there already, by what its name says, becomes an edition of it, or its file when
 * that one is among the `gone` (as `pathKey` writes them). Everything else is
 * a new chapter, also what has no number; one whose key is taken goes by its own name.
 */
export function placeDownloads(series: Pick<Series, 'title' | 'rootPath' | 'chapters'>, items: DownloadChapter[], gone: ReadonlySet<string> = new Set()): PlacedDownloads {
  const known = pathsOf(series)
  const chapters = new Map(series.chapters.map((chapter) => [chapter.key, chapter]))
  const spoken = new Map<string, { key: string; volume: number | null }[]>()
  const speak = (key: string, file: string, kind: Chapter['kind']): void => {
    const said = chapterOfName({ file, kind }, series.title)
    if (said) spoken.set(said.chapter, [...(spoken.get(said.chapter) ?? []), { key, volume: said.volume }])
  }
  for (const { key, file, kind } of series.chapters) speak(key, file, kind)
  /** The chapter this file holds once more. */
  const twinOf = (item: DownloadChapter): Chapter | undefined => {
    const said = chapterOfName({ file: item.name, kind: item.kind }, series.title)
    if (!said) return chapters.get(item.key)
    const twin = spoken.get(said.chapter)?.find(({ volume }) => volume === null || said.volume === null || volume === said.volume)
    return twin && chapters.get(twin.key)
  }
  const added: string[] = []
  const editions: string[] = []
  let replaced = 0
  for (const item of items) {
    if (known.has(pathKey(item.path))) continue
    known.add(pathKey(item.path))
    const more = (item.variants ?? []).filter((variant) => !variant.absolutePath || !known.has(pathKey(variant.absolutePath)))
    for (const variant of more) if (variant.absolutePath) known.add(pathKey(variant.absolutePath))
    const there = twinOf(item)
    if (there && gone.has(pathKey(variantSourcePath(series.rootPath, there.file, there.absolutePath)))) {
      const { pageCount: _pages, widePages: _wide, sides: _sides, pairedFrom: _pairs, turned: _turned, ...known } = there
      chapters.set(there.key, { ...known, file: item.name, kind: item.kind, absolutePath: item.path, variants: [...there.variants, ...more] })
      replaced++
      continue
    }
    if (there) {
      const variant: Variant = { name: editionName(item, there), file: item.name, kind: item.kind, absolutePath: item.path }
      chapters.set(there.key, { ...there, variants: [...there.variants, variant, ...more] })
      editions.push(there.key)
      continue
    }
    const name = item.name.replace(FILE_ENDING, '').replace(/\\/g, '/')
    let key = chapters.has(item.key) ? name : item.key
    for (let count = 2; chapters.has(key); count++) key = `${name}~${count}`
    chapters.set(key, { key, number: item.number, label: (key === item.key && item.label) || name, file: item.name, kind: item.kind, absolutePath: item.path, variants: more })
    speak(key, item.name, item.kind)
    added.push(key)
  }
  if (!added.length && !editions.length && !replaced) return { chapters: series.chapters, added, editions, replaced }
  return { chapters: inReadingOrder([...chapters.values()], series.title), added, editions, replaced }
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
    // "Chapter 12.cbz" says nothing of the work: then the folder is the work (main/download-scan.ts).
    return at.slice(0, cut) === root && workKey(seriesTitleFromDownloadFile(at.slice(cut + 1)) || root.slice(root.lastIndexOf('\\') + 1)) === workKey(download.name)
  }
}

/** The chapters of a series that came from this download. */
export const chaptersFrom = (series: Pick<Series, 'chapters' | 'web'>, belongs: FromDownload): Chapter[] =>
  series.web ? [] : series.chapters.filter((chapter) => chapter.absolutePath && belongs(chapter.absolutePath))

/** What is known of a chapter that leaves, and of its editions, goes along with it. */
const withKnown = (chapter: Chapter, was: Chapter): Chapter => ({
  ...chapter,
  variants: mergeVariantLists(chapter.variants.map((variant) => withKnownFacts(variant, was.variants.find(({ name, file }) => name === variant.name && file === variant.file))), was.variants),
  ...(was.pageCount ? { pageCount: was.pageCount } : {}),
  ...(was.widePages ? { widePages: was.widePages } : {}),
  ...pairFacts(was)
})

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
  /** The chapters by their new key: what was learned of their pages and their upscaled editions go along too. */
  const known = new Map(leaving.map((chapter) => [keys.get(chapter.key)!, chapter]))
  const read = library.read[fromId] ?? []
  const bookmarks = library.bookmarks[fromId] ?? []
  const place = library.progress[fromId]
  const progress = { ...library.progress }
  if (place) {
    const { other, ...here } = place
    const leaves = keys.has(place.chapterKey)
    // A way back leads nowhere when its chapter is in the other work.
    const along = other && keys.has(other.chapterKey) === leaves ? { other: { ...other, chapterKey: keys.get(other.chapterKey) ?? other.chapterKey } } : {}
    if (leaves) {
      progress[toId] ??= { ...here, chapterKey: keys.get(place.chapterKey)!, ...along }
      delete progress[fromId]
    } else if (other) progress[fromId] = { ...here, ...along }
  }
  const moved = (entry: Bookmark): Bookmark => ({ ...entry, chapterKey: keys.get(entry.chapterKey)! })
  return {
    ...library,
    series: library.series.map((series) => {
      if (series.id === toId) return { ...series, chapters: series.chapters.map((chapter) => { const was = known.get(chapter.key); return was ? withKnown(chapter, was) : chapter }) }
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

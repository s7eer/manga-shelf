import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { readChapterName } from '../shared/chapter-name'
import { knownVolumeMap } from '../shared/known-series'
import { splitNovelFile } from '../shared/novel'
import { BOOK_FILE, chapterKindOfFile, isPageName, naturalCompare, parseChapterEntries, type ChapterEntry } from '../shared/scan-rules'
import type { EditionFolder, ScanResult } from '../shared/types'
import type { CoverStore } from './covers'
import { readChapterFolder } from './chapter-folder'
import { bookCover, scanBooks } from './novel/files'
import { scanFolder, withEditions } from './scanner'

/**
 * What a person chose or dropped on the window, as works to add: a folder of
 * chapters, a folder with many series in it, single files of comics, or books.
 * Files are only read.
 */

/** A folder that holds more works than this is a drive, not a shelf. */
const MOST_WORKS = 300
/** Works that are looked at together. */
const AT_ONCE = 4

export async function scanChosen(paths: readonly string[], covers: Pick<CoverStore, 'importBytes'>, editions: EditionFolder[] = []): Promise<ScanResult[]> {
  const files: string[] = []
  const scans: ScanResult[] = []
  const pictures = new Set<string>()
  for (const path of new Set(paths.map((entry) => resolve(entry)))) {
    const stat = await fsp.stat(path).catch(() => null)
    if (!stat) continue
    if (stat.isDirectory()) scans.push(...await scanWorks(path))
    // A few pages of a chapter mean the chapter: its folder.
    else if (isPageName(basename(path))) pictures.add(dirname(path))
    else files.push(path)
  }
  for (const folder of pictures) scans.push(await scanFolder(folder))
  scans.push(...await scanFiles(files))
  return Promise.all(scans.map(async (scan) => withCovers(editions.length ? { ...scan, chapters: await withEditions(scan.chapters, editions) } : scan, covers)))
}

/** The series in a folder: the folder itself, or each folder inside it that is a work of its own. */
async function scanWorks(folder: string): Promise<ScanResult[]> {
  const own = await scanFolder(folder)
  const { works } = await readChapterFolder(folder)
  const inside: ScanResult[] = []
  const names = works.sort(naturalCompare).slice(0, MOST_WORKS)
  for (let at = 0; at < names.length; at += AT_ONCE) {
    inside.push(...await Promise.all(names.slice(at, at + AT_ONCE).map((name) => scanFolder(join(folder, name)).catch(() => null))).then((found) => found.filter((scan) => scan !== null)))
  }
  const full = inside.filter((scan) => scan.chapters.length > 0)
  if (own.chapters.length) return [own, ...full]
  // Nothing at all: the empty answer still says which files cannot be opened.
  return full.length ? full : [own]
}

/** Single files. Comics go together when their names carry the same title, books when they lie in one folder. */
async function scanFiles(paths: string[]): Promise<ScanResult[]> {
  const comics = new Map<string, { root: string; title: string; entries: ChapterEntry[] }>()
  const books = new Map<string, string[]>()
  const skipped: string[] = []
  const comic = (path: string, kind: ChapterEntry['kind']) => {
    const root = dirname(path)
    // "Chapter 12.cbz" does not say of what: its folder does.
    const title = readChapterName(basename(path)).title || basename(root)
    const key = `${root}|${title}`.toLowerCase()
    const group = comics.get(key) ?? { root, title, entries: [] }
    group.entries.push({ name: basename(path), kind })
    comics.set(key, group)
  }
  for (const path of paths) {
    const kind = chapterKindOfFile(basename(path))
    if (kind) comic(path, kind)
    else if (BOOK_FILE.test(path)) books.set(dirname(path), [...(books.get(dirname(path)) ?? []), basename(path)])
    else skipped.push(basename(path))
  }
  const novels: ScanResult[] = []
  for (const [root, names] of books) {
    for (const group of sameNovel(root, names)) {
      const scan = await scanBooks(root, group.names, group.title, true)
      for (const name of scan.comics) comic(join(root, name), 'zip')
      skipped.push(...scan.problems.map(({ file, message }) => `${file}: ${message}`))
      if (scan.chapters.length) novels.push({ rootPath: root, folderName: scan.title ?? group.title, chapters: scan.chapters, suggestedVolumeMap: scan.suggestedVolumeMap, suggestedKind: 'novel' })
    }
  }
  const scans = [
    ...[...comics.values()].map(({ root, title, entries }): ScanResult => ({
      rootPath: root, folderName: title, chapters: parseChapterEntries(entries, title), suggestedVolumeMap: knownVolumeMap(title)
    })),
    ...novels
  ].map((scan): ScanResult => ({
    ...scan, loose: true,
    // The folder is not the series' own, so every chapter says where its file is.
    chapters: scan.chapters.map((chapter) => ({
      ...chapter, absolutePath: join(scan.rootPath, scan.suggestedKind === 'novel' ? splitNovelFile(chapter.file)!.name : chapter.file),
      variants: chapter.variants.map((variant) => ({ ...variant, absolutePath: join(scan.rootPath, variant.file) }))
    }))
  }))
  if (skipped.length && !scans.length) return [{ rootPath: dirname(paths[0]), folderName: '', chapters: [], suggestedVolumeMap: null, skipped, loose: true }]
  if (skipped.length) scans[0].skipped = skipped
  return scans
}

/** "Overlord v01.epub" and "Overlord v02.epub" are one novel; two titles are two. */
function sameNovel(root: string, names: string[]): { title: string; names: string[] }[] {
  const groups = new Map<string, { title: string; names: string[] }>()
  for (const name of names) {
    const title = readChapterName(name).title || (names.length > 1 ? basename(root) : name.replace(/\.[a-z]+$/i, ''))
    const group = groups.get(title.toLowerCase()) ?? { title, names: [] }
    group.names.push(name)
    groups.set(title.toLowerCase(), group)
  }
  return [...groups.values()]
}

/** A novel has no pages to draw a cover from: the one in each book is kept beside the covers a person chose. */
export async function withCovers(scan: ScanResult, covers: Pick<CoverStore, 'importBytes'>): Promise<ScanResult> {
  if (scan.suggestedKind !== 'novel') return scan
  const books = [...new Set(scan.chapters.map((chapter) => chapter.absolutePath ?? join(scan.rootPath, splitNovelFile(chapter.file)!.name)))]
  // The same books give the same names, so adding them twice stores nothing twice.
  const prefix = `book-${createHash('sha1').update(books[0]?.toLowerCase() ?? '').digest('hex').slice(0, 12)}`
  const found: Record<string, string> = {}
  // Without volumes one cover stands for the whole novel.
  for (const [index, book] of books.slice(0, scan.suggestedVolumeMap ? 500 : 1).entries()) {
    const bytes = await bookCover(book).catch(() => null)
    const name = bytes && await covers.importBytes(prefix, index + 1, bytes).catch(() => null)
    if (name) found[String(index + 1)] = name
  }
  return Object.keys(found).length ? { ...scan, covers: found } : scan
}

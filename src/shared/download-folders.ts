/**
 * Download folders: folders written by a manga downloader (HakuNeko, Mihon /
 * Tachiyomi backups synced to the PC, Suwayomi, or anything that writes
 * Series/Chapter folders or CBZ/PDF files).
 *
 * This module holds the pure rules shared by the main process (watching) and
 * the renderer (matching, UI), so they can be unit-tested without Electron:
 *   - which names are complete chapters (and which are temp/partial files),
 *   - the series name inside a flat "<Series> - Ch 12.cbz" file name,
 *   - how a downloaded series name maps to a library series.
 *
 * Files are only ever read; nothing here writes, moves or renames anything.
 */
import { safeFolderName } from './folder-name'
import { isNovel } from './kinds'
import { seriesTitleFromDownloadFile } from './scan-rules'
import type { SavedChapter } from './sources'
import type { ChapterKind, ScannedChapter, Series } from './types'

// The name rules live with the other scan rules (scan-rules.ts) and are re-exported
// here so callers of the download feature have one import.
export { isDownloadChapterFile, isIgnoredDownloadName, parseDownloadChapterName, seriesTitleFromDownloadFile } from './scan-rules'

/** "Series folder / chapter folders or files" or "Flat files". */
export type DownloadLayout = 'series' | 'flat'

/** One configured download folder, with the layout preset detected when it was added. */
export interface DownloadFolder {
  path: string
  layout: DownloadLayout
  /**
   * The folder the app saves chapters of sites in, and nobody added it to this list. Whoever chose "Pictures" or a USB
   * drive only said where to save, so what else lies there does not count (never written to the settings).
   */
  own?: true
}

/** The downloaded origin of a series that was created from a download folder. */
export interface DownloadSource {
  /** The configured download root. */
  folder: string
  layout: DownloadLayout
  /** The series name as the downloader wrote it (folder name or file title). */
  name: string
}

/** One complete chapter found in a download folder. */
export interface DownloadChapter {
  /** File or folder name, e.g. "Chapter 12" or "Tokyo Ghoul - Ch. 12.cbz". */
  name: string
  /** Absolute path of the chapter file or image folder. */
  path: string
  kind: ChapterKind
  /** NaN when the name has none ("Extra", "Oneshot"). */
  number: number
  /** Stable chapter key used by the library ("12", "12.5", "Extra"). */
  key: string
  label: string
  /** Other editions of it in the same folder ("ch12-color.cbz"). */
  variants?: ScannedChapter['variants']
  /** When it came into this folder (ms). */
  arrivedAt?: number
  /** Set when this app downloaded it from a work on a site: it belongs to that work. */
  saved?: SavedChapter
}

/** Sent to the renderer when complete, stable chapters appear. */
export interface DownloadSeriesEvent {
  /** The download root the chapters were found in. */
  folder: string
  layout: DownloadLayout
  /** Series name as the downloader wrote it. */
  name: string
  /** The folder that represents the series: its subfolder, or the download root for flat files. */
  seriesPath: string
  chapters: DownloadChapter[]
  /** True for what lay there when the folder was looked at first (do not announce old files as new). */
  initial: boolean
}

/** A configured download folder as shown in Settings. */
export interface DownloadFolderStatus {
  path: string
  layout: DownloadLayout
  exists: boolean
  /** Series with at least one recognizable chapter. */
  seriesCount: number
  /** Recognizable chapters currently present (complete or not). */
  chapterCount: number
  /** See DownloadFolder. */
  own?: true
}

/** More than this is almost certainly a mistake (and slows every sweep). */
export const MAX_DOWNLOAD_FOLDERS = 20

/* ---------- matching a download to a library series ---------- */

/** The library fields matching needs (a plain object keeps this testable). */
export interface DownloadSeriesRef {
  id: string
  title: string
  aliases?: string[]
  rootPath: string
}

export type DownloadMatch =
  /** The user chose this series before. */
  | { kind: 'mapped'; seriesId: string }
  /** The title or an alias is exactly this series. */
  | { kind: 'exact'; seriesId: string }
  /**
   * Ask the user once. `similar` = the names are only alike ("Tokyo Ghoul" and
   * "Tokyo Ghoul:re"), so it is more likely a work of its own.
   */
  | { kind: 'ambiguous'; candidates: DownloadSeriesRef[]; similar?: true }
  /** Nothing in the library looks like this series. */
  | { kind: 'none' }

/**
 * A name for comparing works: letters and digits of every script, without case,
 * accents, signs or a leading "the". normalizeTitle (online.ts) keeps a to z
 * only, which made "2" of two different Arabic titles that end in 2. For Latin
 * titles both give the same, so choices remembered earlier stay valid.
 */
export const workKey = (name: string): string =>
  name.normalize('NFKD').toLowerCase().replace(/[\p{M}\u0640]+/gu, '').replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '')

const plainPath = (path: string): string => path.replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase()
/** One folder is the same, however it is written. */
export const samePath = (a: string, b: string): boolean => plainPath(a) === plainPath(b)

/** Every name it has, and what a long one is as the name of a folder: cut (folder-name.ts). */
const namesOf = (series: DownloadSeriesRef): string[] =>
  [series.title, ...(series.aliases ?? [])].flatMap((name) => [name, safeFolderName(name, '')]).map(workKey).filter(Boolean)

/**
 * Can downloaded chapters join this series? They are pictures in files: they never mix with a work that is
 * read from its site, nor with a novel, which often has the very name of its manga.
 */
export const takesDownloads = (series: Pick<Series, 'web' | 'workKind' | 'chapters'>): boolean => !series.web && !isNovel(series)

/** What stands in the remembered choices for a work the user removed from the library, with the time after it. (Ids of series never begin with it.) */
export const REMOVED_WORK = '-'
export const removedNow = (now = Date.now()): string => `${REMOVED_WORK}${now}`

/** True when the user removed this work. */
export const wasRemoved = (name: string, mappings: Readonly<Record<string, string>> = {}): boolean =>
  mappings[workKey(name)]?.startsWith(REMOVED_WORK) === true

/**
 * What the download folders call this series: by the name it was made from, and by
 * those of the downloaded chapters that joined it. Under these it is remembered as removed.
 */
export function downloadNamesOf(series: Pick<Series, 'chapters' | 'downloadSource'>, folders: readonly { path: string }[]): string[] {
  const source = series.downloadSource
  const names = source && folders.some((folder) => samePath(folder.path, source.folder)) ? [source.name] : []
  for (const { absolutePath, variants } of series.chapters) for (const path of [absolutePath, ...variants.map((variant) => variant.absolutePath)]) {
    const root = path && folders.map((folder) => plainPath(folder.path)).find((folder) => plainPath(path).startsWith(`${folder}\\`))
    if (!root) continue
    // "Series\Chapter 12", or "Series - Ch 12.cbz" beside others. "Chapter 12.cbz" says nothing: then the folder is the series.
    const [file, above] = path.split(/[\\/]+/).slice(root.split('\\').length).reverse()
    names.push(above ?? (seriesTitleFromDownloadFile(file) || root.slice(root.lastIndexOf('\\') + 1)))
  }
  return [...new Set(names.filter(Boolean))]
}

/**
 * The chapters of an event that count. The files of a work that was removed stay on
 * disk, and must neither bring it back at the next start nor pour into another work
 * of its name. What was downloaded after that counts, also when the app was closed then.
 */
export function arrivedSinceRemoval(event: DownloadSeriesEvent, mappings: Readonly<Record<string, string>> = {}): DownloadChapter[] {
  if (!wasRemoved(event.name, mappings)) return event.chapters
  const removedAt = Number(mappings[workKey(event.name)].slice(REMOVED_WORK.length)) || Number.POSITIVE_INFINITY
  return event.chapters.filter((chapter) => (chapter.arrivedAt ?? 0) > removedAt)
}

/**
 * Match a downloader series name to a library series.
 * Only a remembered choice, the series' own `folder` or the very same name acts
 * alone. A name that merely contains the other one is asked about once; the
 * answer is remembered.
 */
export function matchDownloadSeries(
  name: string,
  series: readonly DownloadSeriesRef[],
  mappings: Readonly<Record<string, string>> = {},
  folder?: string
): DownloadMatch {
  const key = workKey(name)
  if (!key) return { kind: 'none' }
  const byId = new Map(series.map((item) => [item.id, item]))
  const mapped = mappings[key]
  if (mapped && byId.has(mapped)) return { kind: 'mapped', seriesId: mapped }
  // Added by hand from this very folder: it is this work, whatever it is called now.
  const own = folder ? series.filter((item) => samePath(item.rootPath, folder)) : []
  if (own.length === 1) return { kind: 'exact', seriesId: own[0].id }

  const exact = series.filter((item) => namesOf(item).includes(key))
  if (exact.length === 1) return { kind: 'exact', seriesId: exact[0].id }
  if (exact.length > 1) return { kind: 'ambiguous', candidates: exact.slice(0, 8) }

  // "tokyoghoulrev2" contains "tokyoghoulre": a very short key would match half the shelf.
  if (key.length < 4) return { kind: 'none' }
  const similar = series.filter((item) => namesOf(item).some((other) => other.length >= 4 && (other.includes(key) || key.includes(other))))
  return similar.length ? { kind: 'ambiguous', candidates: similar.slice(0, 8), similar: true } : { kind: 'none' }
}

/** Every folder that is looked through. The one the app saves in is among them, whether somebody added it or not. */
export function foldersToWatch({ downloadFolders = [], webDownloadFolder }: { downloadFolders?: DownloadFolder[]; webDownloadFolder?: string }): DownloadFolder[] {
  if (!webDownloadFolder || downloadFolders.some((folder) => samePath(folder.path, webDownloadFolder))) return downloadFolders
  return [...downloadFolders, { path: webDownloadFolder, layout: 'series', own: true }]
}

/** Keep only well-formed download folder records; malformed ones are dropped. */
export function normalizeDownloadFolders(raw: unknown): DownloadFolder[] {
  if (!Array.isArray(raw)) return []
  const folders: DownloadFolder[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    const path = typeof record.path === 'string' ? record.path.trim() : ''
    if (!path) continue
    const key = path.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    folders.push({ path, layout: record.layout === 'flat' ? 'flat' : 'series' })
    if (folders.length >= MAX_DOWNLOAD_FOLDERS) break
  }
  return folders
}

/** Leave out empty/duplicate aliases; used by the library store and the settings dialog. */
export function normalizeAliases(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const aliases: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const alias = item.trim().slice(0, 100)
    if (!alias) continue
    const key = alias.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    aliases.push(alias)
    if (aliases.length >= 20) break
  }
  return aliases
}

/** Other names as they stand in one field, with commas between them. One that has a comma itself, "No Game, No Life", stays whole while nobody changes it. */
export function typedAliases(text: string, before: readonly string[] = []): string[] {
  const names = text.split(',').map((name) => name.trim())
  for (const name of before) {
    const parts = name.split(',').map((part) => part.trim())
    const at = parts.length < 2 ? -1 : names.findIndex((_, index) => parts.every((part, offset) => names[index + offset] === part))
    if (at >= 0) names.splice(at, parts.length, name)
  }
  return normalizeAliases(names)
}

import { existsSync, mkdirSync, promises as fsp, readdirSync, renameSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { coversNamedIn } from './covers'
import { worksOf } from './backup/join-library'
import { CarriedFields } from './library-carry'
import { isLibraryFile, LibraryCopies, type CopyFile } from './library-copies'
import { splitNovelFile } from '../shared/novel'
import { chapterKindOfFile } from '../shared/scan-rules'
import type { SourceId } from '../shared/sources'
import type { LibraryCopy } from '../shared/types'
import { isShelved } from '../shared/web-series'
import { MOST_AWAY } from '../shared/away-chapters'
import { normalizeAliases } from '../shared/download-folders'
import { normalizeEditionFolders } from '../shared/editions'
import { MOST_FOLDERS } from '../shared/more-folders'
import { normalizeAniListMetadata } from '../shared/anilist'
import { isWorkKind, readKnownKind } from '../shared/kinds'
import { readWorkView } from '../shared/work-view'
import { pairFacts } from '../shared/page-facts'
import { readSides } from '../shared/page-sides'
import { emptyLibrary, type Bookmark, type Chapter, type ChapterKind, type Library, type LibraryRecoveryInfo, type Series, type Spot, type Variant } from '../shared/types'
import { isSourceId, type FollowedWork } from '../shared/sources'
import { readNews, readSeen } from '../shared/new-chapters'
import {
  backupPaths,
  isMissingError,
  isSafeGeneration,
  MAX_GENERATION,
  readTextWithRetry,
  writeTextDurablySync,
  type DurableWriteOptions
} from './fs-safe'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback)
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const numList = (value: unknown): number[] | undefined =>
  Array.isArray(value) ? value.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : undefined
const nonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** Entries that cannot be read are left out of the in-memory library, but never silently. */
interface NormalizationReport {
  warnings: string[]
  /** Which entry of a list in the file became which entry of the library, for library-carry.ts. */
  became: Map<object, object>
}

const newReport = (): NormalizationReport => ({ warnings: [], became: new Map() })

const reportWarning = (report: NormalizationReport | undefined, message: string): void => {
  report?.warnings.push(message)
}

const noted = <T extends object>(report: NormalizationReport | undefined, raw: object, read: T): T => {
  report?.became.set(raw, read)
  return read
}

/** What the name of a file says it is; null for a web address and for names that say nothing. */
function kindFromName(file: string): ChapterKind | null {
  if (/^https?:\/\//i.test(file)) return null
  return /\.(?:epub|txt)$/i.test(splitNovelFile(file)?.name ?? '') ? 'text' : chapterKindOfFile(file)
}

/**
 * Only non-PDF kinds are stored; a missing kind means 'pdf' (older libraries).
 * A visit to an older version removes the kinds it does not know: those are
 * learned again from the file's name.
 */
const kindField = (value: unknown, file: string): { kind?: ChapterKind } => {
  const kind = value === 'zip' || value === 'images' || value === 'text' ? value : kindFromName(file)
  return kind && kind !== 'pdf' ? { kind } : {}
}

/** Also a site that only a newer version knows: here it counts like one that was removed, and what was read there stays. */
const isSiteName = (value: unknown): value is SourceId => isSourceId(value) || (typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,40}$/.test(value))

function normalizeVariant(raw: unknown, report?: NormalizationReport): Variant | null {
  if (!isObject(raw) || !nonEmptyString(raw.name) || !nonEmptyString(raw.file)) {
    reportWarning(report, 'a chapter edition was incomplete')
    return null
  }
  return noted(report, raw, {
    name: raw.name,
    file: raw.file,
    ...kindField(raw.kind, raw.file),
    pageCount: num(raw.pageCount),
    widePages: numList(raw.widePages),
    ...pairFacts({ sides: readSides(raw.sides), pairedFrom: numList(raw.pairedFrom) }),
    ...(typeof raw.absolutePath === 'string' && raw.absolutePath ? { absolutePath: raw.absolutePath } : {})
  })
}

function normalizeChapter(raw: unknown, report?: NormalizationReport): Chapter | null {
  if (!isObject(raw) || !nonEmptyString(raw.key) || !nonEmptyString(raw.file)) {
    reportWarning(report, 'a chapter was incomplete')
    return null
  }
  return noted(report, raw, {
    key: raw.key,
    number: num(raw.number) ?? Number.NaN,
    label: str(raw.label, raw.key),
    file: raw.file,
    ...kindField(raw.kind, raw.file),
    ...(typeof raw.absolutePath === 'string' && raw.absolutePath ? { absolutePath: raw.absolutePath } : {}),
    ...(typeof raw.volume === 'string' && raw.volume ? { volume: raw.volume.slice(0, 80) } : {}),
    ...(raw.kept === true ? { kept: true as const } : {}),
    variants: Array.isArray(raw.variants)
      ? raw.variants.map((variant) => normalizeVariant(variant, report)).filter((v): v is Variant => !!v)
      : [],
    pageCount: num(raw.pageCount),
    widePages: numList(raw.widePages),
    ...pairFacts({ sides: readSides(raw.sides), pairedFrom: numList(raw.pairedFrom) })
  })
}

/** A download folder origin must carry all three fields; anything else is dropped. */
function normalizeDownloadSource(raw: unknown): Series['downloadSource'] {
  if (!isObject(raw)) return undefined
  if (typeof raw.folder !== 'string' || !raw.folder || typeof raw.name !== 'string' || !raw.name) return undefined
  return {
    folder: raw.folder,
    layout: raw.layout === 'flat' ? 'flat' : 'series',
    name: raw.name
  }
}

function normalizeSeries(raw: unknown, report?: NormalizationReport): Series | null {
  if (!isObject(raw) || !nonEmptyString(raw.id) || !nonEmptyString(raw.rootPath)) {
    reportWarning(report, 'a work was incomplete')
    return null
  }
  const editions = normalizeEditionFolders(raw.editions)
  if (raw.editions !== undefined && (!Array.isArray(raw.editions) || editions.length !== raw.editions.length)) {
    reportWarning(report, 'an edition folder record was incomplete')
  }
  const anilist = normalizeAniListMetadata(raw.anilist)
  if (raw.anilist !== undefined && !anilist) reportWarning(report, 'the AniList information was incomplete')
  const aliases = normalizeAliases(raw.aliases)
  const folders = Array.isArray(raw.folders) ? [...new Set(raw.folders.filter(nonEmptyString))].slice(0, MOST_FOLDERS) : []
  const downloadSource = normalizeDownloadSource(raw.downloadSource)
  const volumeMapSource = raw.volumeMapSource === 'known' || raw.volumeMapSource === 'wikipedia'
    ? raw.volumeMapSource
    : undefined
  const workKind = readKnownKind(raw.workKind)
  const view = readWorkView(raw.view)
  const newChapters = Array.isArray(raw.newChapters)
    ? [...new Set(raw.newChapters.filter((key): key is string => typeof key === 'string' && key.length > 0))].slice(0, 5000)
    : []
  const chaptersAt = num(raw.chaptersAt)
  const away = Array.isArray(raw.away) ? raw.away.map((chapter) => normalizeChapter(chapter, report)).filter((c): c is Chapter => !!c).slice(0, MOST_AWAY) : []
  return noted<Series>(report, raw, {
    id: raw.id,
    title: str(raw.title, 'Untitled'),
    rootPath: raw.rootPath,
    volumeMap: numList(raw.volumeMap) ?? null,
    ...(volumeMapSource ? { volumeMapSource } : {}),
    ...(raw.volumesByNumber === true ? { volumesByNumber: true } : {}),
    spreadOffset: raw.spreadOffset === true,
    readingDirection: raw.readingDirection === 'ltr' ? 'ltr' : 'rtl',
    chapters: Array.isArray(raw.chapters)
      ? raw.chapters.map((chapter) => normalizeChapter(chapter, report)).filter((c): c is Chapter => !!c)
      : [],
    ...(away.length ? { away } : {}),
    ...(editions.length ? { editions } : {}),
    ...(folders.length ? { folders } : {}),
    ...(aliases.length ? { aliases } : {}),
    ...(newChapters.length ? { newChapters } : {}),
    ...(chaptersAt !== undefined ? { chaptersAt } : {}),
    ...(raw.askedEarlier === true ? { askedEarlier: true } : {}),
    ...(downloadSource ? { downloadSource } : {}),
    ...(workKind ? { workKind } : {}),
    ...(view ? { view } : {}),
    addedAt: num(raw.addedAt) ?? Date.now(),
    preferredVariants: isObject(raw.preferredVariants)
      ? Object.fromEntries(Object.entries(raw.preferredVariants).filter((e): e is [string, string] => typeof e[1] === 'string'))
      : undefined,
    ...(isObject(raw.awayCovers) ? { awayCovers: Object.fromEntries(Object.entries(raw.awayCovers)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')) } : {}),
    customCovers: isObject(raw.customCovers)
      ? Object.fromEntries(Object.entries(raw.customCovers).filter((e): e is [string, string] => /^\d+$/.test(e[0]) && typeof e[1] === 'string'))
      : undefined,
    ...(anilist ? { anilist } : {}),
    ...normalizeWebOrigin(raw.web, report)
  })
}

/** Where a work was read before it went to another site, with the chapter that somebody showed then. */
function normalizeFormerSite(raw: unknown): Partial<Pick<NonNullable<Series['web']>, 'before'>> {
  if (!isObject(raw) || !isSiteName(raw.sourceId) || !nonEmptyString(raw.url) || !/^https?:\/\//i.test(raw.url)) return {}
  const { shown } = raw
  return {
    before: {
      sourceId: raw.sourceId, url: raw.url, at: num(raw.at) ?? 0,
      ...(isObject(shown) && nonEmptyString(shown.key) && nonEmptyString(shown.url) ? { shown: { key: shown.key, url: shown.url } } : {})
    }
  }
}

/** Where a web work comes from. Without a site and an address the series cannot be read. */
function normalizeWebOrigin(raw: unknown, report?: NormalizationReport): Pick<Series, 'web'> {
  if (raw === undefined) return {}
  if (!isObject(raw) || !isSiteName(raw.sourceId) || !nonEmptyString(raw.url) || !/^https?:\/\//i.test(raw.url)) {
    reportWarning(report, 'the site of a web series was incomplete')
    return {}
  }
  return {
    web: {
      sourceId: raw.sourceId,
      url: raw.url,
      ...(nonEmptyString(raw.title) ? { title: raw.title.slice(0, 300) } : {}),
      thumbnail: nonEmptyString(raw.thumbnail) ? raw.thumbnail : null,
      shelved: raw.shelved === true,
      checkedAt: num(raw.checkedAt) ?? 0,
      ...(raw.completed === true ? { completed: true } : {}),
      ...(num(raw.offHomeAt) ? { offHomeAt: num(raw.offHomeAt) } : {}),
      ...normalizeFormerSite(raw.before),
      ...(raw.partial === true ? { partial: true as const } : {})
    }
  }
}

/** Drop malformed bookmarks; a missing createdAt becomes 0 so old entries sort first. */
function normalizeBookmark(raw: unknown, report?: NormalizationReport, seriesId = ''): Bookmark | null {
  const where = seriesId ? ` in "${seriesId}"` : ''
  if (!isObject(raw)) {
    reportWarning(report, `a bookmark${where} was incomplete`)
    return null
  }
  if (typeof raw.id !== 'string' || raw.id === '') {
    reportWarning(report, `a bookmark${where} had no id`)
    return null
  }
  if (typeof raw.chapterKey !== 'string' || raw.chapterKey === '') {
    reportWarning(report, `bookmark "${raw.id}"${where} had no chapter`)
    return null
  }
  const page = num(raw.page)
  if (page === undefined || page < 1) {
    reportWarning(report, `bookmark "${raw.id}"${where} had an invalid page`)
    return null
  }
  const share = num(raw.share)
  return noted(report, raw, {
    id: raw.id,
    chapterKey: raw.chapterKey,
    page: Math.round(page),
    ...(share !== undefined && share > 0 && share <= 1 ? { share } : {}),
    variant: typeof raw.variant === 'string' && raw.variant !== '' ? raw.variant : null,
    createdAt: num(raw.createdAt) ?? 0
  })
}

/** A place in a work, whose chapter is known. */
function readSpot(raw: Record<string, unknown>, chapterKey: string): Spot {
  const share = num(raw.share)
  return {
    chapterKey,
    page: Math.max(1, Math.round(num(raw.page) ?? 1)),
    ...(share !== undefined && share > 0 && share <= 1 ? { share } : {}),
    variant: typeof raw.variant === 'string' ? raw.variant : null
  }
}

/** Accept anything and return a well-formed Library. JSON turns NaN into null; restore it. */
export function normalizeLibrary(raw: unknown, report?: NormalizationReport): Library {
  const library = emptyLibrary()
  if (!isObject(raw)) return library
  if (Array.isArray(raw.series)) {
    library.series = raw.series.map((series) => normalizeSeries(series, report)).filter((s): s is Series => !!s)
  }
  if (isObject(raw.progress)) {
    for (const [id, value] of Object.entries(raw.progress)) {
      if (!isObject(value) || typeof value.chapterKey !== 'string') {
        reportWarning(report, `reading progress for "${id}" was incomplete`)
        continue
      }
      library.progress[id] = {
        ...readSpot(value, value.chapterKey),
        updatedAt: num(value.updatedAt) ?? 0,
        ...(value.glance === true ? { glance: true as const } : {}),
        ...(isObject(value.other) && nonEmptyString(value.other.chapterKey) ? { other: readSpot(value.other, value.other.chapterKey) } : {})
      }
    }
  }
  if (isObject(raw.read)) {
    for (const [id, keys] of Object.entries(raw.read)) {
      if (!Array.isArray(keys)) {
        reportWarning(report, `the read list for "${id}" was not a list`)
        continue
      }
      const valid = keys.filter((k): k is string => typeof k === 'string')
      if (valid.length !== keys.length) {
        const skipped = keys.length - valid.length
        reportWarning(report, `the read list for "${id}" skipped ${skipped} invalid chapter key${skipped === 1 ? '' : 's'}`)
      }
      library.read[id] = valid
    }
  }
  if (isObject(raw.bookmarks)) {
    for (const [id, list] of Object.entries(raw.bookmarks)) {
      if (!Array.isArray(list)) {
        reportWarning(report, `the bookmark list for "${id}" was not a list`)
        continue
      }
      const bookmarks = list.map((bookmark) => normalizeBookmark(bookmark, report, id)).filter((b): b is Bookmark => !!b)
      if (bookmarks.length) library.bookmarks[id] = bookmarks
    }
  }
  if (isObject(raw.readerPrefs)) {
    const prefs = raw.readerPrefs
    if (prefs.mode === 'spread' || prefs.mode === 'single' || prefs.mode === 'vertical') library.readerPrefs.mode = prefs.mode
    if (prefs.fit === 'height' || prefs.fit === 'width' || prefs.fit === 'original') library.readerPrefs.fit = prefs.fit
    const zoom = num(prefs.zoom)
    if (zoom && zoom >= 0.25 && zoom <= 5) library.readerPrefs.zoom = zoom
  }
  if (Array.isArray(raw.followed)) {
    for (const entry of raw.followed) {
      const followed = normalizeFollowedWork(entry, report)
      if (followed) library.followed.push(followed)
    }
  }
  library.news = readNews(raw.news)
  return library
}

/** A followed work needs a known source, a url and a title; anything else is skipped with a warning. */
function normalizeFollowedWork(raw: unknown, report?: NormalizationReport): FollowedWork | null {
  if (!isObject(raw) || !isSiteName(raw.sourceId) || !nonEmptyString(raw.url) || !nonEmptyString(raw.title)) {
    reportWarning(report, 'a followed work was incomplete and was skipped')
    return null
  }
  const thumbnail = nonEmptyString(raw.thumbnail) ? raw.thumbnail : null
  const followedAt = num(raw.followedAt) ?? 0
  const seen = readSeen(raw.seen)
  const checkedAt = num(raw.checkedAt)
  return noted(report, raw, {
    sourceId: raw.sourceId, url: raw.url, title: raw.title, ...(isWorkKind(raw.kind) ? { kind: raw.kind } : {}), thumbnail, followedAt,
    ...(seen?.length ? { seen } : {}), ...(checkedAt ? { checkedAt } : {}), ...(raw.completed === true ? { completed: true as const } : {})
  })
}

/* ---------- persistence schema validation ---------- */

export interface StoredLibrary {
  library: Library
  generation: number
  /** True when the app deliberately saved an empty shelf (last series removed). */
  intentionalEmpty: boolean
  seriesCount: number
  savedAt?: number
  /** What could not be read and is not shown (never silently). */
  warnings: string[]
  /** For library-carry.ts, which keeps all of that for the version that can read it. */
  became: ReadonlyMap<object, object>
}

export type LibraryInspection = { ok: true; value: StoredLibrary } | { ok: false; reason: string; newer?: boolean }

const fail = (reason: string): LibraryInspection => ({ ok: false, reason })

/**
 * Is this a library? Its frame has to be whole: the version, the list of works,
 * and as many of them as the file says. What a single value says is another
 * matter. This version is the old one for every later version, and those give
 * fields new words and shapes: a value nobody here knows is read as not set, and a
 * work or chapter without something this version needs is not shown. Neither makes
 * a library damaged, and library-carry.ts keeps both.
 */
export function inspectStoredLibrary(raw: unknown): LibraryInspection {
  if (!isObject(raw)) return fail('the top level is not an object')
  if (typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version > 1) {
    return { ok: false, reason: 'a newer Manga Shelf saved it', newer: true }
  }
  if (raw.version !== 1) return fail('the version is missing or unknown')
  if (!Array.isArray(raw.series)) return fail('the series list is missing')
  if (typeof raw.seriesCount === 'number' && raw.seriesCount !== raw.series.length) {
    return fail(`the file says ${raw.seriesCount} series but contains ${raw.series.length}`)
  }

  const report = newReport()
  const library = normalizeLibrary(raw, report)
  const intentionalEmpty = raw.intentionalEmpty === true
  if (raw.series.length && !library.series.length && !intentionalEmpty) return fail('none of its series could be read')
  return {
    ok: true,
    value: {
      library,
      generation: isSafeGeneration(raw.generation) ? raw.generation : 0,
      intentionalEmpty,
      seriesCount: library.series.length,
      savedAt: num(raw.savedAt),
      ...report
    }
  }
}

/**
 * What the window hands over to be saved was made by this version, so there every
 * odd value is a mistake: the reason to refuse it, or null.
 */
function problemToSave(raw: unknown): string | null {
  const fail = (reason: string): string => reason
  if (!isObject(raw)) return fail('the top level is not an object')
  if (raw.version !== 1) return fail('the version is missing or unknown')
  if (!Array.isArray(raw.series)) return fail('the series list is missing')

  for (let index = 0; index < raw.series.length; index++) {
    const series = raw.series[index]
    const at = `series[${index}]`
    if (!isObject(series)) return fail(`${at} is not an object`)
    if (!nonEmptyString(series.id)) return fail(`${at}.id is missing`)
    if (typeof series.title !== 'string') return fail(`${at}.title is missing`)
    if (!nonEmptyString(series.rootPath)) return fail(`${at}.rootPath is missing`)
    if (!Array.isArray(series.chapters)) return fail(`${at}.chapters is missing`)
    if (series.readingDirection !== undefined && series.readingDirection !== 'rtl' && series.readingDirection !== 'ltr') {
      return fail(`${at}.readingDirection is invalid`)
    }
    if (series.spreadOffset !== undefined && typeof series.spreadOffset !== 'boolean') return fail(`${at}.spreadOffset is invalid`)
    if (series.volumeMap !== undefined && series.volumeMap !== null && !Array.isArray(series.volumeMap)) {
      return fail(`${at}.volumeMap is invalid`)
    }
    if (series.volumeMapSource !== undefined
      && series.volumeMapSource !== 'known' && series.volumeMapSource !== 'wikipedia'
      return fail(`${at}.volumeMapSource is invalid`)
    }
    if (series.folders !== undefined && (!Array.isArray(series.folders) || !series.folders.every(nonEmptyString))) return fail(`${at}.folders is invalid`)
    if (series.editions !== undefined) {
      if (!Array.isArray(series.editions)) return fail(`${at}.editions is invalid`)
      for (let editionIndex = 0; editionIndex < series.editions.length; editionIndex++) {
        const edition = series.editions[editionIndex]
        const editionAt = `${at}.editions[${editionIndex}]`
        if (!isObject(edition) || !nonEmptyString(edition.name) || !nonEmptyString(edition.path)) {
          return fail(`${editionAt} is incomplete`)
        }
      }
    }
    for (let chapterIndex = 0; chapterIndex < series.chapters.length; chapterIndex++) {
      const chapter = series.chapters[chapterIndex]
      const chapterAt = `${at}.chapters[${chapterIndex}]`
      if (!isObject(chapter)) return fail(`${chapterAt} is not an object`)
      if (!nonEmptyString(chapter.key)) return fail(`${chapterAt}.key is missing`)
      if (!nonEmptyString(chapter.file)) return fail(`${chapterAt}.file is missing`)
      if (chapter.variants !== undefined) {
        if (!Array.isArray(chapter.variants)) return fail(`${chapterAt}.variants is invalid`)
        for (let variantIndex = 0; variantIndex < chapter.variants.length; variantIndex++) {
          const variant = chapter.variants[variantIndex]
          const variantAt = `${chapterAt}.variants[${variantIndex}]`
          if (!isObject(variant) || !nonEmptyString(variant.name) || !nonEmptyString(variant.file)) {
            return fail(`${variantAt} is incomplete`)
          }
        }
      }
    }
  }

  if (raw.progress !== undefined && !isObject(raw.progress)) return fail('the progress map is invalid')
  if (raw.read !== undefined && !isObject(raw.read)) return fail('the read map is invalid')
  if (raw.bookmarks !== undefined && !isObject(raw.bookmarks)) return fail('the bookmarks map is invalid')
  if (raw.readerPrefs !== undefined && !isObject(raw.readerPrefs)) return fail('the reader preferences are invalid')
  return null
}

/** The file is whole, but only a newer version can read it. It is never moved aside or replaced. */
export class NewerLibraryError extends Error {
  constructor() {
    super('This library was saved by a newer Manga Shelf, so this version does not change it.')
    this.name = 'NewerLibraryError'
  }
}

function readStored(raw: unknown): StoredLibrary {
  const inspected = inspectStoredLibrary(raw)
  if (inspected.ok) return inspected.value
  throw inspected.newer ? new NewerLibraryError() : new Error(`This is not a valid Manga Shelf library: ${inspected.reason}.`)
}

export const parseStoredLibrary = (text: string): StoredLibrary => readStored(JSON.parse(text))

/** A library as text, and beside it what this version does not understand of it. */
export interface ReadLibrary {
  stored: StoredLibrary
  carried: CarriedFields
}

/** Reads the text of a library, from a copy of this one or from a backup. Throws for what is none, and NewerLibraryError for one that only a newer version can read. `revive`: as JSON.parse has it. */
export function readLibrary(text: string, revive?: (key: string, value: unknown) => unknown): ReadLibrary {
  const raw: unknown = JSON.parse(text, revive)
  const stored = readStored(raw)
  return { stored, carried: new CarriedFields(raw, stored.library, stored.became) }
}

/** What a file is worth: how many works it holds, or null when it cannot be opened, or only by a newer version. */
function worksIn(text: string): number | 'newer' | null {
  try {
    return parseStoredLibrary(text).library.series.length
  } catch (error) {
    return error instanceof NewerLibraryError ? 'newer' : null
  }
}

/** A save may never write a structurally invalid library. */
export class LibraryValidationError extends Error {
  constructor(readonly reason: string) {
    super(`Manga Shelf did not save this change because the library data is incomplete (${reason}). Your existing library was not changed.`)
    this.name = 'LibraryValidationError'
  }
}

export function prepareLibraryForSave(raw: unknown): Library {
  const problem = problemToSave(raw)
  if (problem) throw new LibraryValidationError(problem)
  return normalizeLibrary(raw)
}

/** The main process refuses to replace a non-empty shelf with an empty one unless asked. */
export class LibraryEmptySaveError extends Error {
  constructor(readonly previousSeries: number) {
    super('Manga Shelf did not save an empty library over your existing shelf. Remove the last series again to confirm an empty library.')
    this.name = 'LibraryEmptySaveError'
  }
}

export class LibrarySaveBlockedError extends Error {
  constructor(message = 'Your library file is damaged, so it was not changed. Use the recovery screen to open its folder or start a new empty library.') {
    super(message)
    this.name = 'LibrarySaveBlockedError'
  }
}

const readGeneration = (text: string): number | undefined => {
  try {
    const raw: unknown = JSON.parse(text)
    // Only a structurally valid library can claim a newer generation. A
    // damaged file must not block every future save with a fake high number,
    // and a generation at/above the safe bound is renormalised by the store.
    if (!inspectStoredLibrary(raw).ok || !isObject(raw)) return undefined
    return isSafeGeneration(raw.generation) ? raw.generation : undefined
  } catch {
    return undefined
  }
}

/**
 * The next generation is always safe. A stored counter at the bound (or
 * malformed) is replaced by a timestamp-based counter, which is still far
 * below MAX_GENERATION, so saving continues instead of wedging.
 */
const nextGeneration = (current: number): number => {
  if (!isSafeGeneration(current)) return Math.max(1, Math.min(Date.now(), MAX_GENERATION - 1))
  const next = current + 1
  return isSafeGeneration(next) ? next : Math.max(1, Math.min(Date.now(), MAX_GENERATION - 1))
}

const serializeLibrary = (library: Library, generation: number, intentionalEmpty: boolean, savedAt = Date.now()): string => {
  const payload: Record<string, unknown> = {
    ...library,
    generation,
    savedAt,
    seriesCount: library.series.length
  }
  // Also when works stay in the file that only another version can read: the shelf was emptied on purpose.
  if (intentionalEmpty) payload.intentionalEmpty = true
  return JSON.stringify(payload, null, 1)
}

const WHY: Record<CopyFile['kind'], LibraryCopy['why']> = { recent: 'recent', day: 'day', version: 'update', replaced: 'replaced', aside: 'aside' }
/** When one state was kept for several reasons, the last of these says most about it. */
const TELLING: LibraryCopy['why'][] = ['recent', 'aside', 'day', 'update', 'replaced']

interface ReadCopy { file: CopyFile; text: string; stored: StoredLibrary; savedAt: number; state: string }
/** What a copy is chosen by: the file it lay in when the list was made, and the save it holds. The rolling copies move on, their names stay. */
const copyId = ({ file, state }: ReadCopy): string => `${file.name} ${state}`
const partsOfId = (id: string): { name: string; state: string } => ({ name: id.split(' ', 1)[0], state: id.replace(/^\S* ?/, '') })

const describeAge = (ageMs: number): string => {
  const minutes = Math.floor(ageMs / 60_000)
  if (minutes < 1) return 'less than a minute ago'
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

const describeBackupDate = (ageMs: number): string =>
  // The sentence around it is English: an Arabic Windows would put its own digits and calendar into it.
  new Date(Date.now() - ageMs).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })

/** A non-blocking, human-readable summary of what is not shown. All of it is written back with every save (library-carry.ts). */
const warningNotice = (warnings: string[]): string | undefined => {
  if (!warnings.length) return undefined
  const times = new Map<string, number>()
  for (const warning of warnings) times.set(warning, (times.get(warning) ?? 0) + 1)
  const all = [...times].map(([warning, count]) => (count > 1 ? `${warning}, ${count} times` : warning))
  const shown = all.slice(0, 3).join('; ')
  const more = all.length > 3 ? `; and ${all.length - 3} more` : ''
  return `Some saved data could not be read by this version and was skipped (${shown}${more}). It stays in the file, and the rest of your library is as it was.`
}

export interface LoadedLibrary {
  library: Library
  /** True when a validated backup was used because the main file was damaged. */
  recovered: boolean
  /** A short, non-blocking message for the window. */
  notice?: string
  /** Set when no usable library exists; the renderer must show a blocking screen. */
  recovery?: LibraryRecoveryInfo
}

/**
 * library.json could not be read (locked, permissions, I/O) but it was not
 * corrupt. The renderer must not save an empty library over it; it shows a
 * "try again" screen instead.
 */
export class LibraryUnreadableError extends Error {
  constructor(readonly cause?: unknown) {
    super('Your library could not be read, so it has not been changed. Close any program using it, then try again.')
    this.name = 'LibraryUnreadableError'
  }
}

export interface LibraryStoreOptions {
  /** Test seam: replace the synchronous text read (defaults to fs.readFileSync). */
  readText?: (path: string) => string
  /** Test seam: replace the pause between read retries. */
  wait?: (ms: number) => void
  /** Test seam: extra durable-write options (io, beforeRename, afterRename). */
  writeOptions?: Partial<DurableWriteOptions>
  /** This version of the app: before it opens a library for the first time, a copy of it is kept. */
  appVersion?: string
  /** How far apart the rolling copies are at least (default ten minutes). */
  copyEveryMs?: number
  now?: () => number
}

const COPY_EVERY_MS = 10 * 60_000

export interface LibrarySaveOptions {
  /** The renderer explicitly removed the last series; an empty payload may replace a non-empty library. */
  allowEmpty?: boolean
}

interface BackupCandidate {
  path: string
  text: string
  parsed: StoredLibrary
  ageMs: number
}

/**
 * library.json in userData, written atomically with up to three validated
 * backup generations. One commit protocol serves the async and quit-time
 * saves; saves carry a monotonic generation so an older snapshot can never
 * land after a newer one.
 *
 * The rolling copies move on at most every ten minutes: they are there for the
 * mistake that is noticed a little later, not for the last page turn (the main
 * file itself is replaced in one step and read back). Copies from further back
 * are in library-copies.ts.
 */
export class LibraryStore {
  readonly file: string
  readonly directory: string
  private queue: Promise<void> = Promise.resolve()
  /** Increments on every save, including saveSync; older async writes are abandoned. */
  private writeSequence = 0
  private generation = 0
  private lastSeriesCount: number | null = null
  private state: 'unloaded' | 'ready' | 'blocked' | 'unreadable' = 'unloaded'
  private recoveryInfo: LibraryRecoveryInfo | null = null
  /** Legacy unmarked empty main: the user must choose between its backup and keeping it empty. */
  private pendingEmptyChoice: { text: string; backup: BackupCandidate | null } | null = null
  /** What a newer version put into the file, given back with every save. */
  private carried = new CarriedFields()
  private readonly copies: LibraryCopies
  /** An older copy was put in place: the window still holds the library from before, and may only save again once it has loaded this one. */
  private replaced = false
  /** The copy that was put in place last, and the file as it was written then: as long as nothing changed, there is no state of its own to keep. */
  private putBack: { id: string; text: string } | null = null
  /** When the rolling copies last moved on because works were taken out. */
  private keptBeforeRemoval = Number.NEGATIVE_INFINITY
  /** What the main file was last seen to hold, so a page turn does not read the whole library again to count it. */
  private seen: { text: string; series: number; generation: number; savedAt?: number } | null = null

  constructor(directory: string, private readonly options: LibraryStoreOptions = {}) {
    this.directory = directory
    this.file = join(directory, 'library.json')
    this.copies = new LibraryCopies(directory, { isValid: (text) => this.isValidText(text), isNewer: (text) => worksIn(text) === 'newer', now: options.now })
  }

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private read(path: string): string {
    return readTextWithRetry(path, { read: this.options.readText, wait: this.options.wait })
  }

  private isValidText = (text: string): boolean => {
    try {
      parseStoredLibrary(text)
      return true
    } catch {
      return false
    }
  }

  /** The window works with this library from now on, so what it saves belongs to it. */
  loadForWindow(): LoadedLibrary {
    this.replaced = false
    return this.load()
  }

  load(): LoadedLibrary {
    this.recoveryInfo = null
    this.pendingEmptyChoice = null
    let mainText: string | null = null
    try {
      mainText = this.read(this.file)
    } catch (error) {
      // A missing file is a normal first run. Anything else (EBUSY, EPERM,
      // EACCES, EIO) is treated as "temporarily unavailable", never corruption.
      if (!isMissingError(error) || existsSync(this.file)) {
        this.state = 'unreadable'
        throw new LibraryUnreadableError(error)
      }
      mainText = null
    }

    if (mainText !== null) {
      if (mainText.trim() === '') {
        this.quarantine()
        const backup = this.loadBackup()
        if (backup) return this.recover(backup)
        return this.blocked('The library file was empty, and no backup could be read.')
      }

      let raw: unknown
      let parsed: StoredLibrary
      try {
        raw = JSON.parse(mainText)
        parsed = readStored(raw)
      } catch (error) {
        if (error instanceof NewerLibraryError) return this.newer()
        console.error('library.json did not pass its schema check', error)
        // Every letter of it is there, so it was no accident of the disk that made it unreadable. The state from a moment
        // ago may take its place; one of another day only when the person chooses it. Until then the file stays where it
        // is: once it were gone, the next start would take what it finds.
        const isWhole = isObject(raw) && raw.version === 1
        const backup = this.loadBackup({ isWhole })
        if (!isWhole || (backup && backup !== 'newer')) this.quarantine()
        if (backup) return this.recover(backup)
        return this.blocked('The library file was damaged, and no backup could be read.')
      }

      // A parseable but emptied file is suspicious. An intentional "removed
      // last series" save writes an intentionalEmpty marker. A legacy empty
      // file without it is a recovery situation: offer the backup or the empty
      // library, but never silently replace it either way.
      if (parsed.library.series.length === 0 && !parsed.intentionalEmpty) {
        this.generation = Math.max(this.generation, parsed.generation)
        const backup = this.loadBackup({ fits: (stored) => stored.library.series.length > 0 })
        return this.emptyChoice(mainText, backup === 'newer' ? null : backup)
      }

      this.carried = new CarriedFields(raw, parsed.library, parsed.became)
      const { appVersion } = this.options
      if (appVersion && parsed.library.series.length) this.copies.keepBeforeVersion(mainText, appVersion)
      return this.accept(parsed)
    }

    // Missing main file: recover from a validated backup before treating this
    // as a first run. A previous library may have been quarantined or deleted.
    const backup = this.loadBackup()
    if (backup) return this.recover(backup)
    if (this.hasLibraryArtifacts()) return this.blocked('The library file was missing, and no backup could be read.')
    return this.accept({ library: emptyLibrary(), generation: 0, intentionalEmpty: false, seriesCount: 0, ...newReport() })
  }

  /** True when the main file or any copy of it exists (a previous run initialised the library). */
  private hasLibraryArtifacts(): boolean {
    const base = basename(this.file)
    try {
      return readdirSync(this.directory).some((name) => isLibraryFile(name, base))
    } catch (error) {
      if (isMissingError(error)) return false
      return true
    }
  }

  /** Move a file we know is unparsable aside. Throws (blocking saves) if it cannot. */
  private quarantine(): string | null {
    const base = `${this.file}.corrupt-${Date.now()}`
    let aside = base
    for (let suffix = 1; existsSync(aside); suffix++) aside = `${base}-${suffix}`
    try {
      renameSync(this.file, aside)
      return aside
    } catch (error) {
      if (isMissingError(error)) return null
      this.state = 'unreadable'
      throw new LibraryUnreadableError(error)
    }
  }

  /**
   * Newest validated backup first: .bak, .bak2, .bak3, then the copies of the last days and
   * versions. What the person replaced on purpose is not among them. 'newer' when the newest
   * one can only be read by a newer version: older data must not quietly take its place.
   */
  private loadBackup({ fits = () => true, isWhole = false }: { fits?: (stored: StoredLibrary) => boolean; isWhole?: boolean } = {}): BackupCandidate | 'newer' | null {
    const further = isWhole ? [] : this.copies.files().filter((file) => file.kind === 'day' || file.kind === 'version').map((file) => file.path)
    for (const path of [...backupPaths(this.file, 3), ...further]) {
      let text: string
      try {
        text = this.read(path)
      } catch (error) {
        if (isMissingError(error)) continue
        console.error('A library backup could not be read', path, error)
        continue
      }
      if (text.trim() === '') continue
      let parsed: StoredLibrary
      try {
        parsed = parseStoredLibrary(text)
      } catch (error) {
        if (error instanceof NewerLibraryError) return 'newer'
        console.error('A library backup did not pass its schema check', path, error)
        continue
      }
      if (!fits(parsed)) continue
      let mtimeMs = Date.now()
      try {
        mtimeMs = statSync(path).mtimeMs
      } catch { /* use the saved timestamp below */ }
      const savedAt = parsed.savedAt !== undefined ? Math.min(parsed.savedAt, mtimeMs) : mtimeMs
      const ageMs = Math.max(0, Date.now() - savedAt)
      return { path, text, parsed, ageMs }
    }
    return null
  }

  private accept(parsed: StoredLibrary): LoadedLibrary {
    this.state = 'ready'
    this.recoveryInfo = null
    this.pendingEmptyChoice = null
    this.lastSeriesCount = parsed.library.series.length
    this.generation = Math.max(this.generation, parsed.generation)
    const notice = warningNotice(parsed.warnings)
    if (notice) console.warn(notice)
    return { library: parsed.library, recovered: false, ...(notice ? { notice } : {}) }
  }

  private recover(backup: BackupCandidate | 'newer'): LoadedLibrary {
    if (backup === 'newer') return this.newer()
    this.restore(backup.text)
    this.carried = readLibrary(backup.text).carried
    this.state = 'ready'
    this.recoveryInfo = null
    this.pendingEmptyChoice = null
    this.lastSeriesCount = backup.parsed.library.series.length
    this.generation = Math.max(this.generation, backup.parsed.generation)
    const recoveredNotice = `Your library was recovered from a backup saved ${describeAge(backup.ageMs)}. Check that your latest changes are there.`
    const notice = [recoveredNotice, warningNotice(backup.parsed.warnings)].filter(Boolean).join(' ')
    return {
      library: backup.parsed.library,
      recovered: true,
      notice
    }
  }

  /**
   * A legacy empty main without the intentional-empty marker is never
   * replaced silently. The renderer asks the user to use the backup or keep
   * the empty library; saves stay blocked until that explicit choice.
   */
  private emptyChoice(text: string, backup: BackupCandidate | null): LoadedLibrary {
    console.error('library.json is an unmarked empty library; waiting for the user to choose')
    this.state = 'blocked'
    this.pendingEmptyChoice = { text, backup }
    const backupDate = backup ? describeBackupDate(backup.ageMs) : undefined
    this.recoveryInfo = {
      blocked: true,
      folder: this.directory,
      message: backup
        ? 'Your library file is an empty shelf, but it was not marked as deliberately emptied. A backup with your series was found.'
        : 'Your library file is an empty shelf, but it was not marked as deliberately emptied, and no usable backup was found.',
      emptyLibrary: {
        canUseBackup: !!backup,
        ...(backupDate ? { backupDate } : {})
      }
    }
    return { library: emptyLibrary(), recovered: false, recovery: this.recoveryInfo }
  }

  private blocked(reason: string): LoadedLibrary {
    console.error('Library recovery is required:', reason)
    this.state = 'blocked'
    this.pendingEmptyChoice = null
    this.recoveryInfo = {
      blocked: true,
      folder: this.directory,
      message: `Your library file is damaged. Your data was kept in ${this.directory}.`,
      ...(this.listCopies().length ? { olderCopies: true as const } : {})
    }
    return { library: emptyLibrary(), recovered: false, recovery: this.recoveryInfo }
  }

  /** The file is fine, this version is too old for it. It stays where it is until the update is there. */
  private newer(): LoadedLibrary {
    this.state = 'blocked'
    this.pendingEmptyChoice = null
    this.recoveryInfo = {
      blocked: true,
      newer: true,
      folder: this.directory,
      message: 'This library was saved by a newer Manga Shelf. Nothing is wrong with it, and it has not been changed: this version is only too old to open it.'
    }
    return { library: emptyLibrary(), recovered: false, recovery: this.recoveryInfo }
  }

  private restore(text: string): void {
    try {
      writeTextDurablySync(this.file, text, {
        ...this.options.writeOptions,
        backup: false,
        validate: this.isValidText
      })
    } catch (error) {
      // The library is in memory and a backup is still there; the next save retries.
      console.error('Could not restore library.json from its backup', error)
    }
  }

  private ensureReadyForSave(): void {
    if (this.replaced) throw new LibrarySaveBlockedError('An older copy of your library was put in place. This change belongs to the one before it.')
    if (this.state === 'unloaded') this.load()
    if (this.state === 'ready') return
    if (this.state === 'unreadable') {
      throw new LibrarySaveBlockedError('Your library could not be read, so it was not changed. Close any program using it, then try again.')
    }
    throw new LibrarySaveBlockedError(this.recoveryInfo?.newer ? new NewerLibraryError().message : undefined)
  }

  /** The library on disk as text, and how many series it has (the last known good count when it cannot be read). */
  private current(): { text: string | null; series: number } {
    let text: string
    try {
      text = this.read(this.file)
    } catch (error) {
      if (isMissingError(error)) return { text: null, series: this.lastSeriesCount ?? 0 }
      throw new LibrarySaveBlockedError('Your library could not be read, so this save was not written.')
    }
    if (this.seen?.text === text) return { text, series: this.seen.series }
    try {
      const { seriesCount, generation, savedAt } = parseStoredLibrary(text)
      this.seen = { text, series: seriesCount, generation, savedAt }
      return { text, series: seriesCount }
    } catch (error) {
      if (error instanceof NewerLibraryError) throw new LibrarySaveBlockedError(error.message)
      return { text: null, series: this.lastSeriesCount ?? 0 }
    }
  }

  private generationOf = (text: string): number | undefined => (this.seen?.text === text ? this.seen.generation : readGeneration(text))

  /**
   * Time for the rolling copies to move on? Always before works are taken out: that is the copy
   * people look for. Once is enough for several in a row, or the last ones would push out the
   * state from before the first.
   */
  private copiesDue(shrinks: boolean): boolean {
    const every = this.options.copyEveryMs ?? COPY_EVERY_MS
    const isOver = (since: number): boolean => since < -60_000 || since >= every // Below zero: the clock was set back meanwhile.
    try {
      return isOver(this.now() - statSync(backupPaths(this.file, 3)[0]).mtimeMs) || (shrinks && isOver(this.now() - this.keptBeforeRemoval))
    } catch {
      return true
    }
  }

  private commit(library: Library, generation: number, allowEmpty: boolean, sequence: number): void {
    const previous = this.current()
    const works = library.series.length
    const empty = works === 0
    if (empty && !allowEmpty && previous.series > 0) throw new LibraryEmptySaveError(previous.series)
    if (previous.text !== null && previous.series > 0) this.copies.keepDay(previous.text)

    const shrinks = works < previous.series
    const backup = this.copiesDue(shrinks)
    this.carried.putBack(library)
    const savedAt = Date.now()
    const text = serializeLibrary(library, generation, empty, savedAt)
    const result = writeTextDurablySync(this.file, text, {
      ...this.options.writeOptions,
      generation,
      readGeneration: this.generationOf,
      validate: this.isValidText,
      shouldWrite: () => sequence === this.writeSequence,
      backup,
      backupGenerations: 3
    })
    if (!result.wrote) return // superseded by a newer save; never claim it landed
    if (shrinks && backup) this.keptBeforeRemoval = this.now()
    this.seen = { text, series: works, generation, savedAt }
    this.lastSeriesCount = works
    this.state = 'ready'
  }

  async save(library: Library, options: LibrarySaveOptions = {}): Promise<void> {
    const snapshot = prepareLibraryForSave(library)
    this.ensureReadyForSave()
    this.generation = nextGeneration(this.generation)
    const generation = this.generation
    const sequence = ++this.writeSequence
    const allowEmpty = options.allowEmpty === true
    const run = () => {
      if (sequence !== this.writeSequence) return
      this.commit(snapshot, generation, allowEmpty, sequence)
    }
    this.queue = this.queue.then(run, run)
    return this.queue
  }

  saveSync(library: Library, options: LibrarySaveOptions = {}): void {
    const snapshot = prepareLibraryForSave(library)
    this.ensureReadyForSave()
    // Supersede any queued async save before the blocking write. Because the
    // commit protocol is synchronous, no async rename can be in flight here.
    const sequence = ++this.writeSequence
    this.generation = nextGeneration(this.generation)
    this.commit(snapshot, this.generation, options.allowEmpty === true, sequence)
  }

  /**
   * Legacy empty library, choice 1: keep the empty shelf. The main file is
   * rewritten with the intentional-empty marker so the prompt does not return
   * on every launch. Backups are left untouched.
   */
  keepEmptyLibrary(): void {
    if (this.state !== 'blocked' || !this.pendingEmptyChoice) {
      throw new LibrarySaveBlockedError('There is no empty library waiting for a decision.')
    }
    const before = this.pendingEmptyChoice.text
    if (this.read(this.file) !== before) throw new LibrarySaveBlockedError('The library has changed. Open it again before choosing.')
    const raw = JSON.parse(before)
    const parsed = readStored(raw)
    this.copies.keepReplaced(before)
    const generation = nextGeneration(this.generation)
    const text = JSON.stringify({ ...raw, generation, intentionalEmpty: true }, null, 1)
    writeTextDurablySync(this.file, text, {
      ...this.options.writeOptions,
      generation,
      readGeneration,
      validate: this.isValidText,
      backup: false
    })
    this.carried = new CarriedFields(raw, parsed.library, parsed.became)
    this.generation = generation
    this.lastSeriesCount = 0
    this.state = 'ready'
    this.recoveryInfo = null
    this.pendingEmptyChoice = null
  }

  /**
   * Legacy empty library, choice 2: put the damaged/empty main aside and
   * restore the offered validated backup.
   */
  useRecoveryBackup(): LoadedLibrary {
    if (this.state !== 'blocked' || !this.pendingEmptyChoice?.backup) {
      throw new LibrarySaveBlockedError('No backup is available to restore.')
    }
    const backup = this.pendingEmptyChoice.backup
    this.quarantine()
    return this.recover(backup)
  }

  /** Older copies of the library that can be opened, the newest first. The same state is listed once. */
  listCopies(): LibraryCopy[] {
    const listed: (LibraryCopy & { state: string })[] = []
    for (const file of this.copies.files()) {
      const read = this.readCopy(file)
      const works = read?.stored.library.series.filter(isShelved) ?? []
      if (!read || !works.length) continue
      const { savedAt, state } = read
      const copy = { id: copyId(read), savedAt, works: works.length, chapters: works.reduce((sum, series) => sum + series.chapters.length, 0), why: WHY[file.kind], state }
      const same = listed.findIndex((other) => other.state === state)
      if (same < 0) listed.push(copy)
      else if (TELLING.indexOf(copy.why) > TELLING.indexOf(listed[same].why)) listed[same] = copy
    }
    let present: string | null = null
    try {
      present = this.current().text
    } catch { /* A library of a newer version: every copy that can be opened is worth listing. */ }
    const now = this.seen && `${this.seen.generation} ${this.seen.savedAt}`
    // The copy that was put in place and not changed since is what is open now, under a save of its own.
    const open = present !== null && present === this.putBack?.text ? partsOfId(this.putBack.id).state : null
    return listed.filter((copy) => copy.state !== now).sort((a, b) => b.savedAt - a.savedAt)
      .map(({ state, ...copy }) => (state === open ? { ...copy, open: true as const } : copy))
  }

  /** Which of these covers stand in the library or in one of its copies. A file that is there and cannot be read may name all of them. */
  async namesInUse(covers: readonly string[]): Promise<Set<string>> {
    const found = new Set<string>()
    for (const path of new Set([this.file, ...this.copies.files().map((file) => file.path)])) {
      const text = await fsp.readFile(path, 'utf8').catch((error) => (isMissingError(error) ? '' : null))
      if (text === null) return new Set(covers)
      const named = coversNamedIn(text)
      for (const name of covers) if (named.has(name)) found.add(name)
      if (found.size === new Set(covers).size) break
    }
    return found
  }

  private readCopy(file: CopyFile): ReadCopy | null {
    const text = this.copies.read(file.name)
    try {
      if (text === null) return null
      const stored = parseStoredLibrary(text)
      const savedAt = stored.savedAt ?? file.writtenAt
      return { file, text, stored, savedAt, state: `${stored.generation} ${savedAt}` }
    } catch {
      return null
    }
  }

  /** The copy with this id. Its state may lie in another file by now; another state in its file is not what was chosen. */
  private findCopy(id: string): ReadCopy | null {
    const files = this.copies.files()
    const { name, state } = partsOfId(id)
    for (const file of [...files.filter((entry) => entry.name === name), ...files.filter((entry) => entry.name !== name)]) {
      const read = this.readCopy(file)
      if (read?.state === state) return read
    }
    return null
  }

  /**
   * Go back to an older copy. What is there now is kept as a copy first, byte for
   * byte; when that fails nothing is changed. Nothing is saved after it until the
   * library has been loaded again.
   *
   * People look for the right day, one copy after the other. So the rolling copies
   * stay where they are, and a copy that was only looked at is not kept once more:
   * neither pushes out what was there before the first step.
   */
  goBackTo(id: string): Library {
    const copy = this.findCopy(id)
    if (!copy?.stored.library.series.length) throw new Error('That copy is no longer there. Your library was not changed.')
    const { stored } = copy
    if (this.state === 'unloaded') this.load()
    if (this.state === 'unreadable') throw new LibraryUnreadableError()
    const present = existsSync(this.file) ? this.read(this.file) : null
    if (present !== null && !(present === this.putBack?.text && this.findCopy(this.putBack.id))) {
      // Going back is a change like any other: when it is the first of the day, this is what the day began with.
      if (Number(worksIn(present)) > 0) this.copies.keepDay(present)
      this.copies.keepReplaced(present)
    }

    const { carried } = readLibrary(copy.text)
    const whole = structuredClone(stored.library)
    carried.putBack(whole)
    const text = this.putInPlace(whole, stored.library.series.length, Math.max(stored.generation, present === null ? 0 : readGeneration(present) ?? 0))
    this.putBack = { id, text }
    this.carried = carried
    return stored.library
  }

  /** Writes another library over this one. What was still waiting to be saved belongs to the one that was replaced, and so does what the window holds. */
  private putInPlace(whole: Library, works: number, atLeast: number): string {
    const generation = nextGeneration(Math.max(this.generation, atLeast))
    const text = serializeLibrary(whole, generation, works === 0)
    writeTextDurablySync(this.file, text, { ...this.options.writeOptions, validate: this.isValidText, backup: false })
    this.writeSequence++
    this.generation = generation
    this.replaced = true
    this.state = 'ready'
    this.recoveryInfo = null
    this.pendingEmptyChoice = null
    this.lastSeriesCount = works
    return text
  }

  /** The library as it lies on the disk, for a backup. */
  textForBackup(): string {
    if (this.state === 'unloaded') this.load()
    const { text, series } = this.state === 'ready' ? this.current() : { text: null, series: 1 }
    if (text === null && series > 0) throw new LibrarySaveBlockedError('Your library cannot be read at the moment, so no backup was made of it.')
    return text ?? serializeLibrary(emptyLibrary(), 0, true)
  }

  /** Does a backup hold something that only a later version understands, and that is not here? `joined` is the library of both. */
  hasLaterOf(backup: ReadLibrary, joined: Library): boolean {
    const own = structuredClone(joined)
    this.carried.putBack(own)
    const whole = structuredClone(own)
    backup.carried.putBack(whole, worksOf(joined))
    return JSON.stringify(whole) !== JSON.stringify(own)
  }

  /**
   * A backup is brought back: `join` makes one library of it and of the one that is here (an empty one, when nobody can
   * read what is here). What is here now is kept as a copy first; when anything goes wrong nothing is changed. As after
   * going back to a copy, the window has to load the library again before it may save.
   */
  bringIn(backup: ReadLibrary, join: (own: Library) => Library): Library {
    if (this.state === 'unloaded') this.load()
    if (this.state === 'unreadable') throw new LibraryUnreadableError()
    if (this.recoveryInfo?.newer) throw new NewerLibraryError()
    const present = existsSync(this.file) ? this.read(this.file) : null
    const own = present !== null && this.state === 'ready' ? parseStoredLibrary(present) : null
    const joined = join(own?.library ?? emptyLibrary())
    const whole = structuredClone(joined)
    if (own) this.carried.putBack(whole)
    // What was here stands: only where nothing was, the backup's own is put back, under the ids and keys its works have here.
    backup.carried.putBack(whole, worksOf(joined))
    if (present !== null && worksIn(present) !== 0) {
      if (own) this.copies.keepDay(present)
      this.copies.keepReplaced(present)
    }
    const text = this.putInPlace(whole, joined.series.length, Math.max(backup.stored.generation, own?.generation ?? 0))
    this.putBack = null
    this.carried = readLibrary(text).carried
    return joined
  }

  /**
   * Explicit user choice from the blocking recovery screen: keep every damaged
   * file in a dated folder inside userData, then start a new empty library.
   */
  startEmpty(): string {
    if (!this.recoveryInfo || this.recoveryInfo.newer) throw new LibrarySaveBlockedError('The library is not in a damaged state.')
    const folder = join(this.directory, `library-damaged-${Date.now()}`)
    const base = basename(this.file)
    const moved: { from: string; to: string }[] = []
    mkdirSync(folder, { recursive: true })
    try {
      for (const name of readdirSync(this.directory)) {
        if (!(name === base || name.startsWith(`${base}.`))) continue
        const from = join(this.directory, name)
        if (statSync(from).isDirectory()) continue
        const to = join(folder, name)
        renameSync(from, to)
        moved.push({ from, to })
      }
    } catch (error) {
      for (const item of moved.reverse()) {
        try { renameSync(item.to, item.from) } catch { /* keep the copy in the dated folder */ }
      }
      throw new Error(`The damaged files could not be moved aside (${error instanceof Error ? error.message : String(error)}).`)
    }

    this.writeSequence++
    this.state = 'ready'
    this.recoveryInfo = null
    this.pendingEmptyChoice = null
    this.lastSeriesCount = 0
    this.generation = 0
    this.carried = new CarriedFields()
    try {
      const text = serializeLibrary(emptyLibrary(), 1, true)
      writeTextDurablySync(this.file, text, {
        ...this.options.writeOptions,
        generation: 1,
        readGeneration,
        validate: this.isValidText,
        backupGenerations: 3
      })
      this.generation = 1
      return folder
    } catch (error) {
      // Put the damaged files back where the user expects them and stay blocked.
      this.state = 'blocked'
      this.recoveryInfo = {
        blocked: true,
        folder: this.directory,
        message: `Your library file is damaged. Your data was kept in ${this.directory}.`
      }
      for (const item of moved.reverse()) {
        try { renameSync(item.to, item.from) } catch { /* the dated folder still holds the data */ }
      }
      throw error
    }
  }
}

/**
 * Pure mapping and matching for the public MangaDex API (https://api.mangadex.org/docs/).
 *
 * MangaDex is the fallback source of per-volume covers: ComicVine often lists only
 * the first volume of a series. The network side lives in src/main/mangadex.ts; these
 * functions are shared with the renderer and unit-tested with recorded JSON.
 */
import { normalizeTitle } from './online'

export const MANGADEX_API = 'https://api.mangadex.org'
export const MANGADEX_UPLOADS = 'https://uploads.mangadex.org'
/** About three requests per second (the public MangaDex limit). */
export const MANGADEX_MIN_INTERVAL_MS = 350
/** Only an exact name (or the AniList link) counts as the same series. */
export const MANGADEX_MATCH_THRESHOLD = 80
/** Cover lists and searches are cached in userData for this long. */
export const MANGADEX_CACHE_MS = 7 * 24 * 60 * 60 * 1000
/** A cached cover list is reused only while it covers every volume that is asked for. */
export const MANGADEX_COVERS_CACHE_MS = 24 * 60 * 60 * 1000

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const MANGA_ID = /^[A-Za-z0-9-]{8,64}$/
const COVER_FILE = /^[A-Za-z0-9_.-]{1,160}$/

/** One MangaDex manga entry, reduced to what matching and cover lookup need. */
export interface MangaDexManga {
  id: string
  title: string
  altTitles: string[]
  /** attributes.links.al: the AniList id the MangaDex entry links to. */
  anilistId: number | null
  year: number | null
  /** The language it was written in ("ja", "ko", "zh-hk"). Absent in answers kept by older versions. */
  language?: string
}

/** One cover entry as returned by GET /cover. */
export interface MangaDexCover {
  volume: number
  locale: string
  fileName: string
}

export interface MangaDexMatchQuery {
  title: string
  folderName?: string
  aliases?: readonly string[]
  /** The series' AniList id; MangaDex's links.al is the most reliable match. */
  anilistId?: number | null
}

export interface MangaDexMatch {
  manga: MangaDexManga
  confidence: number
  /** True when attributes.links.al matched the series' AniList id. */
  viaAniListLink: boolean
}

/** What the renderer asks to fill: only the volumes without a cover. */
export interface MangaDexFillInput {
  /** The series id (or the temporary cover prefix while adding a new series). */
  seriesId: string
  title: string
  folderName?: string
  aliases?: string[]
  /** The series' AniList id, when it has one; MangaDex links.al is checked first. */
  anilistId?: number | null
  /** Volume numbers that have no cover yet. */
  volumes: number[]
}

/** Swap small covers for the largest copies: the volumes, and the file each one has now. */
export interface MangaDexSharpenInput extends MangaDexFillInput {
  files: Record<string, string>
}

export interface MangaDexSharpenResult {
  /** Volume → new cover file, for the ones that got better. */
  covers: Record<string, string>
  /** How many of the asked covers were small copies. */
  small: number
}

/** What the renderer asks for a chapter-to-volume split. */
export interface MangaDexSplitInput {
  title: string
  folderName?: string
  aliases?: string[]
  anilistId?: number | null
  /** Chapter numbers in the folder; fractional extras such as 31.5 are allowed. */
  chapterNumbers: number[]
  /** Its volumes go by chapter number, whatever chapters are there (see numbersTell in volumes.ts). */
  numbered?: boolean
}

/** A volume split built from the aggregate endpoint, checked against the folder. */
export interface MangaDexSplitFound {
  /** Whole-number library chapters per volume. */
  volumeMap: number[]
  /** Volume labels in the aggregate (for example 1..17). */
  volumes: number[]
  /** Whole library chapters the split covers. */
  chapters: number
  mangaId: string
  mangaTitle: string
  /** The language the work was written in, which tells its kind. */
  language?: string
}

/** One volume of GET /manga/{id}/aggregate, reduced to its chapter numbers. */
export interface MangaDexAggregateVolume {
  volume: number
  /** Every chapter number listed in the volume, fractional extras included. */
  chapters: number[]
}

export interface MangaDexFillResult {
  mangaId: string
  /** The chosen MangaDex entry's title. */
  mangaTitle: string
  /** volume number (as a string) → stored cover file name. */
  covers: Record<string, string>
  /** Missing volumes the service could not find or download. */
  failed: number
  /** The language the work was written in, which tells its kind. */
  language?: string
}

/** Display title of a MangaDex title object: English first, then Japanese, then any. */
function displayTitle(raw: unknown): string {
  const titles = record(raw)
  if (!titles) return ''
  for (const locale of ['en', 'ja', 'romaji']) {
    const value = text(titles[locale])
    if (value) return value
  }
  for (const value of Object.values(titles)) {
    const name = text(value)
    if (name) return name
  }
  return ''
}

function titleList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const names: string[] = []
  for (const item of raw) {
    const value = record(item)
    if (!value) continue
    for (const name of Object.values(value)) {
      const trimmed = text(name)
      if (trimmed && !names.includes(trimmed)) names.push(trimmed)
    }
  }
  return names
}

/** The AniList id from attributes.links.al, when it is a plain positive integer. */
export function mangaDexAniListId(links: unknown): number | null {
  const al = text(record(links)?.al)
  if (!/^\d{1,10}$/.test(al)) return null
  const id = Number(al)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** "ja", "ko", "zh-hk"; nothing for anything else. */
export const mangaDexLanguage = (value: unknown): { language?: string } =>
  (typeof value === 'string' && /^[a-z]{2}(?:-[a-z]{2})?$/.test(value) ? { language: value } : {})

/** Normalize one /manga entry (also used when reading the cache). */
export function normalizeMangaDexManga(raw: unknown): MangaDexManga | null {
  const item = record(raw)
  if (!item) return null
  const id = text(item.id)
  if (!MANGA_ID.test(id)) return null
  const attributes = record(item.attributes)
  if (!attributes) return null
  const title = displayTitle(attributes.title)
  if (!title) return null
  const altTitles = titleList(attributes.altTitles)
  if (title && !altTitles.includes(title)) altTitles.unshift(title)
  const year = Number.parseInt(String(attributes.year ?? ''), 10)
  return {
    id,
    title: title.slice(0, 200),
    altTitles: altTitles.map((name) => name.slice(0, 200)).slice(0, 20),
    anilistId: mangaDexAniListId(attributes.links),
    year: Number.isInteger(year) && year > 1800 && year < 3000 ? year : null,
    ...mangaDexLanguage(attributes.originalLanguage)
  }
}

/** Manga entries from a GET /manga search response, in the API's relevance order. */
export function mapMangaDexSearch(body: unknown): MangaDexManga[] {
  const data = record(body)?.data
  if (!Array.isArray(data)) return []
  const mangas: MangaDexManga[] = []
  for (const raw of data) {
    const item = record(raw)
    if (item && item.type !== undefined && item.type !== 'manga') continue
    const manga = normalizeMangaDexManga(raw)
    if (manga) mangas.push(manga)
  }
  return mangas
}

/**
 * A MangaDex volume label as a number: "1" → 1, "01" → 1, "1.5" → 1.5,
 * null/blank/anything else → null. Fractional extras stay separate from the
 * whole volume they follow (the app only stores whole-volume covers).
 */
export function parseMangaDexVolume(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const raw = String(value).trim()
  if (!raw) return null
  const normalized = raw.replace(/^0+(?=\d)/, '')
  if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(normalized)) return null
  const volume = Number(normalized)
  return Number.isFinite(volume) && volume > 0 && volume <= 9999 ? volume : null
}

/** Normalize one /cover entry (also used when reading the cache). */
export function normalizeMangaDexCover(raw: unknown): MangaDexCover | null {
  const item = record(raw)
  if (!item) return null
  const attributes = record(item.attributes)
  if (!attributes) return null
  const volume = parseMangaDexVolume(attributes.volume)
  const fileName = text(attributes.fileName)
  if (volume === null || !COVER_FILE.test(fileName) || fileName.includes('..')) return null
  const locale = text(attributes.locale).toLowerCase() || 'unknown'
  return { volume, locale: locale.slice(0, 20), fileName }
}

/** Covers from a GET /cover response (all volumes and locales). */
export function mapMangaDexCovers(body: unknown): MangaDexCover[] {
  const data = record(body)?.data
  if (!Array.isArray(data)) return []
  const covers: MangaDexCover[] = []
  for (const raw of data) {
    const cover = normalizeMangaDexCover(raw)
    if (cover) covers.push(cover)
  }
  return covers
}

const CHAPTER_NUMBER = /^\d{1,5}(?:\.\d{1,3})?$/

/** A chapter label as a number ("12", "12.5"), or null for extras and junk. */
export function parseMangaDexChapter(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const raw = String(value).trim().replace(/^0+(?=\d)/, '')
  if (!CHAPTER_NUMBER.test(raw)) return null
  const chapter = Number(raw)
  return Number.isFinite(chapter) && chapter >= 0 && chapter <= 99999 ? chapter : null
}

/**
 * Volumes of a GET /manga/{id}/aggregate response: volume labels in order with
 * their chapter numbers. The "none" volume (chapters not collected in a book) is
 * ignored, as are fractional volume labels and chapters without a number.
 */
export function mapMangaDexAggregate(body: unknown): MangaDexAggregateVolume[] {
  const volumes = record(record(body)?.volumes)
  if (!volumes) return []
  const found = new Map<number, Set<number>>()
  for (const [key, raw] of Object.entries(volumes)) {
    if (/^(?:none|no volume|unknown)$/i.test(key.trim())) continue
    const item = record(raw)
    const volume = parseMangaDexVolume(item?.volume ?? key)
    if (volume === null || !Number.isInteger(volume) || volume < 1) continue
    const chapters = found.get(volume) ?? new Set<number>()
    for (const [chapterKey, chapterRaw] of Object.entries(record(item?.chapters) ?? {})) {
      const chapter = parseMangaDexChapter(record(chapterRaw)?.chapter ?? chapterKey)
      if (chapter !== null) chapters.add(chapter)
    }
    found.set(volume, chapters)
  }
  return [...found.entries()]
    .map(([volume, chapters]) => ({ volume, chapters: [...chapters].sort((a, b) => a - b) }))
    .sort((a, b) => a.volume - b.volume)
}

/** Union of several language results, volume by volume (used when they agree). */
export function mergeMangaDexAggregates(sources: readonly (readonly MangaDexAggregateVolume[])[]): MangaDexAggregateVolume[] {
  const merged = new Map<number, Set<number>>()
  for (const source of sources) {
    for (const entry of source) {
      const chapters = merged.get(entry.volume) ?? new Set<number>()
      for (const chapter of entry.chapters) chapters.add(chapter)
      merged.set(entry.volume, chapters)
    }
  }
  return [...merged.entries()]
    .map(([volume, chapters]) => ({ volume, chapters: [...chapters].sort((a, b) => a - b) }))
    .sort((a, b) => a.volume - b.volume)
}

const wholeNumbers = (numbers: readonly number[]): number[] =>
  numbers.filter((number) => Number.isInteger(number) && number >= 0)

/**
 * Turn aggregate volumes into the app's whole-chapters-per-volume map, or null
 * when the data cannot be trusted:
 *  - volume labels must run 1, 2, 3… with no internal gap (a gap would shift
 *    every later volume),
 *  - chapters must strictly increase from one volume to the next,
 *  - every volume in the middle of the library must hold at least one whole
 *    library chapter (otherwise numbering would silently shift),
 *  - the split must cover at least half of the folder's whole chapters.
 * Fractional chapters never add to a size: buildVolumes joins them to the whole
 * chapter before them, exactly like a typed split.
 */
export function buildMangaDexVolumeSplit(
  volumes: readonly MangaDexAggregateVolume[],
  chapterNumbers: readonly number[]
): number[] | null {
  if (!volumes.length) return null
  const library = new Set(wholeNumbers(chapterNumbers))
  const totalWhole = library.size
  if (!totalWhole) return null

  const sorted = [...volumes].sort((a, b) => a.volume - b.volume)
  let previousChapter = Number.NEGATIVE_INFINITY
  let covered = 0
  const counts: number[] = []
  for (let index = 0; index < sorted.length; index++) {
    const entry = sorted[index]
    if (entry.volume !== index + 1) return null
    if (!entry.chapters.length) return null
    let wholeInVolume = 0
    let libraryInVolume = 0
    let lastInVolume = previousChapter
    for (const chapter of [...entry.chapters].sort((a, b) => a - b)) {
      if (chapter <= lastInVolume) return null
      lastInVolume = chapter
      if (Number.isInteger(chapter)) wholeInVolume++
      if (library.has(chapter) && Number.isInteger(chapter)) {
        covered++
        libraryInVolume++
      }
    }
    if (!wholeInVolume) return null
    counts.push(libraryInVolume)
    previousChapter = lastInVolume
  }

  // The folder must start at volume 1 and cannot skip a volume in the middle:
  // the positional map cannot express a missing book, so refuse the whole split.
  if (!counts.length || counts[0] === 0) return null
  const lastCovered = counts.reduce((last, count, index) => (count > 0 ? index : last), -1)
  if (lastCovered < 0) return null
  for (let index = 0; index <= lastCovered; index++) if (counts[index] === 0) return null
  const volumeMap = counts.slice(0, lastCovered + 1)

  if (covered / totalWhole < 0.5) return null
  return volumeMap
}

/**
 * The same for a work read from a site, whose volumes go by chapter number: every
 * volume from 1 on must be known and in order, and a volume ends where the next one
 * begins. Prologue volumes numbered 0.01, 0.02… have no whole chapter and count 0.
 */
export function buildNumberedVolumeSplit(volumes: readonly MangaDexAggregateVolume[], lastChapter: number): number[] | null {
  const sorted = [...volumes].sort((a, b) => a.volume - b.volume)
  if (!sorted.length || lastChapter < 1) return null
  const starts: (number | null)[] = []
  let previous = Number.NEGATIVE_INFINITY
  for (let index = 0; index < sorted.length; index++) {
    if (sorted[index].volume !== index + 1 || !sorted[index].chapters.length) return null
    const chapters = [...sorted[index].chapters].sort((a, b) => a - b)
    if (chapters[0] <= previous) return null
    // A chapter may be there in halves only: 50.1 opens volume 10 as well as 50 would.
    const opening = Math.floor(chapters[0])
    starts.push(opening >= 1 && opening > Math.floor(previous) ? opening : chapters.find((chapter) => Number.isInteger(chapter) && chapter >= 1) ?? null)
    previous = chapters[chapters.length - 1]
  }
  const end = Math.floor(previous)
  const first = starts.find((start) => start !== null)
  // The numbering has to begin where a site's does, and reach most of what the site has.
  if (first === undefined || first === null || first > 1 || end < lastChapter * 0.5) return null
  return starts.map((start, index) => {
    if (start === null) return 0
    const next = starts.slice(index + 1).find((later) => later !== null)
    return (next ?? end + 1) - start
  })
}

/** Whole library chapters covered by an aggregate, before sanity checks. */
function coveredChapters(volumes: readonly MangaDexAggregateVolume[], chapterNumbers: readonly number[]): number {
  const library = new Set(wholeNumbers(chapterNumbers))
  let covered = 0
  for (const entry of volumes) for (const chapter of entry.chapters) if (library.has(chapter)) covered++
  return covered
}

export interface MangaDexChosenSplit {
  volumeMap: number[]
  /** Volume labels of the chosen aggregate. */
  volumes: number[]
  /** Whole library chapters covered. */
  chapters: number
}

/**
 * The best split out of several language answers: each answer and their union are
 * candidates; the one covering the most library chapters wins, and on a tie the
 * first answer (English) is preferred. Answers that disagree make the union
 * non-monotonic, so it is rejected and the most complete single answer is used.
 */
export function chooseMangaDexVolumeSplit(
  sources: readonly (readonly MangaDexAggregateVolume[])[],
  chapterNumbers: readonly number[],
  /** A work read from a site: volumes go by chapter number (see buildNumberedVolumeSplit). */
  numbered = false
): MangaDexChosenSplit | null {
  if (!sources.length) return null
  const candidates: { volumes: MangaDexAggregateVolume[]; order: number }[] = sources.map((volumes, order) => ({
    volumes: [...volumes],
    order
  }))
  if (sources.length > 1) candidates.push({ volumes: mergeMangaDexAggregates(sources), order: 0 })
  let best: (MangaDexChosenSplit & { order: number }) | null = null
  for (const candidate of candidates) {
    const volumeMap = numbered
      ? buildNumberedVolumeSplit(candidate.volumes, Math.max(0, ...wholeNumbers(chapterNumbers)))
      : buildMangaDexVolumeSplit(candidate.volumes, chapterNumbers)
    if (!volumeMap) continue
    const chosen: MangaDexChosenSplit & { order: number } = {
      volumeMap,
      volumes: candidate.volumes.map((entry) => entry.volume),
      chapters: coveredChapters(candidate.volumes, chapterNumbers),
      order: candidate.order
    }
    if (
      !best
      || chosen.chapters > best.chapters
      || (chosen.chapters === best.chapters && chosen.volumeMap.length > best.volumeMap.length)
      || (chosen.chapters === best.chapters && chosen.volumeMap.length === best.volumeMap.length && chosen.order < best.order)
    ) {
      best = chosen
    }
  }
  if (!best) return null
  const { order: _order, ...value } = best
  return value
}

const localeRank = (locale: string): number => {
  if (locale === 'ja') return 0
  if (locale === 'en') return 1
  return 2
}

/**
 * One cover per volume: Japanese (the original) first, then English, then any
 * other language; duplicates of the same language are broken by locale code and
 * file name so the result is stable.
 */
export function chooseCoverPerVolume(covers: readonly MangaDexCover[]): Map<number, MangaDexCover> {
  const best = new Map<number, MangaDexCover>()
  for (const cover of covers) {
    const current = best.get(cover.volume)
    if (!current) {
      best.set(cover.volume, cover)
      continue
    }
    const rank = localeRank(cover.locale) - localeRank(current.locale)
    if (rank < 0 || (rank === 0 && (cover.locale < current.locale || (cover.locale === current.locale && cover.fileName < current.fileName)))) {
      best.set(cover.volume, cover)
    }
  }
  return best
}

/** Every name a MangaDex entry carries, for title matching. */
export const mangaDexNames = (manga: Pick<MangaDexManga, 'title' | 'altTitles'>): string[] => {
  const names = [manga.title, ...manga.altTitles]
  return names.filter((name, index) => !!normalizeTitle(name) && names.indexOf(name) === index)
}

/**
 * How certainly a MangaDex entry is this series, 0–100. The AniList link is
 * decisive; otherwise only a normalized exact title match scores 80+, so a
 * look-alike stays out of the automatic fill.
 */
export function scoreMangaDexManga(manga: MangaDexManga, query: MangaDexMatchQuery): number {
  if (query.anilistId && manga.anilistId === query.anilistId) return 100
  const queryKeys = [query.title, query.folderName ?? '', ...(query.aliases ?? [])]
    .map(normalizeTitle).filter(Boolean)
  if (!queryKeys.length) return 0
  let best = 0
  for (const name of mangaDexNames(manga)) {
    const key = normalizeTitle(name)
    if (!key) continue
    for (const wanted of queryKeys) {
      let score = 0
      if (key === wanted) score = 100
      else if (key.length >= 5 && wanted.length >= 5 && (key.startsWith(wanted) || wanted.startsWith(key))) {
        score = Math.abs(key.length - wanted.length) <= 2 ? 75 : 55
      } else if (key.length >= 5 && wanted.length >= 5 && (key.includes(wanted) || wanted.includes(key))) {
        score = 45
      }
      if (score > best) best = score
    }
  }
  return best
}

/**
 * The MangaDex entry for a series: a manga whose links.al is the series' AniList
 * id always wins; otherwise the best title (or altTitle) match, earliest year
 * first when two entries tie.
 */
export function pickMangaDexManga(mangas: readonly MangaDexManga[], query: MangaDexMatchQuery): MangaDexMatch | null {
  if (!mangas.length) return null
  const linked = query.anilistId
    ? mangas.filter((manga) => manga.anilistId === query.anilistId)
    : []
  const pool = linked.length ? linked : mangas
  let best: MangaDexMatch | null = null
  for (const manga of pool) {
    const confidence = linked.length ? 100 : scoreMangaDexManga(manga, query)
    if (confidence < MANGADEX_MATCH_THRESHOLD) continue
    if (!best
      || confidence > best.confidence
      || (confidence === best.confidence && (manga.year ?? Number.POSITIVE_INFINITY) < (best.manga.year ?? Number.POSITIVE_INFINITY))) {
      best = { manga, confidence, viaAniListLink: linked.length > 0 }
    }
  }
  return best
}

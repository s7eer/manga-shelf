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

export interface MangaDexFillResult {
  mangaId: string
  /** The chosen MangaDex entry's title. */
  mangaTitle: string
  /** volume number (as a string) → stored cover file name. */
  covers: Record<string, string>
  /** Missing volumes the service could not find or download. */
  failed: number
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
    year: Number.isInteger(year) && year > 1800 && year < 3000 ? year : null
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

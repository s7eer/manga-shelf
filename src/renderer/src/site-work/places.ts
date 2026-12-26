/**
 * Where a work is: the sites that have it, which chapters each of them has, and the sites that were asked and do not have it.
 * Kept in the window's own storage in a few numbers for each site, so a page that is opened again shows it at once and asks
 * nobody. Pure but for the storage; who is asked and when is in state/work-places.ts.
 */
import { isWithin } from '../../../shared/last-read'
import { isSourceId, type SourceId, type SourceInfo, type SourceMangaDetails } from '../../../shared/sources'
import { oldestFirst } from '../../../shared/web-series'
import { unlocked } from '../../../shared/chapter-order'
import type { Span } from '../strips/chapter-ruler'
import { hasNumber, lastOf, spansOf } from './chapter-line'

export interface KnownPlace {
  sourceId: SourceId
  /** The page of the work there. */
  url: string
  /** The one its chapters are in ("ar"), or 'multi'. */
  language: string
  /** The numbers of its chapters. Null where it counts anew in every season. */
  has: Span[] | null
  /** How many can be read there. */
  count: number
  /** When it was read. */
  at: number
}
export interface KnownWork {
  places: KnownPlace[]
  /** Sites that were asked and do not have it, and when. */
  without: Partial<Record<SourceId, number>>
}
const NOBODY: KnownWork = { places: [], without: {} }

const HOUR = 60 * 60_000
/** What a site has is looked at again after this long, and whether it has the work by now after that. */
const FRESH_MS = 12 * HOUR, WITHOUT_MS = 3 * 24 * HOUR
export const isFresh = ({ at }: Pick<KnownPlace, 'at'>, now: number): boolean => now - at < FRESH_MS && at <= now
export const isWithout = ({ without }: KnownWork, site: SourceId, now: number): boolean => isWithin(without[site] ?? 0, WITHOUT_MS, now)
/** The time to note for a site that is to be asked again as soon as one that has the work. */
export const askedSoon = (now: number): number => now - WITHOUT_MS + FRESH_MS

export function placeOf(work: Pick<SourceMangaDetails, 'sourceId' | 'url' | 'chapters' | 'language'>, site: Pick<SourceInfo, 'language'> | null, now: number): KnownPlace {
  const open = unlocked(work.chapters)
  return {
    sourceId: work.sourceId, url: work.url, language: work.chapters.find((chapter) => chapter.language)?.language ?? work.language ?? site?.language ?? 'multi',
    has: spansOf(oldestFirst([...open])), count: open.length, at: now
  }
}

/* ---------- kept ---------- */

const KEY = 'manga-shelf:work-places'
const MOST_WORKS = 150
let kept: KnownWork[] | null = null

const isSpan = (value: unknown): value is Span => Number.isFinite(value) || (Array.isArray(value) && value.length === 2 && value.every(Number.isFinite))
/** Read from storage: anything that is not a whole entry is left out. */
export function readPlaces(raw: unknown): KnownWork[] {
  const object = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {})
  return (Array.isArray(raw) ? raw : []).flatMap((entry): KnownWork[] => {
    const { places, without } = object(entry)
    const known = (Array.isArray(places) ? places : []).map(object).flatMap(({ sourceId, url, language, has, count, at }): KnownPlace[] =>
      (isSourceId(sourceId) && typeof url === 'string' && typeof language === 'string' && Number.isFinite(count) && Number.isFinite(at) && (has === null || (Array.isArray(has) && has.every(isSpan)))
        ? [{ sourceId, url, language, has: has as Span[] | null, count: count as number, at: at as number }] : []))
    return known.length ? [{ places: known, without: Object.fromEntries(Object.entries(object(without)).filter(([id, time]) => isSourceId(id) && Number.isFinite(time))) as KnownWork['without'] }] : []
  })
}
function known(): KnownWork[] {
  if (kept) return kept
  try { kept = readPlaces(JSON.parse(localStorage.getItem(KEY) ?? '[]')) } catch { kept = [] }
  return kept
}

/** What is known of the work with this page, wherever it was found from. */
export const placesOf = (url: string): KnownWork => known().find(({ places }) => places.some((place) => place.url === url)) ?? NOBODY

/** Two answers about one work: the newer one counts for each site. A place that is gone leaves. */
export function joinPlaces(old: KnownWork, fresh: KnownWork, gone: readonly string[] = []): KnownWork {
  const all = new Map<string, KnownPlace>()
  for (const place of [...old.places, ...fresh.places]) if (!gone.includes(place.url) && !((all.get(place.url)?.at ?? 0) > place.at)) all.set(place.url, place)
  const places = [...all.values()], has = new Set(places.map(({ sourceId }) => sourceId))
  return { places, without: Object.fromEntries(Object.entries({ ...old.without, ...fresh.without }).filter(([id]) => !has.has(id as SourceId))) }
}

/** Writes down what was learned. `url`: the page it was learned on. */
export function notePlaces(url: string, fresh: KnownWork, gone: readonly string[] = []): KnownWork {
  const urls = new Set([url, ...fresh.places.map((place) => place.url)]), same: KnownWork[] = [], others: KnownWork[] = []
  for (const work of known()) (work.places.some((place) => urls.has(place.url)) ? same : others).push(work)
  const now = joinPlaces(same.reduce((all, work) => joinPlaces(all, work), NOBODY), fresh, gone)
  kept = [...others, ...(now.places.length ? [now] : [])].slice(-MOST_WORKS)
  try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch { /* asked again next time */ }
  return now
}

/** A site can have a new address (sites.ts): the page at its old one is none any more. */
export function isAt(url: string, { baseUrl }: Pick<SourceInfo, 'baseUrl'>): boolean {
  try {
    const [page, home] = [url, baseUrl].map((address) => new URL(address).hostname.replace(/^www\./, ''))
    return page === home || page.endsWith(`.${home}`) || home.endsWith(`.${page}`)
  } catch { return false }
}

/* ---------- in which order ---------- */

/** A site with less than this much of a work is only a scrap of it. */
const SCRAP = 0.05

/**
 * The language somebody reads in first, a site with only a scrap last, and of the others the one with more chapters.
 * `next`: the chapter to go on with; who has it stands before who does not.
 */
export function inOrder<T extends KnownPlace>(places: readonly T[], { language, next }: { language: string; next: number | null }): T[] {
  const most = Math.max(1, ...places.map(({ count }) => count))
  const rank = (place: T): number => (place.count < most * SCRAP ? 2 : place.language === language ? 0 : 1)
  const reaches = (place: T): number => (next === null || place.has === null ? 0 : hasNumber(place.has, next) ? 0 : lastOf(place.has) >= next ? 1 : 2)
  return [...places].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? 0 : reaches(a) - reaches(b)) || b.count - a.count)
}

/** Where to go on when this site does not answer or ends before the story does: the chapter has to be there. */
export function bestFor<T extends KnownPlace>(places: readonly T[], next: number | null, language: string): T | null {
  const able = places.filter(({ has, count }) => count > 0 && (next === null || (has !== null && hasNumber(has, next))))
  return inOrder(able, { language, next })[0] ?? null
}

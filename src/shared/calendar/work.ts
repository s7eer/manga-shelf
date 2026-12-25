/** What the calendar knows of a work: from AniList, from MangaUpdates, and from the pages of the magazines. Types, and what is read back from disk. */
import { isDay, type Day } from './days'
import type { OwnDays } from './lists'
import type { IssueRead } from './magazines'
import type { ShopRead } from './shop'
import type { WorkDay } from './work-pages'

/** What MangaUpdates said. */
export interface UpdatesFacts {
  /** Its page there: whoever shows a day from there links to it. Null = it does not know the work. */
  url: string | null
  /** Its entry was read: what it says of magazines and of a break counts. */
  entry: boolean
  /** Names of magazines, in its spelling. */
  magazines: string[]
  /** It calls the work resting. */
  resting: boolean
  /** The days on which chapters came, the newest first. Null = not asked yet. */
  days: Day[] | null
  /** When it was asked for them last. 0 = not yet. */
  askedAt: number
}

export interface CalendarWork {
  /** AniList's number of the work. */
  id: number
  title: string
  romaji: string | null
  native: string | null
  /** Other names. */
  names: string[]
  /** "JP", "KR", "CN"... */
  country: string | null
  /** AniList's word: RELEASING, FINISHED, HIATUS, CANCELLED, NOT_YET_RELEASED. */
  status: string | null
  chapters: number | null
  /** When it began or will begin, as far as that is known: "2027", "2027-03" or "2027-01-22". */
  begins: string | null
  cover: string | null
  /** How many readers have it on their list. */
  popularity: number
  /** Its page on AniList. */
  page: string
  updates?: UpdatesFacts
}

/** What the pages of the magazines said, all together. */
export interface PagesFacts {
  /** By the magazine's id. */
  issues: Record<string, IssueRead>
  /** Works with a day of their own: by the magazine's id, then by nativeKey of their name. */
  own: Record<string, OwnDays>
  /** What the shop has registered, by the magazine's id. */
  shop?: Record<string, ShopFacts>
  /** What the page of a work itself says, by AniList's number. */
  works?: Record<number, WorkPageRead>
}
/** The next issue by the shop, and the last one it had that has come out since. */
export interface ShopFacts extends ShopRead { came?: Day }
/** What the page of a work says, with its address. */
export interface WorkPageRead extends WorkDay { url: string }
export const NO_PAGES: PagesFacts = { issues: {}, own: {} }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, most = 300): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : null)
const texts = (value: unknown, most: number): string[] => (Array.isArray(value) ? value.flatMap((one) => text(one) ?? []).slice(0, most) : [])
const whole = (value: unknown, least: number, most: number): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most ? value : null)
const address = (value: unknown): string | null => { const url = text(value, 1000); return url && /^https:\/\//i.test(url) ? url : null }

function beginning(raw: unknown): string | null {
  const start = isObject(raw) ? raw : {}
  const [year, month, day] = [whole(start.year, 1800, 2200), whole(start.month, 1, 12), whole(start.day, 1, 31)]
  if (!year) return null
  const two = (value: number): string => String(value).padStart(2, '0')
  const date = month && day ? `${year}-${two(month)}-${two(day)}` : null
  return isDay(date) ? date : month ? `${year}-${two(month)}` : String(year)
}

/** A work as AniList sends it. Null for what is no work to read, and for novels: they have the names of their manga. */
export function readAniListWork(raw: unknown): CalendarWork | null {
  if (!isObject(raw)) return null
  const id = whole(raw.id, 1, 2_000_000_000)
  const titles = isObject(raw.title) ? raw.title : {}
  const [romaji, english, native] = [text(titles.romaji), text(titles.english), text(titles.native)]
  const title = english ?? romaji ?? native
  if (!id || !title || raw.format === 'NOVEL') return null
  const cover = isObject(raw.coverImage) ? raw.coverImage : {}
  return {
    id, title, romaji, native, names: texts(raw.synonyms, 12), country: text(raw.countryOfOrigin, 4), status: text(raw.status, 30)?.toUpperCase() ?? null,
    chapters: whole(raw.chapters, 1, 100_000), begins: beginning(raw.startDate),
    cover: address(cover.extraLarge) ?? address(cover.large), popularity: whole(raw.popularity, 0, 100_000_000) ?? 0,
    page: address(raw.siteUrl) ?? `https://anilist.co/manga/${id}`
  }
}

/** A work as the window hands it over, by what the library knows of it. */
export function readKnownWork(raw: unknown): CalendarWork | null {
  if (!isObject(raw)) return null
  const [id, title] = [whole(raw.id, 1, 2_000_000_000), text(raw.title)]
  if (!id || !title) return null
  return {
    id, title, romaji: text(raw.romaji), native: text(raw.native), names: texts(raw.names, 12), country: text(raw.country, 4), status: text(raw.status, 30), chapters: whole(raw.chapters, 1, 100_000),
    begins: typeof raw.begins === 'string' && /^\d{4}(?:-\d\d){0,2}$/.test(raw.begins) ? raw.begins : null, cover: address(raw.cover), popularity: whole(raw.popularity, 0, 100_000_000) ?? 0,
    page: address(raw.page) ?? `https://anilist.co/manga/${id}`
  }
}

export const beganIn = (work: Pick<CalendarWork, 'begins'>): number | null => (work.begins ? Number(work.begins.slice(0, 4)) : null)

/** Every name a work goes by. */
export const allNames = (work: Pick<CalendarWork, 'title' | 'romaji' | 'native' | 'names'>): string[] =>
  [...new Set([work.title, work.romaji, work.native, ...work.names].filter((name): name is string => !!name))]

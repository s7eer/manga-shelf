/**
 * What MangaUpdates answers, read and checked: which of its entries is a work, whether it rests, where it comes out, and
 * on which days its chapters came. Pure. Its rules: credit it and link to the work's page wherever its days are shown,
 * send the app's name, about one question a second, and keep the answers.
 */
import type { AnimeText } from '../anime-stop'
import { nameKey } from '../title-key'
import { isDay, type Day } from './days'
import type { Release } from './rhythm'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, most = 300): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '')
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isObject) : [])
const idOf = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null)

/** Only a work's own page is ever opened. */
export const isUpdatesPage = (url: string): boolean => /^https:\/\/www\.mangaupdates\.com\/series\/[\w-]{1,20}(?:\/[\w%.-]{0,200})?$/.test(url)

/** The page of the work with this number: the address is the number in other digits. */
export const updatesPage = (id: number): string => `https://www.mangaupdates.com/series/${id.toString(36).padStart(7, '0')}`

/** `hit`: the one of its names that answered the search. */
export interface FoundSeries { id: number; title: string; type: string; year: number | null; hit: string }

export const readSearch = (body: unknown): FoundSeries[] =>
  list(isObject(body) ? body.results : null).flatMap(({ record, hit_title: hit }) => {
    const id = isObject(record) ? idOf(record.series_id) : null
    return id && isObject(record) ? [{ id, title: text(record.title), type: text(record.type, 40), year: Number(text(record.year, 4)) || null, hit: text(hit) }] : []
  })

export interface SeriesRead {
  id: number
  url: string | null
  names: string[]
  type: string
  year: number | null
  /** The magazines it names, in its own spelling. */
  magazines: string[]
  /** It calls the work resting. */
  resting: boolean
  /** From where its anime tells the story and how far, as people write it there (anime-stop.ts). Null = nothing is said of one. */
  anime: AnimeText | null
}

/** Its words on the state begin with the newest: "25 Volumes (Hiatus)", "68 Chapters (Hiatus 31/01/2026) S1: 47 Chapters". */
export const isResting = (status: string): boolean => /\((?:[^()]{0,60}\b)?(Ongoing|Complete|Hiatus|Discontinued|Cancell?ed)\b/i.exec(status.slice(0, 2000))?.[1].toLowerCase() === 'hiatus'

/** Its line breaks stay: they can stand between two seasons. */
function animeOf(value: unknown): AnimeText | null {
  const said = (words: unknown): string => (typeof words === 'string' ? words.trim().slice(0, 2000) : '')
  const { start, end } = isObject(value) ? value : {}
  return said(start) || said(end) ? { start: said(start), end: said(end) } : null
}

export function readSeries(body: unknown): SeriesRead | null {
  const id = isObject(body) ? idOf(body.series_id) : null
  if (!isObject(body) || !id) return null
  const url = text(body.url, 400)
  return {
    id, url: isUpdatesPage(url) ? url : null, type: text(body.type, 40), year: Number(text(body.year, 4)) || null,
    names: [text(body.title), ...list(body.associated).slice(0, 80).map(({ title }) => text(title))].filter(Boolean),
    magazines: list(body.publications).slice(0, 12).map((one) => text(one.publication_name, 80)).filter(Boolean),
    resting: isResting(typeof body.status === 'string' ? body.status : ''),
    anime: animeOf(body.anime)
  }
}

/** The number of a chapter as people write it: "1202", "251-252" (the later one), "81a". Side stories and extras have none. */
const chapterOf = (value: unknown): number | null => {
  const parts = /^(\d{1,5}(?:\.\d{1,3})?)[a-z]?(?:-(\d{1,5}(?:\.\d{1,3})?))?/.exec(text(value, 60))
  return parts ? Number(parts[2] ?? parts[1]) : null
}
/** `seasons`: the work is a webtoon, so what its "volume" says is the season. */
export const readReleases = (body: unknown, seasons = false): Release[] =>
  list(isObject(body) ? body.results : null).flatMap(({ record }): Release[] => {
    if (!isObject(record) || !isDay(record.release_date)) return []
    const label = text(record.chapter, 60)
    const season = seasons && /^\d{1,3}$/.test(text(record.volume, 10)) ? Number(record.volume) : null
    return label ? [{ day: record.release_date as Day, chapter: chapterOf(label), season, label, groups: list(record.groups).slice(0, 6).map(({ name }) => text(name, 100)).filter(Boolean) }] : []
  })

const TYPES: Record<string, RegExp> = { JP: /^(?:manga|doujinshi)$/i, KR: /^manhwa$/i, CN: /^manhua$/i, TW: /^manhua$/i, HK: /^manhua$/i }

/** What is known of a work before its entry is looked for. */
export interface Wanted { names: readonly string[]; native: string | null; country: string | null; year: number | null }

/**
 * Is this entry the work? Its native name among the names there proves it, unless the kind is another one (a novel has the
 * name of its manga). A name in our letters alone also needs the year: many works share one.
 */
export function isSameWork(wanted: Wanted, series: SeriesRead): boolean {
  if (/novel/i.test(series.type)) return false
  const type = wanted.country ? TYPES[wanted.country] : undefined
  if (type && series.type && !type.test(series.type)) return false
  const names = new Set(series.names.map(nameKey).filter(Boolean))
  const years = wanted.year !== null && series.year !== null ? Math.abs(wanted.year - series.year) : null
  // A second work with the same native name is a remake or a one-shot, years apart.
  if (wanted.native && names.has(nameKey(wanted.native))) return years === null || years <= 3
  return years !== null && years <= 1 && wanted.names.some((name) => names.has(nameKey(name)))
}

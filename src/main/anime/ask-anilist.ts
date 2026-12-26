/** What is asked of AniList about one work: which one a name means, what it is, and which series and films were made of it. */
import { anilistNames, type AniListQuery, type AniListSearchResult } from '../../shared/anilist'
import type { Aired, AnimeWork } from '../../shared/anime-stop'
import { readAniListWork, type CalendarWork } from '../../shared/calendar/work'
import type { LookupResult } from '../../shared/online'
import { nameKey } from '../../shared/title-key'
import { FIELDS, type AniList } from '../calendar/ask-anilist'
import { LookupError } from '../lookup'

export const ANIME_QUERY = `query ($id: Int) {
  Media(id: $id, type: MANGA) { ${FIELDS} relations { edges { relationType(version: 2) node { type format status(version: 2) episodes duration startDate { year month day } } } } }
}`

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** A manga that was itself made after a novel is another version for AniList, and not what the anime was made from. */
const OF_IT = new Set<unknown>(['ADAPTATION', 'ALTERNATIVE'])
const two = (value: unknown): string => String(value).padStart(2, '0')

/** The day it began. One that has begun on a day nobody knows counts all the same; one that is still to come without a day does not. */
function beginOf({ status, startDate }: Record<string, unknown>, today: string): string | null {
  const { year, month, day } = isObject(startDate) ? startDate : {}
  const date = year && month && day ? `${year}-${two(month)}-${two(day)}` : null
  if (status === 'CANCELLED') return null
  // Put off: that day is over, and it has not begun.
  if (status === 'NOT_YET_RELEASED') return date && date > today ? date : null
  return date ?? `${year || '0000'}-01-01`
}

/** A season can be made for the web, too. What is shorter there, or has fewer episodes, is something beside a series; some works have nothing else. */
const LEAST_MINUTES = 15, LEAST_EPISODES = 4
const isLess = (value: unknown, least: number): boolean => typeof value === 'number' && value < least
const isSeries = ({ format, episodes, duration }: Record<string, unknown>): boolean => format === 'TV' || (format === 'ONA' && !isLess(episodes, LEAST_EPISODES) && !isLess(duration, LEAST_MINUTES))

export function readAired(media: unknown, today: string): Aired {
  const edges = isObject(media) && isObject(media.relations) && Array.isArray(media.relations.edges) ? media.relations.edges.filter(isObject) : []
  const anime = edges.flatMap(({ relationType, node }) => (isObject(node) && node.type === 'ANIME' && OF_IT.has(relationType) ? [node] : []))
  const daysOf = (some: readonly Record<string, unknown>[]): string[] => some.flatMap((one) => beginOf(one, today) ?? [])
  const series = anime.filter(isSeries), shown = series.some(({ status }) => status !== 'CANCELLED') ? series : anime.filter(({ format }) => format === 'ONA')
  const isAwaited = [...shown, ...anime.filter(({ format }) => !format)].some((one) => one.status === 'NOT_YET_RELEASED' && beginOf(one, today) === null)
  return { series: daysOf(shown), films: daysOf(anime.filter(({ format }) => format === 'MOVIE')), ...(isAwaited ? { awaited: true as const } : {}) }
}

/** Null when it is no manga, or not there any more. */
export async function aboutWork(client: AniList, id: number, today: string): Promise<{ work: CalendarWork; aired: Aired } | null> {
  const media = (await client.query<{ Media?: unknown } | null>(ANIME_QUERY, { id }))?.Media
  const work = readAniListWork(media)
  return work && { work, aired: readAired(media, today) }
}

/** A work as AniList describes it, in the shape its entry at MangaUpdates is looked for with. */
export const workOf = ({ id, title, romaji, native, names, country, year }: NonNullable<AnimeWork['entry']>): CalendarWork => ({
  id, title, romaji, native, names, country, status: null, chapters: null, begins: year ? String(year) : null, cover: null, popularity: 0, page: `https://anilist.co/manga/${id}`
})

export type Lookup = (query: AniListQuery) => Promise<LookupResult<AniListSearchResult>>
/** No work has more chapters; a list can go by dates. */
const MOST_CHAPTERS = 5000

/** The work AniList has under this name, when it surely is that one: or else the only one it offers that bears another of its names. */
export async function workNamed(lookup: Lookup, { title, names, last }: Pick<AnimeWork, 'title' | 'names' | 'last'>): Promise<CalendarWork | null> {
  const answer = await lookup({ title, chapterNumbers: Array.from({ length: Math.min(last, MOST_CHAPTERS) }, (_, index) => index + 1), keep: false })
  if (!answer.ok) throw new LookupError(answer.error)
  const keys = new Set([title, ...names].map(nameKey).filter(Boolean)), { match, candidates } = answer.value
  const called = match ? [match] : candidates.filter((media) => anilistNames(media).some((name) => keys.has(nameKey(name))))
  if (called.length !== 1) return null
  const [media] = called
  return { ...workOf({ ...media, names: media.synonyms, country: media.more?.country ?? null, year: media.startYear }), status: media.status, chapters: media.chapters }
}

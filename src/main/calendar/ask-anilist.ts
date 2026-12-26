/** What the calendar asks AniList: the most famous running works, works by their number, a search, and what begins soon. */
import { readAniListWork, type CalendarWork } from '../../shared/calendar/work'
import type { AniListClient } from '../anilist'
import { LookupError } from '../lookup'

/** Only the second version of the state knows works that are on a break; the first calls them running. */
export const FIELDS = 'id title { romaji english native } synonyms countryOfOrigin format status(version: 2) chapters popularity startDate { year month day } coverImage { extraLarge large } siteUrl'
/** Novels have the names of their manga, and a day of their own that is never known. */
const READ = 'type: MANGA, format_not: NOVEL, isAdult: false'

export const FAMOUS_QUERY = `query ($page: Int) {
  Page(page: $page, perPage: 50) { media(${READ}, status: RELEASING, sort: POPULARITY_DESC) { ${FIELDS} } }
}`
/** Of any state: a search has to know the finished ones too, however they are typed. */
export const KNOWN_QUERY = `query ($page: Int) {
  Page(page: $page, perPage: 50) { media(${READ}, sort: POPULARITY_DESC) { ${FIELDS} } }
}`
export const COMING_QUERY = `query {
  Page(page: 1, perPage: 12) { media(${READ}, status: NOT_YET_RELEASED, sort: POPULARITY_DESC) { ${FIELDS} } }
}`
export const BY_NUMBER_QUERY = `query ($ids: [Int]) {
  Page(page: 1, perPage: 50) { media(id_in: $ids, type: MANGA) { ${FIELDS} } }
}`
export const NAMED_QUERY = `query ($search: String) {
  Page(page: 1, perPage: 14) { media(${READ}, search: $search, sort: SEARCH_MATCH) { ${FIELDS} } }
}`
/** How many works fit into one question. */
export const AT_ONCE = 50

export type AniList = Pick<AniListClient, 'query'>

async function works(client: AniList, query: string, variables: Record<string, unknown> = {}): Promise<CalendarWork[]> {
  const data = await client.query<{ Page?: { media?: unknown } } | null>(query, variables)
  const media = data?.Page?.media
  const found = (Array.isArray(media) ? media : []).flatMap((one) => readAniListWork(one) ?? [])
  // Something else answered in its place, or the answer is broken. That is not "there are none".
  if (!Array.isArray(media) || (media.length > 0 && !found.length)) throw new LookupError('server')
  return found
}

export const famousWorks = (client: AniList, page: number): Promise<CalendarWork[]> => works(client, FAMOUS_QUERY, { page })
export const knownWorks = (client: AniList, page: number): Promise<CalendarWork[]> => works(client, KNOWN_QUERY, { page })
export const comingWorks = (client: AniList): Promise<CalendarWork[]> => works(client, COMING_QUERY)
export const worksByNumber = (client: AniList, ids: readonly number[]): Promise<CalendarWork[]> => works(client, BY_NUMBER_QUERY, { ids: ids.slice(0, AT_ONCE) })
export const worksNamed = (client: AniList, words: string): Promise<CalendarWork[]> => works(client, NAMED_QUERY, { search: words.slice(0, 100) })

/** What the page asks AniList: fifty works in one question, by their numbers. By a name every work would cost one of its thirty questions a minute. */
import { kindFromCountry } from '../../shared/kinds'
import type { AniListClient } from '../anilist'
import { LookupError } from '../lookup'
import type { AniListFacts } from './arrange'

export const FEED_QUERY = `query ($ids: [Int]) {
  Page(page: 1, perPage: 50) { media(id_in: $ids, type: MANGA) { id isAdult genres popularity countryOfOrigin format bannerImage } }
}`
/** How many works fit into one question. */
export const AT_ONCE = 50

const NOTHING: AniListFacts = { adult: false, ecchi: false, readers: 0, kind: null }

/** An answer for each of the numbers: one that AniList does not have any more is nothing special. */
export async function askAniList(client: Pick<AniListClient, 'query'>, numbers: readonly number[]): Promise<Map<number, AniListFacts>> {
  const asked = numbers.slice(0, AT_ONCE)
  const data = await client.query<{ Page?: { media?: unknown } } | null>(FEED_QUERY, { ids: asked })
  const media = data?.Page?.media
  // Something else answered in its place.
  if (!Array.isArray(media)) throw new LookupError('server')
  const said = new Map((media as Record<string, unknown>[]).map((one) => [one.id, one]))
  return new Map(asked.map((number) => {
    const one = said.get(number)
    if (!one) return [number, NOTHING]
    const genres = Array.isArray(one.genres) ? one.genres : []
    return [number, {
      adult: one.isAdult === true, ecchi: genres.includes('Ecchi') || genres.includes('Hentai'), readers: typeof one.popularity === 'number' ? one.popularity : 0,
      kind: kindFromCountry(typeof one.countryOfOrigin === 'string' ? one.countryOfOrigin : null, typeof one.format === 'string' ? one.format : null),
      ...(typeof one.bannerImage === 'string' && one.bannerImage.startsWith('https://') ? { art: one.bannerImage } : {})
    }]
  }))
}

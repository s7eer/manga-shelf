/** What the page asks AniList: fifty works in one question, by their numbers, or one by its name, which costs one of its thirty questions a minute. */
import { kindFromCountry, type WorkKind } from '../../shared/kinds'
import { nameKey } from '../../shared/title-key'
import type { AniListClient } from '../anilist'
import { LookupError } from '../lookup'
import type { AniListFacts } from './arrange'
import type { LearnedWork } from './known-works'

export const FEED_QUERY = `query ($ids: [Int]) {
  Page(page: 1, perPage: 50) { media(id_in: $ids, type: MANGA) { id isAdult genres popularity countryOfOrigin format bannerImage } }
}`
/** How many works fit into one question. */
export const AT_ONCE = 50
/** Several works can have one name: "Orange" has five. */
export const NAME_QUERY = `query ($search: String) {
  Page(page: 1, perPage: 6) { media(search: $search, type: MANGA, sort: SEARCH_MATCH) { id title { romaji english native } synonyms isAdult genres tags { name rank } averageScore popularity countryOfOrigin format bannerImage } }
}`

const NOTHING: AniListFacts = { adult: false, ecchi: false, readers: 0, kind: null }

const textsIn = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).filter((text): text is string => typeof text === 'string' && text.length > 0)
function factsOf(one: Record<string, unknown>): AniListFacts {
  const genres = textsIn(one.genres)
  return {
    adult: one.isAdult === true, ecchi: genres.includes('Ecchi') || genres.includes('Hentai'), readers: typeof one.popularity === 'number' ? one.popularity : 0,
    kind: kindFromCountry(typeof one.countryOfOrigin === 'string' ? one.countryOfOrigin : null, typeof one.format === 'string' ? one.format : null),
    ...(typeof one.bannerImage === 'string' && one.bannerImage.startsWith('https://') ? { art: one.bannerImage } : {})
  }
}

const media = (data: { Page?: { media?: unknown } } | null): Record<string, unknown>[] => {
  const list = data?.Page?.media
  // Something else answered in its place.
  if (!Array.isArray(list)) throw new LookupError('server')
  return list as Record<string, unknown>[]
}

/** An answer for each of the numbers: one that AniList does not have any more is nothing special. */
export async function askAniList(client: Pick<AniListClient, 'query'>, numbers: readonly number[]): Promise<Map<number, AniListFacts>> {
  const asked = numbers.slice(0, AT_ONCE)
  const said = new Map(media(await client.query(FEED_QUERY, { ids: asked })).map((one) => [one.id, one]))
  return new Map(asked.map((number) => { const one = said.get(number); return [number, one ? factsOf(one) : NOTHING] }))
}

const HAREM = /^(?:(?:Female|Male|Mixed Gender) Harem|Loli|Shota|Incest)$/
const LOVE = /^(?:Romance|Boys' Love|Yuri|Hentai)$/
/** So many of a hundred readers have to say that it is about this. */
const SURE = 60
/** A mark nobody has given yet: no better and no worse than most. */
const USUAL_MARK = 7
/** "SPY×FAMILY" is "Spy x Family" on most sites. */
const keysOf = (name: string): string[] => [name, name.replaceAll('×', 'x')].map(nameKey)

/** The works AniList finds under this name, with the names each of them has, and what else it says of them. */
export async function askByName(client: Pick<AniListClient, 'query'>, name: string): Promise<{ work: LearnedWork; facts: AniListFacts }[]> {
  return media(await client.query(NAME_QUERY, { search: name }, null, undefined, true)).flatMap((one) => {
    const facts = factsOf(one), { kind, adult, ecchi, readers } = facts, title = (one.title ?? {}) as Record<string, unknown>
    if (typeof one.id !== 'number' || kind === 'novel') return []
    const names = [...new Set([title.romaji, title.english, title.native, ...textsIn(one.synonyms)].flatMap((said) => textsIn(said).flatMap(keysOf)))].filter(Boolean)
    const tags = (Array.isArray(one.tags) ? one.tags as { name?: unknown; rank?: unknown }[] : []).flatMap(({ name: tag, rank }) => (typeof tag === 'string' && Number(rank) >= SURE ? [tag] : []))
    const work: LearnedWork = {
      number: one.id, kind: (kind ?? 'comic') as Exclude<WorkKind, 'novel'>, names, adult, ecchi, readers, mark: typeof one.averageScore === 'number' ? one.averageScore / 10 : USUAL_MARK,
      love: textsIn(one.genres).some((genre) => LOVE.test(genre)) || tags.some((tag) => LOVE.test(tag)), harem: tags.some((tag) => HAREM.test(tag))
    }
    return [{ work, facts }]
  })
}

/**
 * Merging the answers of several sites into one list of works. A work goes by many
 * names: "Attack on Titan" on one site is "Shingeki no Kyojin" on the next, and some
 * sites send all the names they know. Pure functions, no React.
 */
import type { SourceId, SourceMangaSummary } from '../../../shared/sources'
import { workKey } from '../../../shared/title-key'
import { nameFromUrl } from '../../../shared/web-series'
import { howNamed } from '../library/find-works'

export interface FoundWork {
  key: string
  title: string
  thumbnail: string | null
  novel: boolean
  /** Where it was found, in the order the sites answered. */
  places: SourceMangaSummary[]
  /** How well it answers what was typed (see howNamed). 0 = its site thought of something else. */
  rank: number
}

export type SiteAnswer = { items: SourceMangaSummary[] } | { failed: true }
export type SiteAnswers = Partial<Record<SourceId, SiteAnswer>>

/** How well a name answers what was typed, or the best of several names or wordings. */
export const relevance = (names: string | readonly string[], wanted: string | readonly string[]): number =>
  Math.max(0, ...[wanted].flat().map((query) => howNamed(query, [names].flat())))

/** An edition, or something of a fan, beside the real work: it often has the name of that one among its own. */
const BESIDE = /\b(?:colou?r(?:ed|s)?|doujin(?:shi)?|fan(?:[- ]?(?:made|book))?|anthology|version|edition|volume|novel|book|(?:art|data)book|one-?shot)\b|ملون/i
export const isBeside = (title: string): boolean => BESIDE.test(title)
/** The work an edition is of: "Chainsaw Man" for "Chainsaw Man – Fan-made Chapter", "One Piece" for "One Piece Colored". */
function workOfEdition(title: string): string {
  const before = title.slice(0, title.search(BESIDE))
  return before.slice(0, [...before.matchAll(/\s[–—-]\s|[:([]/g)].pop()?.index).trim()
}

/** What else a site calls a work, with the name in its address: "رفع المستوى منفرداً" is at /series/solo-leveling/. */
export function otherNamesOf(item: Pick<SourceMangaSummary, 'names' | 'url'>): string[] {
  const inAddress = nameFromUrl(item.url)
  return [...(item.names ?? []), ...(inAddress ? [inAddress] : [])]
}

const keyOf = (name: string, novel: boolean): string => `${workKey(name)}${novel ? ' novel' : ''}`
/** Two or three letters are the short name of many works. */
export const tellsApart = (name: string): boolean => { const key = workKey(name); return key.length > 3 || (key.length > 1 && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(key)) }

interface Entry extends FoundWork {
  at: number
  /** Which one was found first. */
  turn: number
  /** The entry it became a part of. */
  into?: Entry
}
const root = (entry: Entry): Entry => (entry.into ? root(entry.into) : entry)

/** `other` is the same work: its places go over to the one that was found first, except where a site has both. */
function join(a: Entry, b: Entry, wanted: readonly string[]): void {
  const [first, second] = a.turn < b.turn ? [a, b] : [b, a]
  const here = new Set(first.places.map((place) => place.sourceId))
  const stays = second.places.filter((place) => here.has(place.sourceId))
  const goes = second.places.filter((place) => !here.has(place.sourceId))
  if (!goes.length) return
  if (relevance(second.title, wanted) > relevance(first.title, wanted)) first.title = second.title
  first.places.push(...goes)
  first.thumbnail ??= second.thumbnail
  first.at = Math.min(first.at, second.at)
  first.rank = Math.max(first.rank, second.rank)
  second.places = stays
  if (stays.length) second.rank ||= first.rank ? 1 : 0
  else second.into = first
}

/**
 * Merge the sites' answers: best match first, then the works found on more sites. `wanted` is what was typed, and the
 * same name in Latin letters once that is known.
 */
export function mergeResults(wanted: string | readonly string[], order: readonly SourceId[], answers: SiteAnswers): FoundWork[] {
  const queries = [wanted].flat()
  const works = new Map<string, Entry>()
  const answered = order.flatMap((id) => { const answer = answers[id]; return answer && 'items' in answer ? [answer.items] : [] })
  for (const items of answered) items.forEach((item, index) => {
    // The novel and the manga of one name are two works.
    const novel = item.kind === 'novel'
    const key = workKey(item.title) ? keyOf(item.title, novel) : item.url
    const others = relevance(otherNamesOf(item), queries)
    const rank = Math.max(relevance(item.title, queries), isBeside(item.title) ? Math.min(others, 2) : others)
    const work = works.get(key)
    if (!work) works.set(key, { key, title: item.title, thumbnail: item.thumbnail, novel, places: [item], rank, at: index, turn: works.size })
    else {
      work.rank = Math.max(work.rank, rank)
      if (work.places.some((place) => place.sourceId === item.sourceId)) return
      work.places.push(item)
      work.thumbnail ??= item.thumbnail
      work.at = Math.min(work.at, index)
    }
  })
  for (const items of answered) {
    const titles = new Set(items.map((item) => keyOf(item.title, item.kind === 'novel')))
    for (const item of items) {
      if (isBeside(item.title)) continue
      const novel = item.kind === 'novel'
      const own = works.get(keyOf(item.title, novel))
      for (const name of own ? otherNamesOf(item) : []) {
        const key = keyOf(name, novel)
        const other = works.get(key)
        // A site that has a work of that very name means another one.
        if (other && tellsApart(name) && !titles.has(key) && root(other) !== root(own!)) join(root(own!), root(other), queries)
      }
    }
  }
  const all = [...works.values()].filter((work) => !work.into)
  // Some sites answer anything with their newest works: drop those once real matches exist.
  const real = all.some((work) => work.rank > 0) ? all.filter((work) => work.rank > 0) : all
  return real.sort((a, b) => b.rank - a.rank || b.places.length - a.places.length || a.at - b.at)
    .map(({ at: _at, turn: _turn, into: _into, ...work }) => work)
}

const ARABIC = /\p{Script=Arabic}/u
/** Latin letters and no others: "NARUTO -ナルト-" is no name to search an English site for. */
const inLatin = (name: string): boolean => /\p{Script=Latin}/u.test(name) && !/(?!\p{Script=Latin})\p{L}/u.test(name)
/** Titles of novels by fans are long, and the name of the work they are about is a part of them. */
const MOST_WORDS = 8

/**
 * What a work is called in Latin letters whose Arabic name was typed, as far as the answers tell: most sites only
 * search for that. Some know both names of a work, or of an edition of it. Failing that, the English titles of novels by fans hold it:
 * "سولو ليفلينج" is heard in "Inside the world of Solo Leveling".
 */
export function latinName(query: string, order: readonly SourceId[], answers: SiteAnswers): string | null {
  if (!ARABIC.test(query)) return null
  const [best] = mergeResults(query, order, answers).filter((work) => work.rank === 3 && !work.novel)
  if (best) {
    // The site that knows the most names of it has the English one first.
    const names = [...best.places].sort((a, b) => (b.names?.length ?? 0) - (a.names?.length ?? 0)).flatMap((place) => [...(place.names ?? []), place.title]).filter(inLatin)
    const name = names.find((entry) => relevance(entry, query) === 3) ?? names[0]
    if (name) return name
  }
  const all = Object.values(answers).flatMap((answer) => (answer && 'items' in answer ? answer.items : []))
  const edition = all.find((item) => item.kind !== 'novel' && isBeside(item.title) && inLatin(item.title) && relevance(otherNamesOf(item), query) === 3)
  if (edition && workOfEdition(edition.title)) return workOfEdition(edition.title)
  for (const name of all.flatMap((item) => [...(item.names ?? []), item.title]).filter(inLatin)) {
    const words = name.split(/\s+/).slice(0, 14)
    for (let length = 1; length <= Math.min(MOST_WORDS, words.length); length++) for (let from = 0; from + length <= words.length; from++) {
      const part = words.slice(from, from + length).join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
      if (part && relevance(part, query) === 3) return part
    }
  }
  return null
}

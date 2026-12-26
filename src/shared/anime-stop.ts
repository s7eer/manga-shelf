/**
 * Where the anime of a work stopped, in the chapters of its manga, read from the two texts people write at MangaUpdates:
 * "Vol 8, Chap 63 (S1) / Vol 16, Chap 137 (S2) / Vol 21, Chap 181 Page 14 (S3)". Pure; docs/anime-stops.md says which end counts.
 */
import type { WorkKind } from './kinds'

/** The last chapter that a season shows, or a film, or another telling of the same story. */
export interface AnimeEnd {
  /** Its number, as the work itself counts. Infinity = none of those before it is where the anime stops, and nobody has written down which one is: no list has that chapter. */
  chapter: number
  /** It stops inside that chapter, at this page of it as printed. Absent = at its end, or nobody has written it down. */
  page?: number
  /** "Season 3", "Season 1, part 2", "Season 2 (2024)", "Reze Movie", "2011"; "2003, episode 34" where it is not the end of that one. */
  name?: string
  /** The anime still runs, and this is how far it was when somebody last wrote it down: "episode 1180". */
  until?: string
  /** The season of the work itself, where its chapters count anew in each: chapter 110 of season 2. */
  season?: number
  /**
   * The chapter of the list it stands at: its address on a site, its key in the library. Nothing is drawn for an end without one: the
   * list does not have that chapter, or counts in another way. Only useAnimeStop knows the list, so only what it gives has this.
   */
  at?: string
}

/** Rising by chapter. The last one is where the anime stops, also when a list does not have that chapter: then no other one is called so. */
export interface AnimeStop { ends: AnimeEnd[] }

/** A chapter in the list of a page or a reader. */
export interface ListedChapter {
  /** Its address or its key. */
  id: string
  /** Null for an extra without one. */
  number: number | null
}

/** What the window knows of a work somebody has open. */
export interface AnimeWork {
  /** What it is looked for by: its name in Latin letters, where it has one. */
  title: string
  /** Every other name it goes by. */
  names: string[]
  kind: WorkKind | null
  /** The last whole chapter that is listed. Of several works with one name it can tell which is meant. */
  last: number
  /** Its entry at AniList, where it is linked. */
  entry: { id: number; title: string; romaji: string | null; native: string | null; names: string[]; country: string | null; year: number | null } | null
}

export interface AnimeApi {
  /** Where its anime stopped: what is kept, or asked for just now. Null = it has none, or nobody knows, or it is switched off. */
  animeStop(work: AnimeWork): Promise<AnimeStop | null>
}

/* ---------- the texts ---------- */

/** What an entry says of the anime: from where it tells the story, and how far. */
export interface AnimeText { start: string; end: string }

/** "Vol 21, Chap 181 Page 14"; for a webtoon "S2, Chap 110" is a season of the work, and "Chap 110" has no volume. */
const VOLUME = String.raw`v(?:ol(?:ume)?s?)?\.?\s*\d{1,3}(?:\.\d)?(?:\s*-\s*\d{1,3})?`
const prefix = (group: string): string => String.raw`(?:${VOLUME}|s(?:eason)?\.?\s*(?<${group}>\d{1,2}))\s*[,;:]?\s*`
const UNIT = String.raw`c(?:h(?:ap(?:ter)?s?)?)?\.?\s*`
const NUMBER = String.raw`(?:\d{1,3},\d{3}|\d{1,4})(?:\.\d{1,2})?(?!\d)`
const CHAPTER = String.raw`${UNIT}(?<from>${NUMBER})(?:\s*-\s*(?:(?:${prefix('laterSeason')})?${UNIT})?(?<to>${NUMBER}))?`
const PAGE = String.raw`(?:\s*,?\s*p(?:ages?|g)?\.?\s*(?:\d{1,3}\s*-\s*)?(?<page>\d{1,3})\b)?`
const PLACE = new RegExp(String.raw`^(?:${prefix('season')})?${CHAPTER}${PAGE}`, 'i')
/** "S1: Vol 8, Chap 63": its name can stand before the place, too. */
const LABEL = /^([^()[\]]{1,24}?)\s*[:=]\s*(?=v(?:ol|\d)|c(?:h|\d))/i

/** A slash can be missing just after a place. Leave the commas in "Vol 8, Chap 63" and in notes alone. */
function placesIn(part: string): string[] {
  const places: string[] = []
  let words = part.trim()
  while (words) {
    const label = LABEL.exec(words)?.[0] ?? '', place = PLACE.exec(words.slice(label.length))
    if (!place) break
    const after = label.length + place[0].length
    const between = /^\s*(?:[([][^)\]]*[)\]]\s*[,;-]?|[,;])\s*/.exec(words.slice(after))
    if (!between) break
    const next = after + between[0].length
    const following = PLACE.exec(words.slice(next))
    // "Chap 82-100, 485" lists other chapters beside the end.
    if (!following || /^,\s*\d/.test(words.slice(next + following[0].length))) break
    places.push(words.slice(0, next).trim())
    words = words.slice(next)
  }
  if (words) places.push(words)
  return places
}

/** The parts between the slashes. One in brackets belongs to a name: "(DBZ/Kai)". */
function partsOf(text: string): string[] {
  const line = text.slice(0, 2000).replace(/<br\s*\/?>|[\r\n]+/gi, ' / ').replace(/<[^>]*>/g, ' ').replace(/[–—~]/g, '-').replace(/\s+/g, ' ')
  const parts = ['']
  let depth = 0
  for (const sign of line) {
    if (sign === '(' || sign === '[') depth++
    if (sign === ')' || sign === ']') depth = Math.max(0, depth - 1)
    if (sign === '/' && !depth) parts.push('')
    else parts[parts.length - 1] += sign
  }
  // A bracket that nobody closed has swallowed the slashes behind it.
  const whole = depth ? line.split(/\/(?=\s*(?:v|c|s\d|tb))/i) : parts
  return whole.flatMap(placesIn)
}

interface Season { of: string; season: number; part: number | null }
interface Part extends Omit<AnimeEnd, 'chapter'> {
  chapter: number | null
  /** Its name says which season it is. */
  show: Season | null
  /** The anime was there with this episode, and not with the last one of its season. */
  episode?: number
  /** Nothing says that it left the manga there: the rest of the season went on. */
  isMidway: boolean
  /** It only adds something to what was said, and names no season: "Skips Chap 5-7", "Chap 700 adapted in Boruto EP 24". */
  isNote: boolean
  /** It has a story of its own. */
  isOwn: boolean
}

const SEASON = /^(?:(\d{4})\s+)?s(?:eason)?\s*(\d{1,2})(?:\s*,?\s*(?:p(?:art|t)?|c(?:our)?)\.?\s*(\d{1,2}))?$/i
const EPISODE = String.raw`ep(?:isode)?s?\.?\s*(?:\d{1,4}\s*-\s*)?(\d{1,4})`
const AS_OF = new RegExp(String.raw`\bas of\s+(?:(s(?:eason)?\s*\d{1,2}(?:p\d)?)\s*,?\s*)?${EPISODE}`, 'i')
const EPISODES = new RegExp(String.raw`[\s,;]*\b${EPISODE}`, 'gi'), LAST_EPISODE = new RegExp(String.raw`\b${EPISODE}\s*$`, 'i')
/** What a season does with the story is no name of it, and neither is that it is an anime. */
const NO_NAME = /\b(?:skip|abridg|adapt|chang|differ|diverg|deviat|cover|includ|material|canon|original|after|before|until|only|mostly|half|chap|vol|page|unknown|tb[acd])|^(?:the )?(?:anime|tv|series|tv series)$/i
/** A sentence that was cut in two, and a letter alone. "Root A" is a name. */
const IS_NAME = /^(?=.*[\p{L}\p{N}].*[\p{L}\p{N}])(?!.*\s(?:and|as|at|by|for|from|in|of|or|the|to|with)$)/u
const LONGEST_NAME = 40

/** "S1P2 + OVA" is season 1, part 2; "2003 EP 34" is the one of 2003, with its episode 34; "Reze Movie" is called so. */
function nameOf(bracket: string): Pick<Part, 'name' | 'show' | 'episode'> {
  const words = bracket.replace(AS_OF, '$1'), [, last] = LAST_EPISODE.exec(words) ?? [], episode = last ? { episode: Number(last) } : {}
  const pieces = words.replace(EPISODES, '').split('+').map((piece) => piece.replace(/^[\s,;]+|[\s,;]+$/g, '')).filter(Boolean)
  for (const piece of pieces) {
    const [, year, season, part] = SEASON.exec(piece) ?? []
    if (season) return { name: `Season ${Number(season)}${part ? `, part ${Number(part)}` : ''}${year ? ` (${year})` : ''}`, show: { of: year ?? '', season: Number(season), part: part ? Number(part) : null }, ...episode }
  }
  const name = pieces.join(' + ').replace(/ P(\d)$/, ', part $1')
  if (!name) return { show: null, ...episode }
  return { ...(name.length <= LONGEST_NAME && IS_NAME.test(name) && !NO_NAME.test(name) ? { name, ...episode } : {}), show: null }
}

/** A season with a story of its own is no place in the manga, wherever it is said to end. One that leaves the manga for "an original ending" is. */
const OWN_STORY = /\b(?:mostly|entirely|completely|fully|largely) (?:anime.)?original\b(?!.{0,3}ending)|\bnot canon\b|\bnon.?canon\b/i
/** From there on the anime has a story of its own. */
const LEAVES = /\b(?:original|diverg|deviat|filler)/i
const IS_NOTE = /^(?:skip|abridge|adapt|omit)|^(?:all|both|some|most|note|with|and|but|also|the)\b/i
const IS_TOLD_ELSEWHERE = /^\s*(?:(?:is|are|was|were) )?(?:adapted|skipped|omitted)\b/i

/** So many chapters before an end are looked at for a gap. */
const LAST_ONES = 10
/**
 * "Vol 16, Chap 160 (Movie) Skips Chap 77, 152-158": most of the last chapters were left out, so the anime jumped to that end. It told
 * the story as far as 151, and whoever reads on goes on there. Null where there is no such gap.
 */
function beforeGap(end: number, note: string): number | null {
  const [, list = ''] = /\bskip(?:s|ped)?\b([^(]*)/i.exec(note) ?? []
  const ranges = [...list.matchAll(/(\d{1,4})(?:\.\d+)?(?:\s*-\s*(\d{1,4}))?/g)].map(([, from, to = from]) => [Number(from), Number(to)])
  const isSkipped = (chapter: number): boolean => ranges.some(([from, to]) => chapter >= from && chapter <= to)
  const last = Array.from({ length: LAST_ONES }, (_, index) => Math.floor(end) - index), skipped = last.filter(isSkipped)
  if (skipped.length * 2 <= LAST_ONES) return null
  let before = skipped[0]
  while (isSkipped(before)) before--
  return before > 0 ? before : null
}

function readPart(text: string): Part {
  const [label = '', called = ''] = LABEL.exec(text) ?? [], words = text.slice(label.length)
  const place = PLACE.exec(words), { season: firstSeason, laterSeason: season = firstSeason, from = '', to: last = from, page } = place?.groups ?? {}, rest = words.slice(place?.[0].length ?? 0)
  const [, bracket = called] = /^[^([]{0,12}[([]([^)\]]*)/.exec(rest) ?? []
  const isNote = place ? IS_TOLD_ELSEWHERE.test(rest) : IS_NOTE.test(words)
  // "Chap 0-9" is the ninth chapter before the first, and no way to say 9.
  const first = Number(from.replace(',', '')), to = Number(last.replace(',', ''))
  const isPlace = !!place && !isNote && to > 0 && to >= first && (first > 0 || last === from)
  const until = AS_OF.exec(words)?.[2], told = isPlace ? beforeGap(to, rest) : null, named = nameOf(bracket)
  return {
    ...named, isNote, isOwn: OWN_STORY.test(words), isMidway: named.episode !== undefined && !LEAVES.test(words), chapter: isPlace ? told ?? to : null, ...(isPlace && !told && Number(page) > 0 ? { page: Number(page) } : {}),
    ...(until ? { until: `episode ${Number(until)}` } : {}), ...(season ? { season: Number(season) } : {})
  }
}

type Place = Pick<Part, 'season' | 'chapter' | 'page'>
/** Which chapter comes first. */
const byChapter = (a: Place, b: Place): number => (a.season ?? 0) - (b.season ?? 0) || a.chapter! - b.chapter!
const byPlace = (a: Place, b: Place): number => byChapter(a, b) || (a.page ?? Infinity) - (b.page ?? Infinity) || 0

/* ---------- which end counts ---------- */

/** What AniList has of a work: the first days of its series and of its films, also of those that are still to come. */
export interface Aired {
  series: string[]
  films: string[]
  /** Another series is to come, on a day nobody knows yet. */
  awaited?: true
}

const IS_FILM = /\b(?:movie|film|ova|ona|special|pv)\b/i

/** How many series the ends speak of. Season 3 means that there were two before it, and part 2 that there was one. */
function seriesIn(ends: readonly Part[]): number {
  const shows = new Map<string, number[]>()
  let others = 0
  for (const { show, name } of ends) {
    if (!show) { if (!name || !IS_FILM.test(name)) others++; continue }
    const parts = shows.get(show.of) ?? []
    parts[show.season - 1] = Math.max(parts[show.season - 1] ?? 1, show.part ?? 1)
    shows.set(show.of, parts)
  }
  return others + [...shows.values()].reduce((sum, parts) => sum + Array.from(parts, (count) => count ?? 1).reduce((a, b) => a + b, 0), 0)
}

/** The same of films: "Movie 3" is the third. */
const filmsIn = ({ end }: AnimeText): number => { const films = [...end.matchAll(/\b(?:movie|film)s?(?:\s+(\d{1,2})\b)?/gi)]; return Math.max(0, films.length, ...films.map(([, number]) => Number(number ?? 0))) }

type Parts = ReturnType<typeof readParts>
type End = Parts['ends'][number]

const isFilm = ({ show, name }: End): boolean => !show && !!name && IS_FILM.test(name)
/** Can AniList say more than the text? Not where it ends with a telling that has a name of its own: nobody knows which of its entries that is. */
function isOpenToMore({ ends, goesOn, isElsewhere }: Parts): boolean {
  const last = ends.at(-1)
  return !!last && !last.until && !isElsewhere && (goesOn || !!last.show || !last.name || isFilm(last))
}
export const asksAniList = (text: AnimeText): boolean => isOpenToMore(readParts(text))

/**
 * Does the anime go on after the last end? The text says so when it names a season without an end. That one may not have begun:
 * until it does, the anime stops where the text says. Or more has been shown than the text knows: another series, or a film after
 * the last one. A film that only tells a season again is taken for one, too; then less is said than could be.
 */
function isUnfinished(parts: Parts, films: number, { series, films: shown, awaited }: Aired, today: string): boolean {
  const aired = series.filter((day) => day <= today).sort(), known = seriesIn(parts.ends)
  if (parts.goesOn) return aired.length > known || !(awaited || aired.length < series.length)
  if (!isOpenToMore(parts)) return false
  const seen = shown.filter((day) => day <= today).sort(), last = aired.at(-1), film = seen.at(-1)
  // Which of its films the text ends with AniList does not say. A series that is newer than all of them goes on behind it.
  if (isFilm(parts.ends.at(-1)!)) return !!last && !!film && last > film
  return aired.length > known || (!!last && !!film && film > last && seen.length > films)
}

/**
 * A film or an OVA can tell something far ahead: when it begins more than so many chapters behind the last one that was shown before, nobody
 * who has seen it goes on behind it, and it is not where the anime stops.
 */
const JUMP = 10
const hasJumped = (last: End, before: readonly End[], begins: readonly Part[]): boolean => {
  const own = last.show ? undefined : begins.find(({ show, chapter, name, season }) => !show && chapter !== null && name === last.name && season === last.season)
  return !!own && own.chapter! - Math.max(0, ...before.map(({ chapter }) => chapter)) > JUMP
}

/** `isElsewhere`: the anime does not stop at the last end. It lies in the middle of a season, or was told far ahead. */
function readParts({ start, end }: AnimeText): { ends: (Part & { chapter: number })[]; goesOn: boolean; isElsewhere: boolean } {
  const parts = partsOf(end).map(readPart), starts = partsOf(start).map(readPart)
  const isEnd = (part: Part): part is Part & { chapter: number } => part.chapter !== null && !part.isOwn
  const all = parts.filter(isEnd).sort(byPlace)
  // A film that ends where a season does only tells that season again.
  const ends = all.filter((one, index) => !index || byPlace(all[index - 1], one) !== 0), last = ends.at(-1)
  // Some count by seasons of the work and some do not: nobody can say which comes later.
  if (!last || ends.some(({ season }) => (season === undefined) !== (last.season === undefined))) return { ends: [], goesOn: false, isElsewhere: false }
  /** A season begins where the last one ended, or behind it, and its end is not told. */
  const begins = starts.some((one) => {
    const after = one.chapter === null || one.isOwn ? -1 : byChapter(one, last)
    return after > 0 || (after === 0 && !!one.name && ends.every(({ name }) => name !== one.name))
  })
  /** "TBA", "Vol 12 (S3)", or a season with a story of its own. */
  const isOpen = parts.slice(parts.findLastIndex(isEnd) + 1).some(({ isNote }) => !isNote)
  return { ends, goesOn: !last.until && (begins || isOpen), isElsewhere: last.isMidway || hasJumped(last, ends.slice(0, -1), starts) }
}
/** An end as others get it, called "Season 1, episode 18" or "Episode 36" where it is no end of a season. */
function toldOf({ chapter, page, name, episode, until, season }: End): AnimeEnd {
  const called = [name, episode === undefined ? '' : `${name ? 'e' : 'E'}pisode ${episode}`].filter(Boolean).join(', ')
  return { chapter, ...(page ? { page } : {}), ...(called ? { name: called } : {}), ...(until ? { until } : {}), ...(season === undefined ? {} : { season }) }
}

/** Null when there is nothing to read. `aired`: what AniList has, as far as it was asked. */
export function readAnime(text: AnimeText, aired?: Aired, today = ''): AnimeStop | null {
  const parts = readParts(text), last = parts.ends.at(-1)
  if (!last) return null
  const goesOn = parts.isElsewhere || (aired ? isUnfinished(parts, filmsIn(text), aired, today) : parts.goesOn)
  return { ends: [
    ...parts.ends.map(toldOf),
    ...(goesOn ? [{ chapter: Infinity, ...(last.season === undefined ? {} : { season: last.season }) }] : [])
  ] }
}
/** The anime runs, or will soon: what is known of it is soon out of date. */
export function isRunning(text: AnimeText, stop: AnimeStop): boolean {
  const { goesOn, isElsewhere } = readParts(text)
  return goesOn || stop.ends.some(({ chapter, until }) => !!until || (chapter === Infinity && !isElsewhere))
}

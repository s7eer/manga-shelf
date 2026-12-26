/**
 * What each site has of one work: which chapters can be read there, on one ruler for all of them, and where somebody who
 * wants to read it in a language is best off. Pure, no React.
 */
import { orderChapters, unlocked } from '../../../shared/chapter-order'
import { languageName } from '../../../shared/languages'
import type { SourceChapter, SourceId, SourceInfo } from '../../../shared/sources'
import { strayNumbers } from '../../../shared/stray-numbers'
import { chaptersOf, type NumberedChapter } from '../strips/chapter-ruler'
import { keepOrder } from './found-order'

/** The chapters somebody can read on a site. */
export interface Stock {
  /** Whole numbers from 1 on, each once and in order. */
  numbers: readonly number[]
  /** All that can be read, also the ones without a number and the halves. */
  count: number
}

const upTo = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1)
/** So many chapters have to be there twice before a list counts as one that begins again. */
const ANEW = 1.25

/** Does the list begin again in every season or volume? Its numbers fall back to the beginning then, and not only for one that came late. */
function countsAnew(oldestFirst: readonly number[]): boolean {
  let most = 0, begins = 0
  for (const number of oldestFirst) {
    if (number <= 2 && most >= 10) { begins++; most = number } else most = Math.max(most, number)
  }
  return begins > 0 && oldestFirst.length > new Set(oldestFirst).size * ANEW
}

/** `chapters`: a site's list, the newest first. Halves and the prologue belong to the chapters beside them. */
export function stockOf(chapters: readonly SourceChapter[], novel = false): Stock {
  const open = unlocked(chapters), rows = orderChapters(open, { novel }).map(({ chapter }) => chapter)
  // A notice called chapter 9999 is no chapter; one that others count on from is.
  const far = [...strayNumbers(rows)], strays = new Set(far.filter((one) => !far.some((other) => other !== one && Math.abs(other.number! - one.number!) <= 1)))
  const whole = rows.flatMap((chapter) => (Number.isInteger(chapter.number) && chapter.number! > 0 && !strays.has(chapter) ? [chapter.number!] : []))
  const listed = open.flatMap(({ number }) => (Number.isInteger(number) && number! > 0 ? [number!] : [])).reverse()
  // Without numbers, or with ones that come again and again, a chapter is known by its place in the list.
  if (!whole.length || countsAnew(listed)) return { numbers: upTo(whole.length || rows.length), count: rows.length }
  return { numbers: [...new Set(whole)].sort((a, b) => a - b), count: rows.length }
}

/** Who counts a prologue or an extra has a few more than the last number says; of a long work up to this share of it. */
const EXTRAS = 3, EXTRAS_SHARE = 0.1
/** The last chapter anywhere. `known`: how many a finished work has, where somebody says so: then it shows when no site has the end. */
export function lastOf(stocks: readonly Stock[], known: number | null = null): number {
  const ends = stocks.map(({ numbers }) => numbers.at(-1) ?? 0), last = Math.max(0, ...ends)
  // Two sites that end at the very same chapter have the end, and what is counted beyond it are extras.
  const extras = ends.filter((end) => end === last).length > 1 ? Math.max(EXTRAS, last * EXTRAS_SHARE) : EXTRAS
  return known !== null && known > last + extras ? known : last
}

/** Is the last chapter still a guess? Somebody is being asked, a site or AniList, and no two sites agree on it. `known`: as above. */
export function isGuess(stocks: readonly Stock[], asking: boolean, known: number | null): boolean {
  const last = lastOf(stocks)
  return asking && !known && stocks.filter(({ numbers }) => (numbers.at(-1) ?? 0) >= last - EXTRAS).length < 2
}

/** The chapters of one site on the ruler all of them share. */
export const onRuler = ({ numbers }: Stock, last: number): NumberedChapter[] => chaptersOf(numbers, { last })

/** What a language button says of the site it leads to: "all 327", "up to chapter 78", "from chapter 216". */
export function reachWords({ numbers, count }: Stock, last: number): string {
  const first = numbers[0], end = numbers.at(-1)
  if (first === undefined || end === undefined) return ''
  if (count === 1) return 'one chapter'
  if (first > 1) return end < last ? `chapters ${first} to ${end}` : `from chapter ${first}`
  return end < last || numbers.length < last ? `up to chapter ${end}` : `all ${last}`
}

/** A site that has the work, or may have it. */
export interface Place {
  site: SourceInfo
  /** The page of the work there. */
  url: string
  /** Where the site stands in the list of sites. */
  rank: number
  /** `asking`: its chapters are on their way. */
  state: 'asking' | 'here' | 'silent'
  stock: Stock | null
  /** What it is read in there; null while a site of many languages has not said it. */
  language: string | null
}
/** Where a site of many languages stands that does not say more: most of what it has is this. */
export const MOSTLY = 'en'

/** "ar" before "en" before all others, as everywhere on the pages of sites. */
export const FIRST = ['ar', 'en']
export function languagesOf(places: readonly Place[]): string[] {
  const place = (language: string): number => (FIRST.indexOf(language) + 1 || FIRST.length + 1)
  return [...new Set(places.flatMap(({ language }) => language ?? []))].sort((a, b) => place(a) - place(b) || languageName(a).localeCompare(languageName(b)))
}

/** Does reading begin here? A site that lost the first chapters is nothing for somebody who does not know the work. */
const begins = ({ numbers }: Stock): boolean => (numbers[0] ?? Infinity) <= 1
/** Those with the beginning first, then by how much they have. */
export function byStock(a: Stock | null, b: Stock | null): number {
  if (!a?.count || !b?.count) return Number(!!b?.count) - Number(!!a?.count)
  return Number(begins(b)) - Number(begins(a)) || b.numbers.length - a.numbers.length || b.count - a.count
}

/** The site it is read on first, then the ones whose chapters are known, those with more of them first. Equal ones stand as in the list of sites, or the same button would lead elsewhere every time. */
function byWorth(places: readonly Place[], home: SourceId | null): Place[] {
  const states = ['here', 'asking', 'silent']
  return [...places].sort((a, b) => Number(b.site.id === home) - Number(a.site.id === home) || states.indexOf(a.state) - states.indexOf(b.state) || byStock(a.stock, b.stock) || a.rank - b.rank)
}
/**
 * The addresses of the places, as their lines stand. While the sites answer that is the order they came in; once it is `calm`, the
 * fullest come first. `before`: an order that stays, with what comes later behind it.
 */
export function linesOf(places: readonly Place[], home: SourceId | null, { before = null, calm }: { before?: readonly string[] | null; calm: boolean }): string[] {
  const urls = (before || calm ? byWorth(places, home) : places).map(({ url }) => url)
  return before ? keepOrder(before, urls) : urls
}

/** Where to read it in one language. `place` is null while its sites have not said what they have. */
export interface Choice { language: string; place: Place | null }
/** The best place for each language. One that did not say what it has is better than none. `before`: buttons that keep the place they say, unless nothing is there. */
export function choicesOf(places: readonly Place[], home: SourceId | null, before: readonly Choice[] | null = null): Choice[] {
  const sorted = byWorth(places, home), languages = languagesOf(places), usual = languages.filter((language) => FIRST.includes(language))
  // Another language is offered where it is the only one: a site that has neither gives what there is.
  return (usual.length ? usual : languages).flatMap((language): Choice[] => {
    const own = sorted.filter((place) => place.language === language), old = before?.find((choice) => choice.language === language)?.place
    const place = (old && own.find(({ url, stock }) => url === old.url && stock?.count)) || own.find(({ stock }) => stock?.count)
    if (place || own.some(({ state }) => state === 'asking')) return [{ language, place: place ?? null }]
    const silent = own.find(({ state }) => state === 'silent')
    return silent ? [{ language, place: silent }] : []
  })
}
/** The one to begin with: the first language that has the first chapters. */
export const firstChoice = (choices: readonly Choice[]): number => Math.max(0, choices.findIndex(({ place }) => place?.stock && begins(place.stock)))

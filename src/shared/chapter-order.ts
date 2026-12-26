/**
 * A site's chapters in reading order, each with a key of its own.
 *
 * The number alone does not name a chapter. A site can list the beginning of a work
 * as 0A to 0P (sixteen chapters, all "0"), and webtoon sites count anew in every
 * season (S1, S2 and S3 each have a chapter 5). Only the same number with the same
 * words is the same chapter uploaded twice. The work page, the library and the
 * reader's next and previous all go by the order made here.
 */
import type { SourceChapter } from './sources'
import { textHash } from './text-hash'

type Listed = Pick<SourceChapter, 'url' | 'title' | 'number' | 'volume'>

export interface OrderedChapter<T extends Listed = SourceChapter> {
  chapter: T
  key: string
  /** The number is not enough: another chapter has it too, or the work counts in seasons. The site's own words tell them apart. */
  shared: boolean
}

/** Arabic and Persian digits as Latin ones. */
export const latinDigits = (text: string): string =>
  text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))

/** A group in brackets: "[Group B]". "(Part 2)" and "(2)" are a part of the chapter, and stay. */
const IN_BRACKETS = /[[(](?!\s*(?:(?:part|pt\.?|(?:ال)?جزء)\s*)?\d{1,2}\s*[\])])[^\])]*[\])]/g
/** The words of a title without groups in brackets, signs and case. */
export const wordsOf = (title: string): string =>
  latinDigits(title).toLowerCase().replace(IN_BRACKETS, ' ').replace(/[^\p{L}\p{N}.]+/gu, ' ').trim()

const NAMED_SEASONS: Record<string, number> = { الأول: 1, الاول: 1, الثاني: 2, الثالث: 3, الرابع: 4, الخامس: 5 }

/** "S2 - Chapter 5", "Season 2 Ep. 5", "الموسم الثاني": which season, or null. */
export function seasonOf(title: string): number | null {
  const text = latinDigits(title)
  const match = /(?:^|[\s\-–[(])s(?:eason)?\s*0*(\d{1,2})(?=$|[\s\-–.:)\]e])/i.exec(text) ?? /الموسم\s+(\d{1,2})/.exec(text)
  if (match) return Number(match[1])
  const named = /الموسم\s+(الأول|الاول|الثاني|الثالث|الرابع|الخامس)/.exec(text)?.[1]
  return named ? NAMED_SEASONS[named] : null
}

/** The list runs from the newest chapter to the oldest, as sites (and every connector) give it. */
function isNewestFirst(chapters: readonly Listed[]): boolean {
  let down = 0
  let up = 0
  let last: number | null = null
  for (const { number } of chapters) {
    if (number === null) continue
    if (last !== null && number < last) down++
    if (last !== null && number > last) up++
    last = number
  }
  // A list without numbers says nothing about itself; connectors deliver the newest first.
  return down >= up
}

/** "Volume 3" is 3, and "Book 1: Volume 13" comes after "Book 1: Volume 9" and before "Book 2: Volume 1". */
function volumeOf({ volume }: Pick<Listed, 'volume'>): number | null {
  const [first, second = 0] = [...latinDigits(volume ?? '').matchAll(/\d+/g)].map(([digits]) => Number(digits))
  return first === undefined ? null : first + Math.min(second, 999) / 1000
}

/** The season of every chapter, or null when the numbers do not start anew. A novel can count anew in every volume its site names. */
export function seasonsOf(chronological: readonly Pick<Listed, 'title' | 'number' | 'volume'>[]): number[] | null {
  const said = chronological.map((chapter) => seasonOf(chapter.title) ?? volumeOf(chapter))
  const named = said.filter((season): season is number => season !== null)
  if (!named.length) return null
  const first = Math.min(...named)
  let running = first > 1 ? first - 1 : first
  const seasons = said.map((season) => (running = season ?? running))
  // "Season 2 begins" in the name of chapter 101 is not a new count: a number has to be there twice.
  const where = new Map<number, number>()
  const anew = chronological.some(({ number }, index) => {
    if (number === null) return false
    const other = where.get(number)
    where.set(number, seasons[index])
    return other !== undefined && other !== seasons[index]
  })
  return anew ? seasons : null
}

export interface OrderOptions {
  /** Keys that chapters have already, by address: reading places are saved by them, so they stay. */
  known?: ReadonlyMap<string, string>
  /** Keys of chapters that are not in the list: no other one gets them. */
  reserved?: Iterable<string>
  /** Novels: a number that is there twice gets a key made from the address. */
  novel?: boolean
}

/** The numbers of a list start anew, in every season or in every volume. */
export const countsAnew = (listed: readonly Listed[]): boolean => seasonsOf(isNewestFirst(listed) ? [...listed].reverse() : listed) !== null

/** Oldest first. A number listed twice with the same words (two uploads) counts once. */
export function orderChapters<T extends Listed>(listed: readonly T[], { known, reserved = [], novel = false }: OrderOptions = {}): OrderedChapter<T>[] {
  const chronological = isNewestFirst(listed) ? [...listed].reverse() : [...listed]
  const seasons = seasonsOf(chronological)
  const seen = new Set<string>()
  let anchor = Number.NEGATIVE_INFINITY
  const rows = chronological.flatMap((chapter, index) => {
    const { number } = chapter
    const season = seasons?.[index] ?? 0
    if (number !== null) {
      const same = `${season}|${number}|${wordsOf(chapter.title)}`
      if (!novel && seen.has(same)) return []
      seen.add(same)
      anchor = number
    }
    // Something without a number stays right after the chapter it was released after.
    return [{ chapter, season, number: number ?? anchor, special: number === null ? 1 : 0, index }]
  })
  rows.sort((a, b) => a.season - b.season || (a.number < b.number ? -1 : a.number > b.number ? 1 : 0) || a.special - b.special || a.index - b.index)

  const times = new Map<number, number>()
  for (const { chapter } of rows) if (chapter.number !== null) times.set(chapter.number, (times.get(chapter.number) ?? 0) + 1)
  const taken = new Set<string>()
  const keys = new Map<T, string>()
  for (const { chapter } of rows) {
    const key = known?.get(chapter.url)
    if (key && !taken.has(key)) { taken.add(key); keys.set(chapter, key) }
  }
  for (const key of reserved) taken.add(key)
  return rows.map(({ chapter }) => {
    const twice = chapter.number !== null && times.get(chapter.number)! > 1
    let key = keys.get(chapter)
    if (!key) {
      const plain = chapter.number !== null ? String(chapter.number) : `special-${textHash(chapter.url)}`
      const base = novel && twice ? `${plain}~${textHash(chapter.url)}` : plain
      key = base
      for (let count = 2; taken.has(key); count++) key = `${base}~${count}`
      taken.add(key)
    }
    return { chapter, key, shared: twice || seasons !== null }
  })
}

const orders = new WeakMap<readonly SourceChapter[], OrderedChapter[]>()

/** The order of a work's list, worked out once for each list. */
export function orderOf(chapters: readonly SourceChapter[]): OrderedChapter[] {
  let order = orders.get(chapters)
  if (!order) orders.set(chapters, order = orderChapters(chapters))
  return order
}

/** The chapters that can be read now. */
export const unlocked = (chapters: readonly SourceChapter[]): readonly SourceChapter[] =>
  (chapters.some((chapter) => chapter.locked) ? chapters.filter((chapter) => !chapter.locked) : chapters)

/** The chapters after this one, or with -1 before it, the nearest first; none when the address is not in the list. */
function beyond(chapters: readonly SourceChapter[], url: string, step: 1 | -1): SourceChapter[] {
  const order = orderOf(chapters)
  let at = order.findIndex((entry) => entry.chapter.url === url)
  if (at < 0) {
    // Another upload of a chapter that is in the list under a different address.
    const current = chapters.find((chapter) => chapter.url === url)
    if (!current || current.number === null) return []
    at = order.findIndex((entry) => entry.chapter.number === current.number && wordsOf(entry.chapter.title) === wordsOf(current.title))
    if (at < 0) return []
  }
  const rest = step > 0 ? order.slice(at + 1) : order.slice(0, at).reverse()
  return rest.map((entry) => entry.chapter)
}

/** The next chapter (or with -1 the one before) that can be read; null at the ends, or when the address is not in the list. */
export const neighbour = (chapters: readonly SourceChapter[], url: string, step: 1 | -1): SourceChapter | null =>
  beyond(chapters, url, step).find((chapter) => !chapter.locked) ?? null

/** This is the last chapter that can be read, though the site has more: they are locked. */
export function endsLocked(chapters: readonly SourceChapter[], url: string): boolean {
  const after = beyond(chapters, url, 1)
  return after.length > 0 && after.every((chapter) => chapter.locked)
}

/**
 * What the days of past chapters say about the next one. Pure.
 *
 * Measured on 3219 chapters of the hundred most famous works: "the usual gap" is right within a day only 55 times in 100,
 * so a day is named in two cases only. Every week: right within a day 86 times, that day or a week later 94 times. After
 * one or two weeks, in turns: one of the two days 89 times. Longer gaps tell nothing (30 to 60), and gaps under six days
 * are translators catching up. Looking at each group by itself as well (59 Korean and Chinese works, every day from August to
 * December 2026) names a day 44 times in 100 instead of 28, and is right within a day 83 times instead of 77.
 */
import { addDays, dayNumber, daysBetween, type Day } from './days'

/** A row of the list: what came, who brought it, and the day it was noted. */
export interface Release {
  day: Day
  /** Null for side stories and extras. */
  chapter: number | null
  /** Webtoons count each season anew. Null where none is written, and for manga: there the same field is the volume. */
  season: number | null
  /** As it stands there: "35", "Spin-Off 8". */
  label: string
  /** Who translated it. */
  groups: string[]
}

const isAhead = (one: Release, top: Release | undefined): boolean => {
  if (!top) return true
  if (one.season !== null && top.season !== null && one.season !== top.season) return one.season > top.season
  return one.chapter! > top.chapter!
}

/** The chapters that were new when they came, whoever brought them. One that another group brings later is not new again. */
function newestOf(rows: readonly Release[]): Release[] {
  let left = rows.filter(({ chapter }) => chapter !== null)
  for (;;) {
    const chain: Release[] = []
    for (const row of left) if (isAhead(row, chain.at(-1))) chain.push(row)
    const [before, top] = [chain.at(-2), chain.at(-1)]
    // One wrong number would hide all that comes after it: then two and more follow that belong between it and the one before.
    const hidden = top && before ? left.filter((row) => row.day > top.day && isAhead(row, before) && isAhead(top, row)) : []
    if (new Set(hidden.map(({ chapter }) => chapter)).size < 2) return chain
    left = left.filter((row) => row !== top)
  }
}

/** What one group brought, each thing once. Among its own chapters the number does not matter. */
function broughtBy(group: string, rows: readonly Release[]): Release[] {
  const seen = new Set<string>()
  return rows.filter(({ groups, chapter, season, label }) => {
    const name = `${season} ${label}`
    // "Extras", "Afterword": no chapter somebody waits for. "Spin-Off 8" is one.
    if (!groups.includes(group) || seen.has(name) || (chapter === null && !/\d/.test(label))) return false
    seen.add(name)
    return true
  })
}

const daysOf = (rows: readonly Release[]): Day[] => [...new Set(rows.map(({ day }) => day))].reverse()

/**
 * The days on which a new chapter came, the newest first. The list mixes groups: one translates the newest chapters whenever
 * it can, the official one follows a few behind, every week on the same day, with numbers of its own ("season 3, chapter 35").
 * So the newest chapters speak first, and where they have no rhythm, a single group that has one. Not one that translates the
 * old chapters anew: its days say nothing about the next.
 */
export function newDays(releases: readonly Release[], today: Day): Day[] {
  // Lists carry impossible days: a chapter of tomorrow is a slip.
  const rows = releases.filter(({ day }) => day >= '1990-01-01' && daysBetween(today, day) <= 1).sort((a, b) => dayNumber(a.day) - dayNumber(b.day) || (a.chapter ?? 0) - (b.chapter ?? 0))
  const newest = newestOf(rows)
  const top = newest.at(-1)
  const lists = [{ days: daysOf(newest), isNews: true }]
  for (const group of new Set(rows.flatMap(({ groups }) => groups))) {
    const own = broughtBy(group, rows)
    const last = own.at(-1)
    if (!last) continue
    // By its number it cannot be told whether a side story or a season is behind the newest chapter.
    const isNews = last.chapter === null || (last.season !== null && last.season >= (top?.season ?? 0))
    if (isNews || last.chapter! >= (top?.chapter ?? 0) * NOT_FAR_BEHIND) lists.push({ days: daysOf(own), isNews })
  }
  const [first, ...others] = lists
  const sorted = [first, ...others.sort((a, b) => dayNumber(b.days[0]) - dayNumber(a.days[0]))]
  for (const every of ['week', 'week or two'] satisfies Expected['every'][]) {
    const found = sorted.find(({ days }) => expectedAfter(days, today)?.every === every)
    if (found) return found.days
  }
  return sorted.filter(({ isNews }) => isNews).reduce((one, other) => ((other.days[0] ?? '') > (one.days[0] ?? '') ? other : one)).days
}

const near = (value: number, wanted: number): boolean => Math.abs(value - wanted) <= 1
/** The last gaps, the newest first. */
const gapsOf = (days: readonly Day[]): number[] => days.slice(0, -1).map((day, index) => daysBetween(days[index + 1], day))
const middle = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]

/** So many gaps are looked at. */
const GAPS = 6
/** Of the newest chapter's number: a group that has come so far is on its way to the end, not somewhere at the beginning. */
const NOT_FAR_BEHIND = 0.75

export interface Expected {
  /** Every week, or after one or two weeks. */
  every: 'week' | 'week or two'
  day: Day
  or?: Day
}

/** Does it come every week, after one or two weeks, or is nothing to be said? */
export function paceOf(days: readonly Day[]): Expected['every'] | null {
  const gaps = gapsOf(days).slice(0, GAPS)
  if (gaps.length < GAPS) return null
  const usual = middle(gaps)
  if (usual >= 6 && usual <= 8 && gaps.filter((gap) => near(gap, usual)).length >= GAPS - 1) return 'week'
  return gaps.every((gap) => near(gap, 7) || near(gap, 14)) ? 'week or two' : null
}

/**
 * The day the next chapter is expected on. A day that passed empty moves on by a week, once; after two weeks without a
 * chapter nothing is expected any more. `days`: the newest first, `today` where the list is kept.
 */
export function expectedAfter(days: readonly Day[], today: Day): Expected | null {
  const every = paceOf(days)
  if (!every) return null
  const [first, second] = [addDays(days[0], 7), addDays(days[0], 14)]
  if (today <= first) return { every, day: first, ...(every === 'week or two' ? { or: second } : {}) }
  return today <= second ? { every, day: second } : null
}

/**
 * The least that lies between two chapters lately, where the list keeps up with them. A web magazine gives a work its
 * weekday, but not whether it comes every week: one whose last gaps were all two weeks does not come after one.
 */
export function leastGap(days: readonly Day[]): number {
  const gaps = gapsOf(days).slice(0, GAPS)
  return gaps.length === GAPS && middle(gaps) <= 16 ? Math.min(...gaps) : 0
}

/** So many days usually lie between two chapters. 0 = nothing to go by. */
export const usualBetween = (days: readonly Day[]): number => { const gaps = gapsOf(days).slice(0, GAPS); return gaps.length ? middle(gaps) : 0 }

/** Far too seldom for a magazine that comes every so many days: then its next issue says nothing about this work. */
export const isTooSeldom = (days: readonly Day[], gap: number): boolean => {
  const gaps = gapsOf(days).slice(0, GAPS)
  return gaps.length >= 4 && middle(gaps) > gap * 3
}

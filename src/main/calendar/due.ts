/** What of the calendar is old enough to be asked for again. Seldom: a page at most once a day, and only when it can say something new. Pure. */
import { morningInAmerica, startInTokyo } from '../../shared/calendar/days'
import { KNOWN_WORKS } from '../../shared/calendar/known-works'
import { magazineById, nextIssue } from '../../shared/calendar/magazines'
import { expectedAfter } from '../../shared/calendar/rhythm'
import { whenOf } from '../../shared/calendar/when'
import type { CalendarWork, PagesFacts } from '../../shared/calendar/work'
import { isWithin } from '../../shared/last-read'
import type { Stored, StoredPage, StoredUpdates } from './store'

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Once a day, with room for somebody who opens the app a little earlier every day. */
export const ONCE_A_DAY = 22 * HOUR
/** A page that named no day that is over by now. */
const PAGE_KEEPS = 5 * DAY
/** It turned programs away, or is gone: it is left alone. */
const REFUSED_KEEPS = 14 * DAY
/** Between two looks at the chapters of one work. */
const LEAST = 6 * HOUR
/** A door that names one day, a long way ahead: it is looked at again now and then, and once more before the day comes. A day can be moved. */
const FAR_KEEPS = 14 * DAY
const IS_NEAR = 4 * DAY
const NEAR_KEEPS = 6 * DAY
/** Nobody has printed the next day yet. */
const NONE_KEEPS = 3 * DAY

/**
 * `again`: somebody pressed "Try again". That is for the pages that did not answer, or with something else. `works`: the
 * ones that are shown, by nativeKey, of a list where each has a day of its own.
 */
export function isPageDue(stored: StoredPage | undefined, now: number, again = false, works?: ReadonlySet<string>): boolean {
  if (!stored) return true
  const since = now - stored.triedAt
  // A clock that was set back in between.
  if (since < 0) return true
  if (stored.last === 'refused') return since > REFUSED_KEEPS
  if (stored.last !== 'fine' && again) return true
  // The list goes on, and one of the works that are shown was not on what was read of it.
  if (stored.last === 'fine' && stored.read?.more && works && [...works].some((key) => key && !stored.read!.own[key])) return true
  if (since < ONCE_A_DAY) return false
  if (stored.last !== 'fine' || !stored.read) return true
  const { issues, own } = stored.read
  const isOver = (day: string | undefined, hour?: number): boolean => !!day && startInTokyo(day, hour) > stored.at && startInTokyo(day, hour) <= now
  return now - stored.at > PAGE_KEEPS
    || Object.entries(own).some(([key, { next, hour }]) => (!works || works.has(key)) && isOver(next, hour))
    || Object.entries(issues).some(([id, read]) => { const magazine = magazineById(id); return !!magazine && isOver(nextIssue(magazine, read, stored.at)?.day) })
}

/** The page of a work names the next day soon after the new chapter is there. The shop does so in the course of the day: not at midnight, but by the evening in Japan. */
export const SITE_TAKES = HOUR / 2
export const SHOP_TAKES = 12 * HOUR

/** The shop, or the page of one work: asked again when the day it named has come, at the hour of the work, and what it `takes` to name the next. */
export function isDayDue(stored: Stored<{ next?: string | null }> | undefined, now: number, { hour = 0, takes = SITE_TAKES, again = false }: { hour?: number; takes?: number; again?: boolean } = {}): boolean {
  if (!stored) return true
  const since = now - stored.triedAt
  if (since < 0) return true
  if (stored.last === 'refused') return since > REFUSED_KEEPS
  if (stored.last !== 'fine' && again) return true
  const comes = stored.read?.next ? startInTokyo(stored.read.next, hour) : null
  if (comes !== null && comes <= now && stored.last === 'fine') {
    if (now < comes + takes) return false
    if (stored.triedAt < comes + takes) return true
  }
  if (since < ONCE_A_DAY) return false
  if (stored.last !== 'fine' || !stored.read || (comes !== null && comes <= now)) return true
  const age = now - stored.at
  return comes === null ? age >= NONE_KEEPS : age > FAR_KEEPS || (age > NEAR_KEEPS && comes - now < IS_NEAR)
}

/** The day of a moment where MangaUpdates counts. */
const listDay = (moment: number): string => new Date(moment - 8 * HOUR).toISOString().slice(0, 10)

/** `often`: every day, or as often as it may be asked. */
export function areDaysDue(stored: StoredUpdates, now: number, often: boolean | 'always'): boolean {
  const age = now - stored.daysAt
  if (!stored.daysAt || age < 0) return true
  if (age < LEAST) return false
  // The day that was expected has come since: did the chapter?
  const expected = expectedAfter(stored.days, listDay(stored.daysAt))
  if (expected && morningInAmerica(expected.day) + 3 * HOUR <= now && morningInAmerica(expected.day) > stored.daysAt - DAY) return true
  return often === 'always' || age > (often ? ONCE_A_DAY : expected ? 4 * DAY : 7 * DAY)
}

/** What to ask MangaUpdates about a work: which entry it is, what stands there now, on which days its chapters came. */
export type Need = 'find' | 'entry' | 'days'

/**
 * For the person's own works everything is kept fresh, and most of all for one with a `bell`: when nobody names its day, or it
 * rests, only MangaUpdates can tell that a chapter is there. Of a famous one only what its sentence rests on: a work with a
 * day from its magazine needs no past chapters, but a word that it rests.
 */
export function needsOf(work: CalendarWork, stored: StoredUpdates | undefined, pages: PagesFacts, own: boolean | 'bell', now: number): Need[] {
  if (work.status !== 'RELEASING' && !(own && work.status === 'HIATUS')) return []
  const isKnown = !!(stored?.id ?? KNOWN_WORKS[work.id]?.[0])
  if (!isKnown) return stored && isWithin(stored.triedAt, REFUSED_KEEPS, now) ? [] : ['find', 'days']
  const facts = stored ?? { id: null, magazines: [], resting: false, entryAt: 0, days: [], daysAt: 0, triedAt: 0 }
  const when = whenOf(work, pages, now)
  // Its own site prints the next day: nobody can add to that.
  if (!own && when.sure === 'own') return []
  const official = when.sure === 'printed' || when.sure === 'shop' || when.sure === 'usual'
  const isSoon = when.at !== null && when.at - now < 45 * DAY
  const needs: Need[] = []
  if (own ? !isWithin(facts.entryAt, 7 * DAY, now) : (official || when.sure === 'weekday') && isSoon && !isWithin(facts.entryAt, 14 * DAY, now)) needs.push('entry')
  const often = own === 'bell' && when.at === null ? 'always' : own === 'bell' || (own && work.status === 'RELEASING')
  if ((own || !official || facts.resting) && areDaysDue(facts, now, often)) needs.push('days')
  return needs
}

/** AniList's word on a work: every day while it runs, seldom once it is finished. */
export const isWorkDue = (stored: { work: Pick<CalendarWork, 'status'>; at: number } | undefined, now: number): boolean =>
  !stored || now < stored.at || now - stored.at > (stored.work.status === 'FINISHED' || stored.work.status === 'CANCELLED' ? REFUSED_KEEPS : ONCE_A_DAY)

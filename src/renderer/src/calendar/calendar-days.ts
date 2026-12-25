/** The calendar's page, put in order: the person's works, the next two weeks by day, what comes after them, and what a search found. Pure, no React. */
import type { CalendarSnapshot } from '../../../shared/calendar/api'
import { ARABIC_NAMES } from '../../../shared/calendar/arabic-names'
import { addDays, dayHere, daysBetween, type Day } from '../../../shared/calendar/days'
import type { Reminder } from '../../../shared/calendar/reminders'
import { whenOf, type When } from '../../../shared/calendar/when'
import { allNames, NO_PAGES, type CalendarWork, type PagesFacts } from '../../../shared/calendar/work'
import { KIND_WORD, kindFromCountry } from '../../../shared/kinds'
import { foldName } from '../../../shared/typed-name'
import { findWorks } from '../library/find-works'
import { placesOf, type OwnWork } from './own-works'

export interface Entry {
  key: string
  title: string
  /** Null for a work of the library that AniList does not know. */
  work: CalendarWork | null
  when: When | null
  own: OwnWork | null
  /** The page on a site its new chapters are looked for on: then its bell waits for them there. Null = the bell goes by the day. */
  site: string | null
}

/** New works that fewer people wait for are strangers to nearly everybody. */
const AWAITED = 100
/** So many days have a place of their own. */
export const DAYS = 14
/** Own works that stand as pictures before the rest folds behind "Show all". */
const MOST_TILES = 6

const entryOf = (work: CalendarWork, is: OwnWork | null, own: readonly OwnWork[], pages: PagesFacts, now: number, zone?: string): Entry =>
  ({ key: `${work.id}`, title: is?.title ?? work.title, work, when: whenOf(work, pages, now, zone), own: is, site: placesOf(own, work.id)[0]?.site?.url ?? null })

/** The person's works first: kept ones, and the one that is read on if there are two of one work. */
function ownById(own: readonly OwnWork[]): Map<number, OwnWork> {
  const works = new Map<number, OwnWork>()
  for (const one of own) if (one.id !== null && (!works.has(one.id) || (one.kept && !works.get(one.id)!.kept))) works.set(one.id, one)
  return works
}

/** In a search a work of the person's own counts at least like one with so many readers. */
const OWN_READERS = 100_000

/** What a reminder itself knows of its work: enough to show its bell when everything else was lost. */
const fromReminder = ({ id, title, cover }: Reminder): CalendarWork => ({
  id, title, romaji: null, native: null, names: [], country: null, status: null, chapters: null, begins: null, cover, popularity: 0, page: `https://anilist.co/manga/${id}`
})

export interface CalendarPage {
  /** The person's works that still run, and every work with a bell: with a day first, then without one, then those that rest. */
  yours: Entry[]
  days: { day: Day; entries: Entry[] }[]
  /** After the two weeks, the nearest first. */
  later: Entry[]
  /** New works that have not begun. */
  coming: Entry[]
}

const ORDER: Record<When['state'], number> = { day: 0, ahead: 1, open: 2, unasked: 3, resting: 4, finished: 5, stopped: 5 }
/** What an official page says stands before what past chapters let expect. */
const isLikely = ({ when }: Entry): number => Number(when?.sure === 'likely')

export function calendarPage(snapshot: CalendarSnapshot, own: readonly OwnWork[], reminders: readonly Reminder[], now: number, zone?: string): CalendarPage {
  const today = dayHere(now, zone)
  const bells = new Map(reminders.map((reminder) => [reminder.id, reminder]))
  const works = new Map([...reminders.map(fromReminder), ...snapshot.works].map((work) => [work.id, work]))
  const mine = ownById(own.filter(({ kept }) => kept))
  const entries = [...new Set([...mine.keys(), ...bells.keys(), ...snapshot.famous])].flatMap((id) => { const work = works.get(id); return work ? [entryOf(work, mine.get(id) ?? null, own, snapshot.pages, now, zone)] : [] })
  // A bell that stands nowhere could never be switched off, so it also keeps the place of a work that is finished by now.
  const yours = entries.filter(({ own: is, work, when }) => bells.has(work!.id) || (is && ORDER[when!.state] < 5))
    .sort((a, b) => ORDER[a.when!.state] - ORDER[b.when!.state] || (a.when!.at ?? 0) - (b.when!.at ?? 0) || b.work!.popularity - a.work!.popularity)

  const dated = entries.filter(({ when }) => when!.state === 'day').sort((a, b) =>
    daysBetween(b.when!.day!, a.when!.day!) || Number(yours.includes(b)) - Number(yours.includes(a)) || isLikely(a) - isLikely(b) || b.work!.popularity - a.work!.popularity)
  const end = addDays(today, DAYS)
  const days = new Map<Day, Entry[]>([[today, []]])
  for (const entry of dated) if (entry.when!.day! < end) days.set(entry.when!.day!, [...(days.get(entry.when!.day!) ?? []), entry])
  return {
    yours, days: [...days].map(([day, list]) => ({ day, entries: list })), later: dated.filter(({ when }) => when!.day! >= end),
    // One without so much as a year may never come.
    coming: snapshot.coming.flatMap((id) => { const work = works.get(id); return work ? [entryOf(work, mine.get(id) ?? null, own, snapshot.pages, now, zone)] : [] }).filter(({ work, when }) => work!.popularity >= AWAITED && when!.state === 'ahead' && when!.short !== when!.text)
  }
}

/** Of many own works the first ones, and all that have a bell. */
export const foldedYours = (yours: readonly Entry[], hasBell: (id: number) => boolean): Entry[] => yours.filter(({ work }, index) => index < MOST_TILES || hasBell(work!.id))

/**
 * Somebody who looks for one work wants to know more than a list of famous ones needs: whether it really rests, or why it
 * has no day. That stands in its entry at MangaUpdates.
 */
export const isWorthAsking = ({ work, when }: Entry): boolean =>
  !!work && (when?.state === 'unasked' || ((when?.state === 'resting' || when?.state === 'open') && !work.updates?.entry))

/** Works of one name among these: what they are and when they began, by their key. */
export function tellApart(entries: readonly Pick<Entry, 'key' | 'title' | 'work'>[]): Map<string, string> {
  const count = new Map<string, number>()
  for (const { title } of entries) count.set(foldName(title), (count.get(foldName(title)) ?? 0) + 1)
  return new Map(entries.flatMap(({ key, title, work }) => {
    const kind = kindFromCountry(work?.country)
    const words = [kind && KIND_WORD[kind], work?.begins?.slice(0, 4)].filter(Boolean).join(', ')
    return count.get(foldName(title))! > 1 && words ? [[key, words] as const] : []
  }))
}

export interface SearchedIn {
  snapshot: CalendarSnapshot | null
  own: readonly OwnWork[]
  /** What the library itself knows of one of its works. */
  library(work: OwnWork): CalendarWork | null
  /** The most famous works of any state. */
  known: readonly CalendarWork[]
  /** What AniList named for these words, in its order. The ones whose names say nothing come last. */
  found: readonly number[]
}
/** What answers a search: the person's works by all their names, whatever letters they are typed in, and the works the calendar knows. */
export function searchCalendar(words: string, { snapshot, own, library, known, found }: SearchedIn, now: number, zone?: string): Entry[] {
  if (!foldName(words)) return []
  const works = new Map([...known, ...snapshot?.works ?? []].map((work) => [work.id, work]))
  const mine = ownById(own)
  const say = (work: CalendarWork, is: OwnWork | null): Entry => entryOf(work, is, own, snapshot?.pages ?? NO_PAGES, now, zone)
  const seen = new Set<number>()
  const entries: Entry[] = []
  for (const one of own) {
    if (one.id !== null) { if (seen.has(one.id) || mine.get(one.id) !== one) continue; seen.add(one.id) }
    const work = (one.id !== null ? works.get(one.id) : null) ?? library(one)
    entries.push(work ? say(work, one) : { key: one.key, title: one.title, work: null, when: null, own: one, site: null })
  }
  // Of two that answer equally well the more famous one is meant.
  for (const work of [...works.values()].sort((a, b) => b.popularity - a.popularity)) if (!seen.has(work.id)) { seen.add(work.id); entries.push(say(work, null)) }
  const named = findWorks(entries, words, ({ work, own: is }) => [...(is?.names ?? []), ...(work ? [...allNames(work), ...ARABIC_NAMES[work.id] ?? []] : [])], ({ work, own: is }) => (is ? Math.max(OWN_READERS, work?.popularity ?? 0) : work?.popularity ?? 0))
  const rest = found.flatMap((id) => { const work = works.get(id); return work && !named.some((entry) => entry.work?.id === id) ? [say(work, mine.get(id) ?? null)] : [] })
  return [...named, ...rest]
}

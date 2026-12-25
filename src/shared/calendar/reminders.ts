/**
 * When somebody who asked to be reminded of a work is told, and of what. Once for each chapter: on its day, as soon as it is
 * known to be out, or the next time the app is open. A work that is read on a site is told of when the chapter is really
 * there, and not before. A notice is never surer than the sentence of the calendar (when.ts).
 * Pure; the window asks every minute (state/reminders.ts), the list is kept by the main process (reminders.json).
 */
import { newArrivals, readHeard, type Arrival, type Heard } from './arrivals'
import { addDays, dateWords, dayHere, dayWords, daysBetween, isDay, morningInAmerica, tomorrowFrom, type Day } from './days'
import type { Sureness, When } from './when'

/** The day that was expected when the work was looked at last. It counts although the app was closed when it came. */
export interface ExpectedDay {
  at: number
  day: Day
  sure: Exclude<Sureness, 'out'>
  /** The magazine or web magazine. */
  place: string | null
  /** A web magazine, where the day is the one of the work itself. */
  web?: true
  /** It may also come a week later. */
  orLater?: true
  /** The work itself begins on it. */
  begins?: true
}

export interface Reminder {
  /** AniList's number of the work. */
  id: number
  title: string
  cover: string | null
  /** The page of the work on the site its chapters are waited for, as far as it is read on one. */
  site?: string
  /** When it was switched on. What came before is nothing new. */
  since: number
  next?: ExpectedDay
  /** Days that were told already, the newest last. */
  told: Day[]
  /** The last of them on which a chapter came by its magazine or its site. MangaUpdates notes its translation later on. */
  issue?: Day
  /** When the newest chapter that was told was found on a site. A site may bring thirty at once, so they are not counted one by one. */
  seen?: number
  /** Which one that was: a second site brings it too. */
  heard?: Heard
}

/** What is known of a work now. */
export interface Known {
  /** Its sentence at any moment. Null = nothing is known of it yet. */
  whenAt: ((moment: number) => When) | null
  /** The days MangaUpdates noted its chapters on, the newest first. */
  noted?: readonly Day[]
  /** When it was asked for them last. */
  askedAt: number
  /** The app has just been opened, and whoever knows more is about to be asked. */
  isAsking?: boolean
  /** What is new on the sites it is read on. Null for a work that is read on none. */
  arrivals: readonly Arrival[] | null
  /** Its pages there, the one it is mostly read on first. */
  pages?: readonly string[]
}

/** One thing to tell. */
export interface Due {
  id: number
  title: string
  cover: string | null
  /** "Out today in Weekly Shonen Jump, if it took no break" */
  text: string
  /** The chapter to open, when it is there, and the page of the work it was found on. */
  chapter?: string
  page?: string
  /** It is of today, not of the days the app was closed. */
  today: boolean
  /** The day it is about, or the one MangaUpdates noted: what is only seen later is said anew (saidOn). */
  of?: ExpectedDay | Day
}

const MOST_TOLD = 24
/** An issue and the note of its translation lie a day or two apart: one chapter, told once. */
const SAME_DAYS = 3
/** Of a monthly magazine it often takes a week or two. */
const TRANSLATED_WITHIN = 30
const DAY_MS = 86_400_000
/** Somebody who was away for a month is not told of its first week. */
const TOO_OLD_MS = 30 * DAY_MS
/** So many issues that nobody was told of are gone through for the newest one. */
const MOST_MISSED = 14
/** Before this there were no reminders. A clock that says so belongs to a PC whose battery is empty: it is put right a moment later. */
const FIRST = Date.parse('2026-12-01T00:00:00Z')

/** When a reminder was switched on: what was kept of it, and what is said now. Only a clock that stood wrong moves it. */
export const sinceOf = (kept: number, said: number): number => (kept < FIRST ? said : Math.min(kept, said))

const isSame = (one: Day, other: Day): boolean => Math.abs(daysBetween(one, other)) < SAME_DAYS
const PRINTED: ReadonlySet<Sureness> = new Set(['own', 'printed', 'shop'])
/** Nobody knows whether a chapter came on it. */
const isUnsure = (one: ExpectedDay): boolean => one.sure === 'likely' || !!one.orLater

/** In the words of the calendar: what is only counted is not called "out", and what may be a week later is told as that. */
function dayText({ day, sure, place, web, orLater, begins }: ExpectedDay, today: Day): string {
  const isToday = day === today
  const date = dayWords(day, today)
  if (begins) return isToday ? 'It begins today' : `It began on ${date}`
  // The days of translations: no magazine comes out on them.
  const where = place && sure !== 'likely' ? ` ${web ? 'on' : 'in'} ${place}` : ''
  if (sure === 'weekday') return isToday ? `Today is its day${where}` : `${date} was its day${where}`
  if (orLater) return isToday ? `May be out today${where}, or a week later` : `May have come out on ${date}${where}, or a week later`
  if (sure === 'likely') return isToday ? 'Probably out today' : `Probably came out on ${date}`
  if (sure === 'usual') return isToday ? `Today is the usual day of ${place}` : `${date} was the usual day of ${place}`
  return `${isToday ? 'Out today' : `Came out on ${date}`}${where}${web ? '' : ', if it took no break'}`
}

/** The day a sentence names. Null when it names none, or says that a chapter is out already. */
function expectedOf(when: When | null): ExpectedDay | null {
  const begins = when?.state === 'ahead'
  const sure = begins ? 'printed' : when?.state === 'day' ? when.sure : null
  if (!when?.at || !when.day || !sure || sure === 'out') return null
  return { at: when.at, day: when.day, sure, place: when.place?.name ?? null, ...(when.place?.web ? { web: true as const } : {}), ...(when.or ? { orLater: true as const } : {}), ...(begins ? { begins } : {}) }
}

/** A clock that stood ahead for a while has left times behind that never come. They count from now on. */
function withRightTimes(reminder: Reminder, now: number, today: Day): Reminder {
  const { since, seen, told, issue } = reminder
  const tomorrow = addDays(today, 1)
  if (since >= FIRST && since <= now && !(seen && seen > now) && !told.some((day) => day > tomorrow)) return reminder
  const { seen: _, issue: _day, ...others } = reminder
  return { ...others, since: sinceOf(since, now), told: told.filter((day) => day <= tomorrow), ...(issue && issue <= tomorrow ? { issue } : {}), ...(seen ? { seen: Math.min(seen, now) } : {}) }
}

/**
 * The days that came since the work was looked at last, the oldest first. What was expected then is held against what is known
 * now: a day can have been moved, and on one that was only counted there may have been no issue.
 */
function daysSince(stored: ExpectedDay, whenAt: Known['whenAt'], now: number, zone?: string): ExpectedDay[] {
  if (stored.at > now) return []
  const then = whenAt?.(stored.at) ?? null
  const said = expectedOf(then)
  const isPrinted = PRINTED.has(stored.sure)
  // It came when it was noted on that very day, too. What a page printed is only given up for what another one prints, or when the work rests.
  const came = !then || then.sure === 'out' || said?.day === stored.day || (isPrinted && then.state !== 'resting' && !(said && PRINTED.has(said.sure)))
  const passed = came ? [stored] : []
  let from = came ? tomorrowFrom(stored.at, zone) : stored.at
  for (let step = 0; whenAt && step < MOST_MISSED && from <= now; step++) {
    const when = whenAt(from)
    const one = expectedOf(when)
    if (when.sure !== 'out' && (!one || one.at > now || one.day <= (passed.at(-1)?.day ?? ''))) break
    if (one) passed.push(one)
    from = tomorrowFrom(one?.at ?? from, zone)
  }
  return passed
}

/** Is the newest note of MangaUpdates a chapter that nobody was told of? */
function isNewNote(newest: Day, { told, issue }: Reminder, noted: readonly Day[]): boolean {
  if (told.some((day) => daysBetween(day, newest) < SAME_DAYS)) return false
  if (!issue || issue !== told.at(-1) || daysBetween(issue, newest) > TRANSLATED_WITHIN) return true
  // The last one was told on its day in the magazine. The first note from then on is its translation, the second one is the next chapter.
  return noted.filter((day) => daysBetween(issue, day) > -SAME_DAYS).at(-1) !== newest
}

export interface Checked {
  due: Due | null
  /** The reminder as it is kept from now on. The same object when nothing changed. */
  kept: Reminder
  /** A day has come, and it is told as soon as whoever knows more has answered. */
  waits?: true
}

/** What is to be told of one work now. */
export function checkReminder(kept: Reminder, known: Known, now: number, zone?: string): Checked {
  if (now < FIRST) return { due: null, kept }
  const today = dayHere(now, zone)
  const reminder = withRightTimes(kept, now, today)
  return known.arrivals ? checkSites(reminder, known.arrivals, known.pages ?? [], now, today) : checkDays(reminder, known, now, today, zone)
}

const tell = ({ id, title, cover }: Reminder, news: Omit<Due, 'id' | 'title' | 'cover'>): Due => ({ id, title, cover, ...news })
/** What stands in a notice about this day. */
const wordsOf = (of: ExpectedDay | Day, today: Day): Pick<Due, 'text' | 'today' | 'of'> => (typeof of === 'string'
  ? { text: of === today ? 'A new chapter is out' : `A new chapter came out on ${dateWords(of, today)}`, today: of === today, of }
  : { text: dayText(of, today), today: of.day === today, of })
/** The same notice on a later day: what was "out today" came out on Sunday by then. */
export const saidOn = (due: Due, today: Day): Due => (due.of ? { ...due, ...wordsOf(due.of, today) } : due)
const toldToo = ({ told }: Reminder, day: Day): Day[] => (told.at(-1) === day ? told : [...told, day].slice(-MOST_TOLD))

function checkSites(reminder: Reminder, arrivals: readonly Arrival[], pages: readonly string[], now: number, today: Day): Checked {
  const { next, ...others } = reminder
  const from = Math.max(reminder.since, reminder.seen ?? 0)
  // One that lies ahead was found while the clock stood wrong.
  const found = arrivals.filter(({ seenAt }) => seenAt > from && seenAt <= now)
  if (!found.length) return { due: null, kept: next ? others : reminder }
  const { text, first, heard } = newArrivals(found, reminder.heard, pages)
  const seen = Math.max(...found.map(({ seenAt }) => seenAt))
  if (!text) return { due: null, kept: { ...others, seen } }
  // The day counts too: should the work leave its site, MangaUpdates has noted this chapter as well.
  return { due: tell(reminder, { text, today: true, chapter: first!.url, page: first!.page }), kept: { ...others, seen, ...(heard ? { heard } : {}), told: toldToo(reminder, today), issue: today } }
}

function checkDays(reminder: Reminder, { whenAt, noted = [], askedAt, isAsking = false }: Known, now: number, today: Day, zone?: string): Checked {
  const { next: stored, ...others } = reminder
  const keep = (next: ExpectedDay | null, change: Partial<Reminder> = {}): Reminder =>
    (!Object.keys(change).length && JSON.stringify(next ?? undefined) === JSON.stringify(stored) ? reminder : { ...others, ...(next ? { next } : {}), ...change })

  const when = whenAt?.(now) ?? null
  const named = expectedOf(when)
  /** The sentence of tomorrow names the next day although today's has come, or although a chapter is out already. */
  const following = whenAt ? expectedOf(whenAt(tomorrowFrom(now, zone))) : null
  const isOut = when?.state === 'day' && when.sure === 'out'
  /** A magazine names the day of a chapter whose translation MangaUpdates notes before or after: the day of the magazine is told, not both. */
  const official = [isOut ? following : named, isOut ? stored : null].some((one) => !!one && one.sure !== 'likely')

  const passed = stored ? daysSince(stored, whenAt, now, zone) : []
  if (named && named.at <= now && named.day > (passed.at(-1)?.day ?? '')) passed.push(named)
  const untold = passed.filter(({ at, day }) => now - at < TOO_OLD_MS && at > reminder.since && !reminder.told.some((other) => isSame(other, day)))
  // What was expected may have been moved, or have come: whoever knows is about to be asked. Until then it is kept: the app may be closed again.
  if (isAsking && untold.length) return { due: null, kept: stored ? reminder : keep(untold.at(-1)!), waits: true }
  /** Of several the newest, but rather one that has surely come than a later one that may be a week off. */
  const come = untold.findLast((one) => !isUnsure(one)) ?? untold.at(-1)

  /** What is expected after today, or what still comes today. */
  const ahead = isOut && official && stored && stored.at > now ? stored : named && named.at > now ? named : following && following.at > now ? following : null

  const newest = when?.last ?? null
  const isNews = !official && !!newest && morningInAmerica(newest) + DAY_MS > reminder.since && isNewNote(newest, reminder, noted)
  if (come && !(isNews && isSame(newest!, come.day))) {
    // Past chapters let expect it, and nobody was there on that day: MangaUpdates knows by now whether it came.
    const isGuess = come.sure === 'likely' && come.day < today
    if (!isGuess || askedAt < come.at) {
      return { due: tell(reminder, wordsOf(come, today)), kept: keep(ahead, { told: toldToo(reminder, come.day), ...(come.sure === 'likely' ? {} : { issue: come.day }) }) }
    }
  }
  if (isNews) return { due: tell(reminder, wordsOf(newest!, today)), kept: keep(ahead, { told: toldToo(reminder, newest!) }) }
  // Without anything that is known the day that was expected stays, until it has come.
  return { due: null, kept: keep(whenAt ? ahead : passed.length ? null : stored ?? null) }
}

/** What stands on the notifications: one for each work, or one for all when many come at once. */
export function announcements(due: readonly Due[]): { title: string; text: string; ids: number[] }[] {
  if (due.length < 3) return due.map(({ id, title, text }) => ({ title, text, ids: [id] }))
  const names = due.map(({ title }) => title)
  return [{ title: due.every(({ chapter }) => chapter) ? 'New chapters' : due.every(({ today }) => today) ? 'Due today' : 'Due while you were away', text: `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`, ids: due.map(({ id }) => id) }]
}

/** What is handed over to switch one on. `last`: the chapter that was out by then is nothing new. */
export type RemindOf = Pick<Reminder, 'id' | 'title' | 'cover' | 'site'> & { last?: Day | null }

/* ---------- kept on disk ---------- */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const SURE: readonly unknown[] = ['own', 'printed', 'shop', 'usual', 'weekday', 'likely'] satisfies ExpectedDay['sure'][]

/** A reminder read back. Null when it is none. */
export function readReminder(raw: unknown): Reminder | null {
  if (!isObject(raw) || !Number.isSafeInteger(raw.id) || (raw.id as number) < 1 || typeof raw.title !== 'string' || !raw.title || !isTime(raw.since)) return null
  const next = raw.next
  const address = (value: unknown, kind: RegExp): string | null => (typeof value === 'string' && value.length <= 2000 && kind.test(value) ? value : null)
  const site = address(raw.site, /^https?:\/\//i)
  const heard = readHeard(raw.heard)
  return {
    id: raw.id as number, title: raw.title.slice(0, 300), cover: address(raw.cover, /^https:\/\//i), ...(site ? { site } : {}), since: raw.since,
    ...(isObject(next) && isTime(next.at) && isDay(next.day) && SURE.includes(next.sure)
      ? { next: { at: next.at, day: next.day, sure: next.sure as ExpectedDay['sure'], place: typeof next.place === 'string' ? next.place.slice(0, 100) : null, ...(next.web === true ? { web: true as const } : {}), ...(next.orLater === true ? { orLater: true as const } : {}), ...(next.begins === true ? { begins: true as const } : {}) } }
      : {}),
    told: Array.isArray(raw.told) ? raw.told.filter(isDay).slice(-MOST_TOLD) : [], ...(isDay(raw.issue) ? { issue: raw.issue } : {}),
    ...(isTime(raw.seen) ? { seen: raw.seen } : {}), ...(heard ? { heard } : {})
  }
}

/**
 * When somebody who asked to be reminded of a work is told, and of what. Once for each chapter: on its day, as soon as it is
 * known to be out, or the next time the app is open. A work that is read on a site is told of when the chapter is really
 * there, and not before. A notice is never surer than the sentence of the calendar (when.ts).
 * Pure; the window asks every minute (state/reminders.ts), the list is kept by the main process (reminders.json).
 */
import { dateWords, dayHere, dayWords, daysBetween, isDay, morningInAmerica, tomorrowFrom, type Day } from './days'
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
  /** The page of the work on the site it was read on when it was switched on. */
  site?: string
  /** When it was switched on. What came before is nothing new. */
  since: number
  next?: ExpectedDay
  /** Days that were told already, the newest last. */
  told: Day[]
  /** When the newest chapter that was told was found on the site. A site may bring thirty at once, so they are not counted one by one. */
  seen?: number
}

/** A chapter that was found on the site a work is read on. */
export interface Arrival { url: string; title: string; seenAt: number; site: string }

/** What is known of a work now. */
export interface Known {
  /** Its sentence at any moment. Null = nothing is known of it yet. */
  whenAt: ((moment: number) => When) | null
  /** When MangaUpdates was asked for its chapters last. */
  askedAt: number
  /** The app has just been opened, and it is about to be asked again. */
  isAsking?: boolean
  /** Null for a work that is not read on a site. */
  arrivals: readonly Arrival[] | null
}

/** One thing to tell. */
export interface Due {
  id: number
  title: string
  cover: string | null
  /** "Out today in Weekly Shonen Jump, if it took no break" */
  text: string
  /** The chapter to open, when it is there. */
  chapter?: string
  /** It is of today, not of the days the app was closed. */
  today: boolean
}

const MOST_TOLD = 24
/** An issue and the note of its translation lie a day or two apart: one chapter, told once. */
const SAME_DAYS = 3
const DAY_MS = 86_400_000
/** Somebody who was away for a month is not told of its first week. */
const TOO_OLD_MS = 30 * DAY_MS
/** So many issues that nobody was told of are gone through for the newest one. */
const MOST_MISSED = 10

const isSame = (one: Day, other: Day): boolean => Math.abs(daysBetween(one, other)) < SAME_DAYS
const wasTold = (reminder: Reminder, day: Day): boolean => reminder.told.some((other) => isSame(other, day))

/** In the words of the calendar: what is only counted is not called "out", and what may be a week later is told as that. */
function dayText({ day, sure, place, web, orLater, begins }: ExpectedDay, today: Day): string {
  const isToday = day === today
  const date = dayWords(day, today)
  const where = place ? ` ${web ? 'on' : 'in'} ${place}` : ''
  if (begins) return isToday ? 'It begins today' : `It began on ${date}`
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

/** What is to be told of one work now, and its reminder as it is kept from then on. The same object when nothing changed. */
export function checkReminder(reminder: Reminder, { whenAt, askedAt, isAsking = false, arrivals }: Known, now: number, zone?: string): { due: Due | null; kept: Reminder } {
  // The clock stood ahead when it was switched on: it counts from now on.
  if (reminder.since > now) reminder = { ...reminder, since: now }
  const { id, title, cover, since, next: stored, ...others } = reminder
  const today = dayHere(now, zone)
  const keep = (next: ExpectedDay | null, change: Partial<Reminder> = {}): Reminder =>
    (!Object.keys(change).length && JSON.stringify(next ?? undefined) === JSON.stringify(stored) ? reminder : { id, title, cover, since, ...others, ...(next ? { next } : {}), ...change })
  const tell = (text: string, isToday: boolean, kept: Reminder, chapter?: string): { due: Due; kept: Reminder } => ({ due: { id, title, cover, text, today: isToday, ...(chapter ? { chapter } : {}) }, kept })

  if (arrivals) {
    const from = Math.max(since, Math.min(reminder.seen ?? 0, now))
    const fresh = arrivals.filter(({ seenAt }) => seenAt > from).sort((a, b) => a.seenAt - b.seenAt)
    if (!fresh.length) return { due: null, kept: keep(null) }
    return tell(`${fresh[0].title}${fresh.length > 1 ? ` and ${fresh.length - 1} more are` : ' is'} here, on ${fresh[0].site}`, true, keep(null, { seen: fresh.at(-1)!.seenAt }), fresh[0].url)
  }

  const when = whenAt?.(now) ?? null
  const named = expectedOf(when)
  /** The sentence of tomorrow names the next day although today's has come, or although a chapter is out already. */
  const following = whenAt ? expectedOf(whenAt(tomorrowFrom(now, zone))) : null
  const isOut = when?.state === 'day' && when.sure === 'out'
  /** A magazine names the day of a chapter whose translation MangaUpdates notes before or after: the day of the magazine is told, not both. */
  const official = [isOut ? following : named, isOut ? stored : null].some((one) => !!one && one.sure !== 'likely')

  // The day that has come: the one that was expected, or a newer one when the app was closed for longer.
  let come = stored && stored.at <= now ? stored : null
  for (let step = 0; come && whenAt && step < MOST_MISSED; step++) {
    const later = expectedOf(whenAt(tomorrowFrom(come.at, zone)))
    if (!later || later.at > now || later.day <= come.day) break
    come = later
  }
  if (named && named.at <= now && !(come && come.day >= named.day)) come = named

  /** What is expected after today, or what still comes today. */
  const ahead = isOut && official && stored && stored.at > now ? stored : named && named.at > now ? named : following && following.at > now ? following : null
  const kept = (...days: Day[]): Reminder => keep(ahead, days.length ? { told: [...reminder.told, ...days].slice(-MOST_TOLD) } : {})

  const noted = when?.last ?? null
  const isNews = !official && !!noted && morningInAmerica(noted) + DAY_MS > since && !wasTold(reminder, noted)
  if (come && now - come.at < TOO_OLD_MS && come.at > since && !wasTold(reminder, come.day) && !(isNews && isSame(noted!, come.day))) {
    // Past chapters let expect it, and nobody was there on that day: MangaUpdates knows by now whether it came.
    const isGuess = come.sure === 'likely' && come.day < today
    if (isGuess && askedAt < come.at && isAsking) return { due: null, kept: reminder }
    if (!isGuess || askedAt < come.at) return tell(dayText(come, today), come.day === today, kept(come.day))
  }
  if (isNews) return tell(`A new chapter is out. MangaUpdates noted it ${noted === today ? 'today' : `on ${dateWords(noted!, today)}`}`, noted === today, kept(noted!))
  // Without anything that is known the day that was expected stays, until it has come.
  return { due: null, kept: whenAt ? kept() : keep(come ? null : stored ?? null) }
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
  return {
    id: raw.id as number, title: raw.title.slice(0, 300), cover: address(raw.cover, /^https:\/\//i), ...(site ? { site } : {}), since: raw.since,
    ...(isObject(next) && isTime(next.at) && isDay(next.day) && SURE.includes(next.sure)
      ? { next: { at: next.at, day: next.day, sure: next.sure as ExpectedDay['sure'], place: typeof next.place === 'string' ? next.place.slice(0, 100) : null, ...(next.web === true ? { web: true as const } : {}), ...(next.orLater === true ? { orLater: true as const } : {}), ...(next.begins === true ? { begins: true as const } : {}) } }
      : {}),
    told: Array.isArray(raw.told) ? raw.told.filter(isDay).slice(-MOST_TOLD) : [], ...(isTime(raw.seen) ? { seen: raw.seen } : {})
  }
}

/**
 * When a work's next chapter comes, in ONE plain sentence that says how sure it is. Pure.
 *
 * The surest first: a day the work's own site prints, the weekday a web magazine gives the work, the day an official page
 * prints for its magazine, the day a shop has for the issue, the usual day of the magazine, the rhythm of its past
 * chapters. Where none of them speaks, the sentence says so. No day is ever made up, and a magazine's day is the day of its
 * issue: a work can rest in it.
 */
import { addDays, clockHere, dateWords, dayHere, dayInTokyo, dayWords, daysBetween, MONTHS, morningInAmerica, startInTokyo, weekdayOf, WEEKDAYS, type Day } from './days'
import { KNOWN_WORKS } from './known-works'
import { magazineById, magazinesNamed, usualGap, type IssueRead, type Magazine } from './magazines'
import { PAGES } from './pages'
import { nativeKey } from './page-words'
import { expectedAfter, isTooSeldom, leastGap, paceOf, usualBetween } from './rhythm'
import { issueOf, magazinePage, ownFactsOf, type Source } from './sources'
import type { CalendarWork, PagesFacts } from './work'

export type Sureness =
  /** It came out today. */
  | 'out'
  /** The site it comes out on prints the next day of the work itself. */
  | 'own'
  /** The day of the issue stands on an official page. */
  | 'printed'
  /** Only the shop has a day for the issue. */
  | 'shop'
  /** The magazine's usual day, counted. */
  | 'usual'
  /** The weekday its web magazine gives it. */
  | 'weekday'
  /** Only its past chapters say so. */
  | 'likely'

export type NoDay =
  | 'finished' | 'stopped' | 'resting'
  /** It has not begun. */
  | 'ahead'
  /** It runs, and no day was found. */
  | 'open'
  /** It runs, and it was not looked up yet. */
  | 'unasked'

export interface When {
  state: 'day' | NoDay
  sure: Sureness | null
  /** The moment that day begins where the chapter comes from. The day is worked out from it on the person's clock. */
  at: number | null
  day: Day | null
  /** Or on this day. */
  or: Day | null
  /** The day in Japan, where it is another one than here. */
  there: Day | null
  /** Where it comes out, and the page of that place. `web`: there each work has a day of its own. */
  place: { name: string; url: string | null; web?: true } | null
  /** The page that says it, whoever that is. Null = nobody printed it: counted, or worked out from past chapters. */
  source: Source | null
  /** The whole sentence. */
  text: string
  /** What is left to say under the name of its day. */
  short: string
  /** The day MangaUpdates noted a chapter last, when it is recent enough to mean something. */
  last: Day | null
  /** The sentence rests on days from MangaUpdates: it is credited where it stands. */
  updates: boolean
}

/** Translators leave a work once it is sold in English: an old last day says nothing about the work itself. */
const LAST_COUNTS_DAYS = 300
/**
 * "On a break" often stays on a list long after a work has come back. A chapter that came since proves ONE list wrong, unless
 * it is older than twice the time between two chapters, and at most this old. When both lists say so, a season has just ended.
 */
const BACK_DAYS = 45
const DAY_MS = 86_400_000
const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1)

/** The works the page of a magazine names, when it names any. */
const worksIn = (read: IssueRead | undefined): string[] => read?.works ?? Object.keys(read?.last ?? {})
const isNamed = (key: string, read: IssueRead | undefined): boolean => worksIn(read).some((name) => nativeKey(name) === key)
/** The page of a magazine names its works, and this one is not among them. */
const isAway = (work: CalendarWork, read: IssueRead | undefined): boolean => worksIn(read).length > 0 && !!work.native && !isNamed(nativeKey(work.native), read)
/**
 * The magazines a work may come out in: set by hand for the famous ones, or those MangaUpdates names. The pages of the
 * magazines know better than a list that never forgets which one a work has left.
 */
export function magazinesFor(work: CalendarWork, pages: PagesFacts): Magazine[] {
  const known = KNOWN_WORKS[work.id]
  if (known) return [magazineById(known[1])].filter((one) => !!one)
  const left = magazinesNamed(work.updates?.magazines ?? []).filter(({ id }) => !isAway(work, pages.issues[id]))
  // While the page of one of them was not read, it stays open.
  if (left.length < 2 || !work.native || left.some(({ id, page }) => page && !pages.issues[id] && !pages.own[id])) return left
  // The others say nothing of works. The one that names this one is where it comes out; print before a site, which has the works of all its house.
  const key = nativeKey(work.native)
  const names = [left.filter(({ id }) => isNamed(key, pages.issues[id])), left.filter(({ id }) => pages.own[id]?.[key])].find((found) => found.length === 1)
  return names ?? left
}
/** The one it comes out in, when only one is left. */
export function magazineOf(work: CalendarWork, pages: PagesFacts): { magazine: Magazine; seldom: boolean } | null {
  const left = magazinesFor(work, pages)
  return left.length === 1 ? { magazine: left[0], seldom: KNOWN_WORKS[work.id]?.[2] === 'seldom' } : null
}

/** How a word for today reads: the chapters of a Japanese day come at 18:00 in Riyadh, and the day before in America. */
const dayText = (at: number, day: Day, today: Day, now: number, zone?: string): string =>
  day !== today ? dayWords(day, today) : at > now ? `Today from ${clockHere(at, zone)}` : 'Out today'

export function whenOf(work: CalendarWork, pages: PagesFacts, now: number, zone?: string): When {
  const today = dayHere(now, zone)
  const days = work.updates?.days ?? []
  const last = days[0] && daysBetween(days[0], today) <= LAST_COUNTS_DAYS ? days[0] : null
  // Not "the newest chapter": the work itself may be further than its translation.
  const noted = last ? `Last translated on ${dateWords(last, today)}` : ''
  const without = (state: NoDay, text: string, updates = false): When =>
    ({ state, sure: null, at: null, day: null, or: null, there: null, place: null, source: null, text, short: text, last, updates })

  const count = work.chapters ? `, ${work.chapters} chapter${work.chapters === 1 ? '' : 's'}` : ''
  if (work.status === 'FINISHED') return without('finished', `Finished${count}`)
  if (work.status === 'CANCELLED') return without('stopped', `Cancelled${count}`)
  if (work.status === 'NOT_YET_RELEASED') return { ...without('ahead', ''), ...beginning(work.begins, today, zone) }
  const from = magazineOf(work, pages)
  const key = work.native ? nativeKey(work.native) : ''
  const own = from && ownFactsOf(work, from.magazine, pages, now, zone)
  const place = from && { name: from.magazine.name, url: from.magazine.page ? PAGES[from.magazine.page].url : null, ...(own ? { web: true as const } : {}) }
  const saidToRest = Number(work.status === 'HIATUS') + Number(!!work.updates?.resting)
  const isBack = !!last && daysBetween(last, today) <= Math.min(BACK_DAYS, 2 * usualBetween(days))
  // The site that prints its next day knows better than both lists.
  if (!own?.day && (saidToRest > 1 || (saidToRest && !isBack))) return without('resting', ['On a break', noted].filter(Boolean).join('. '), !!last || work.status !== 'HIATUS')

  // Nothing is surer than a chapter that is here.
  if (last && dayHere(morningInAmerica(last), zone) === today) {
    return { state: 'day', sure: 'out', at: Math.min(now, morningInAmerica(last)), day: today, or: null, there: null, place, source: null, last, text: 'Out today', short: 'Out today', updates: true }
  }

  /** A day in Japan, from an hour of it on, said for the person's clock. */
  const inJapan = (printed: Day, sure: Sureness, source: Source | null, say: (day: string, out: boolean) => { text: string; short: string }, { or = null, hour = 0 }: { or?: Day | null; hour?: number } = {}): When => {
    const at = startInTokyo(printed, hour)
    const day = dayHere(at, zone)
    return {
      state: 'day', sure, at, day, or: or && dayHere(startInTokyo(or, hour), zone), there: day === printed ? null : printed, place, source, last,
      ...say(dayText(at, day, today, now, zone), at <= now), updates: false
    }
  }

  // 1. The work's own next day.
  if (own?.day) return inJapan(own.day, 'own', own.source, (day) => ({ text: `${day}, on ${place!.name}`, short: `On ${place!.name}` }), { hour: own.hour })

  // 2. The weekday its web magazine gives it. Whether every week or every second one only its past chapters tell, on the site itself or as MangaUpdates noted them.
  if (own?.weekday) {
    const past = own.days ?? days
    const pace = paceOf(past)
    const before = own.days ? startInTokyo(own.days[0], own.hour) : days[0] ? morningInAmerica(days[0]) : 0
    const soonest = before && before + (leastGap(past) - 1.5) * DAY_MS
    let next = addDays(dayInTokyo(now), ((own.weekday - weekdayOf(dayInTokyo(now)) + 7) % 7) - 7)
    while (dayHere(startInTokyo(next, own.hour), zone) < today || startInTokyo(next, own.hour) < soonest) next = addDays(next, 7)
    const weekday = `${WEEKDAYS[weekdayOf(dayHere(startInTokyo(next, own.hour), zone)) - 1]}s`
    return inJapan(next, 'weekday', magazinePage(from!.magazine), () => (pace === 'week'
      ? { text: `Every ${weekday.slice(0, -1)}, on ${place!.name}`, short: `Every week on ${place!.name}` }
      : { text: `${weekday}, on ${place!.name}, but perhaps not every week`, short: `Its day on ${place!.name}, perhaps not every week` }), { hour: own.hour })
  }
  if (own?.open) {
    const before = own.came ? `The last one came out on ${dateWords(dayHere(startInTokyo(own.came, own.hour), zone), today)}` : noted
    return { ...without('open', [`No release day yet for the next chapter on ${place!.name}`, before].filter(Boolean).join('. '), !own.came && !!last), place, source: own.source }
  }

  // 3. The next issue of its magazine.
  const rhythm = from && (pages.issues[from.magazine.id]?.rhythm ?? from.magazine.rhythm)
  const missing = from && key && isMissing(pages.issues[from.magazine.id]?.last?.[key], pages, from.magazine)
  if (missing) return without('resting', `Not in ${place!.name} since ${dateWords(missing, today)}`)
  // Also by days of years ago: they say nothing about when it came last, but that it never came in every issue.
  const seldom = from && (from.seldom || (!KNOWN_WORKS[work.id] && !!rhythm && isTooSeldom(days, usualGap(rhythm))))
  const missed = from && key ? missedBy(key, pages.issues[from.magazine.id], now) : null
  const next = from && !seldom ? issueOf(from.magazine, missed ? withoutIssue(pages, from.magazine) : pages, now, zone, !!missed) : null
  if (next) {
    return inJapan(next.day, next.fromShop ? 'shop' : next.printed ? 'printed' : 'usual', next.source, (day, out) => {
      const rest = `if it ${out ? 'took' : 'takes'} no break${missed ? `. It was not in the issue of ${dateWords(dayHere(startInTokyo(missed), zone), today)}` : ''}`
      if (next.fromShop || next.printed) return { text: `${day}, in ${place!.name}, ${rest}`, short: `In ${place!.name}` }
      // Nobody knows whether it came today or comes in a week.
      if (next.orLater) return { text: `${out ? 'Today' : day} or a week later, the usual day of ${place!.name}`, short: `Usual day of ${place!.name}, or a week later` }
      return { text: `${day}, the usual day of ${place!.name}, ${rest}`, short: `Usual day of ${place!.name}` }
    }, { or: next.orLater })
  }
  // Its magazine has a usual day, and that is a holiday there, now or a few days ago. Translations go by the magazine, so they know no better.
  if (from && !seldom && rhythm) return { ...without('open', 'No day known yet'), place }

  // 4. The rhythm of its past chapters.
  const expected = expectedAfter(days, today)
  if (expected) {
    const at = morningInAmerica(expected.day)
    const day = dayHere(at, zone)
    const or = expected.or ? dayHere(morningInAmerica(expected.or), zone) : null
    return {
      state: 'day', sure: 'likely', at, day, or, there: null, place, source: null, last, updates: true,
      text: `Probably ${lowerDay(day, today)}${or ? ', or a week later' : ''}`,
      short: or ? 'Probably, or a week later' : 'Probably'
    }
  }
  if (!work.updates?.days && !from?.seldom) return without('unasked', 'Not looked up yet')
  // Only of a few it is known that they have none. Of the others the app found none.
  return without('open', [from?.seldom ? 'No fixed day' : 'No day is known', noted].filter(Boolean).join('. '), !!last)
}

/** "Begins on Thursday 21 January", "Begins in March 2027", "Begins in 2027", as far as it is known. */
function beginning(begins: string | null, today: Day, zone?: string): Pick<When, 'text' | 'short'> & Partial<When> {
  const say = (words: string): Pick<When, 'text' | 'short'> => ({ text: `Not out yet. It begins ${words}`, short: `Begins ${words}` })
  if (begins?.length === 10) {
    const at = startInTokyo(begins)
    const day = dayHere(at, zone)
    if (day < today) return { text: 'Not out yet', short: 'Not out yet' }
    const words = lowerDay(day, today)
    return { ...say(/^to/.test(words) ? words : `on ${words}`), at, day, there: day === begins ? null : begins }
  }
  // "2026" says nothing any more when that year is nearly over.
  if (!begins || begins < today.slice(0, begins.length) || (begins === today.slice(0, 4) && today.slice(5) >= '10')) return { text: 'Not out yet', short: 'Not out yet' }
  return say(`in ${begins.length === 7 ? `${MONTHS[Number(begins.slice(5)) - 1]} ` : ''}${begins.slice(0, 4)}`)
}

/** "today", "tomorrow", "Wednesday 30 December": inside a sentence. */
function lowerDay(day: Day, today: Day): string {
  const words = dayWords(day, today)
  return words === 'Today' || words === 'Tomorrow' ? lower(words) : words
}

/**
 * The issue on sale, when its page says that this work is not in it. Only while the next one, which stands on the same page, is
 * still to come: of the issue after that the page has said nothing yet.
 */
function missedBy(key: string, read: IssueRead | undefined, now: number): Day | null {
  if (!read?.issue || !read.next || !read.absent?.some((name) => nativeKey(name) === key)) return null
  return startInTokyo(read.issue) <= now && startInTokyo(read.next) > now ? read.issue : null
}
/** What was read, but for the issue on sale: on its first day it would be the next chapter's. */
const withoutIssue = (pages: PagesFacts, { id }: Magazine): PagesFacts => ({ ...pages, issues: { ...pages.issues, [id]: { ...pages.issues[id], issue: undefined } } })

/** Some pages list when each work was in the magazine last. One that was away for two issues and more has no day now. */
function isMissing(last: Day | undefined, pages: PagesFacts, magazine: Magazine): Day | null {
  const read = pages.issues[magazine.id]
  const rhythm = read?.rhythm ?? magazine.rhythm
  return last && read?.next && rhythm && daysBetween(last, read.next) > usualGap(rhythm) * 2 + 8 ? last : null
}

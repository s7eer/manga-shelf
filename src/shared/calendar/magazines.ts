/**
 * When the next issue of a magazine comes: the day its own page prints, or the day its usual rhythm leads to. Pure.
 * A day belongs to the ISSUE. No page names all works that rest in it, so whoever shows one says so (when.ts).
 */
import { addDays, dayHere, dayInTokyo, daysBetween, isNewYearRest, isRestWeek, isSaleDay, isShut, makeDay, saleDayFrom, startInTokyo, weekdayOf, workdayUpTo, type Day, type Weekday } from './days'
import { MAGAZINES } from './magazine-list'
import type { PageId } from './pages'

/**
 * Every week on a day, on the Nth of the month, or on the first and third Friday of it. `early`: on a public holiday it
 * comes on the working day before (others keep their day). `never`: months in which there is no issue.
 */
export type Rhythm = { weekly: Weekday; early?: true } | { monthly: readonly number[]; never?: readonly number[] } | { weekday: Weekday; nth: readonly number[] }

export interface Magazine {
  id: string
  name: string
  /** Its name as its page writes it. */
  native?: string
  /** How MangaUpdates writes it, in lower case. */
  mu?: readonly string[]
  /** Absent: nobody says when it comes, or each work has a day of its own there. */
  rhythm?: Rhythm
  /** The official page that prints its days, where a program may read one. */
  page?: PageId
  /** Its number at the shop, which names the next issue where the page does not (shop.ts). */
  shop?: number
}

/** What a magazine's page said when it was read. Days as printed, in Japan. */
export interface IssueRead {
  /** The day of the issue that is in the shops. */
  issue?: Day
  /** Two numbers in one: the next one comes after two weeks. Absent = the page does not print the number. */
  double?: boolean
  next?: Day
  rhythm?: Rhythm
  /** The works of the magazine or of this issue, where the page names them. */
  works?: string[]
  /** Works of the magazine that are not in the issue in the shops, where the page says so (absent.ts). */
  absent?: string[]
  /** The last issue each work was in, where the page says it. */
  last?: Record<string, Day>
  /** The number of the issue on sale: its own page prints the next day (issue-pages.ts). */
  code?: string
  /** The address `next` stands on, where that is another page than the one the rest is from. */
  nextAt?: string
}

export interface NextIssue {
  /** In Japan. */
  day: Day
  /** Stands on the page. Otherwise it is the usual day, counted. */
  printed: boolean
  /** Or this one: around the holidays a weekly skips an issue, and nothing said which. */
  orLater?: Day
}

const byId = new Map(MAGAZINES.map((magazine) => [magazine.id, magazine]))
export const magazineById = (id: string | null | undefined): Magazine | null => (id ? byId.get(id) ?? null : null)

const byName = new Map(MAGAZINES.flatMap((magazine) => (magazine.mu ?? []).map((name) => [name, magazine] as const)))
/** The magazines MangaUpdates names for a work, as far as they are known. The ones a work has left are among them, and it does not say so. */
export const magazinesNamed = (names: readonly string[]): Magazine[] => [...new Set(names.flatMap((name) => byName.get(name.trim().toLowerCase()) ?? []))]

/**
 * "Second and fourth Tuesday" on a holiday: the issue mostly comes one to three days before it, but Young Champion's of 22 September
 * 2026 came on the 29th, five days after the first day of sale. Until then nobody can say whether it is still on its way.
 */
const MOVED_BY = 5

/** How many days lie between two issues, about. */
export const usualGap = (rhythm: Rhythm): number => ('weekly' in rhythm ? 7 : 30 / ('monthly' in rhythm ? rhythm.monthly : rhythm.nth).length)

/** The days a rhythm names in a month. */
function daysIn(rhythm: Exclude<Rhythm, { weekly: Weekday }>, year: number, month: number): Day[] {
  const first = makeDay(year, month, 1)!
  if ('monthly' in rhythm) {
    if (rhythm.never?.includes(month)) return []
    const length = new Date(Date.UTC(year, month, 0)).getUTCDate()
    return rhythm.monthly.map((day) => workdayUpTo(makeDay(year, month, Math.min(day, length))!))
  }
  return rhythm.nth.map((nth) => addDays(first, ((rhythm.weekday - weekdayOf(first) + 7) % 7) + 7 * (nth - 1)))
}

/** The issue after the one of this day. */
export function issueAfter(rhythm: Rhythm, day: Day, double = false): Day {
  if ('weekly' in rhythm) {
    // An issue is sometimes a day early or late; the one after it is on its own day again.
    const off = ((weekdayOf(day) - rhythm.weekly + 10) % 7) - 3
    let next = addDays(day, (double ? 14 : 7) - off)
    while (isShut(next)) next = addDays(next, 7)
    return rhythm.early ? workdayUpTo(next) : next
  }
  const [year, month] = [Number(day.slice(0, 4)), Number(day.slice(5, 7))]
  const least = usualGap(rhythm) * 0.6
  for (let ahead = 0; ; ahead++) {
    const at = new Date(Date.UTC(year, month - 1 + ahead, 1))
    const next = daysIn(rhythm, at.getUTCFullYear(), at.getUTCMonth() + 1).sort().find((one) => daysBetween(day, one) >= least)
    if (next) return next
  }
}

/**
 * The first issue whose day is not over for the person: this one on its day, then the next. `zone` as in days.ts.
 * What the page prints comes first; when it is read no more, or has not been read, the usual rhythm goes on from there.
 */
export function nextIssue(magazine: Magazine, read: IssueRead | undefined, now: number, zone?: string): NextIssue | null {
  const today = dayHere(now, zone)
  const isOpen = (day: Day): boolean => dayHere(startInTokyo(day), zone) >= today
  for (const day of [read?.issue, read?.next]) if (day && isOpen(day)) return { day, printed: true }
  const rhythm = read?.rhythm ?? magazine.rhythm
  if (!rhythm) return null

  // The number on this issue tells whether the next one skips a week. That only helps for the one right after it.
  const numbered = !read?.next && read?.double !== undefined
  // Without a page counting begins a little before today, so that an issue of today is found too.
  const from = read?.next ?? read?.issue ?? beforeToday(rhythm, now)
  let day = issueAfter(rhythm, from, numbered && read?.double)
  let before = from
  let steps = 1
  for (; !isOpen(day); steps++) [before, day] = [day, issueAfter(rhythm, day)]
  // The first Friday of January may be New Year itself, a Monday a holiday: what comes instead is not known, nor whether it came when that day is just over.
  const isClosed = (one: Day): boolean => !('weekly' in rhythm) && !isSaleDay(one)
  if (isNewYearRest(day) || isClosed(day) || (isClosed(before) && daysBetween(saleDayFrom(before), dayInTokyo(now)) <= MOVED_BY)) return null
  // An issue that was moved to the Friday before still belongs to the week of its holiday.
  const isUnsure = 'weekly' in rhythm && !(numbered && steps === 1) && isRestWeek(addDays(day, (rhythm.weekly - weekdayOf(day) + 7) % 7))
  return { day, printed: false, ...(isUnsure ? { orLater: issueAfter(rhythm, day) } : {}) }
}

/** An issue day a little before today: in the west of Japan it can still be yesterday there. */
function beforeToday(rhythm: Rhythm, now: number): Day {
  const today = dayInTokyo(now)
  if ('weekly' in rhythm) return addDays(today, -(((weekdayOf(today) - rhythm.weekly + 12) % 7) + 2))
  let before = addDays(today, -80)
  for (let next = issueAfter(rhythm, before); next < addDays(today, -1); next = issueAfter(rhythm, next)) before = next
  return before
}

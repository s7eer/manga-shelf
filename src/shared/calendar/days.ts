/**
 * Calendar days without a clock ("2027-01-04"): what kind of day one is in Japan, and when it is that day for the person
 * at the PC. Pure. A time zone is only given in tests; without one the computer's own counts.
 */

import { firstSaleOf, NO_SALE, SALE_SATURDAYS } from './sale-days'

/** A day as it is printed: where the magazine is sold, not where it is read about. */
export type Day = string
/** 1 = Monday ... 7 = Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

export const dayNumber = (day: Day): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS)
export const dayOfNumber = (count: number): Day => new Date(count * DAY_MS).toISOString().slice(0, 10)
export const addDays = (day: Day, count: number): Day => dayOfNumber(dayNumber(day) + count)
export const daysBetween = (from: Day, to: Day): number => dayNumber(to) - dayNumber(from)
/** 1 January 1970 was a Thursday. */
export const weekdayOf = (day: Day): Weekday => ((((dayNumber(day) + 3) % 7) + 7) % 7 + 1) as Weekday

/** The day of these numbers, or null when there is none ("31 February"). */
export function makeDay(year: number, month: number, day: number): Day | null {
  if (![year, month, day].every(Number.isInteger) || year < 1900 || year > 2200) return null
  const at = new Date(Date.UTC(year, month - 1, day))
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? at.toISOString().slice(0, 10) : null
}
export const isDay = (value: unknown): value is Day => {
  const parts = typeof value === 'string' ? /^(\d{4})-(\d\d)-(\d\d)$/.exec(value) : null
  return !!parts && makeDay(Number(parts[1]), Number(parts[2]), Number(parts[3])) === value
}

/* ---------- Japan ---------- */

const nthOf = (year: number, month: number, weekday: Weekday, nth: number): Day => {
  const first = makeDay(year, month, 1)!
  return addDays(first, ((weekday - weekdayOf(first) + 7) % 7) + 7 * (nth - 1))
}
/** The equinoxes move a little from year to year; this holds from 1980 to 2099. */
const equinox = (year: number, base: number): number => Math.floor(base + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4))

const holidays = new Map<number, ReadonlySet<Day>>()
/** The public holidays of a year. One on a Sunday also takes the next free day, and a day between two of them is one too. */
function holidaysOf(year: number): ReadonlySet<Day> {
  let known = holidays.get(year)
  if (!known) {
    const fixed: [number, number][] = [[1, 1], [2, 11], [2, 23], [3, equinox(year, 20.8431)], [4, 29], [5, 3], [5, 4], [5, 5], [8, 11], [9, equinox(year, 23.2488)], [11, 3], [11, 23]]
    const days = new Set<Day>([...fixed.map(([month, day]) => makeDay(year, month, day)!), nthOf(year, 1, 1, 2), nthOf(year, 7, 1, 3), nthOf(year, 9, 1, 3), nthOf(year, 10, 1, 2)])
    for (const day of [...days]) {
      if (weekdayOf(day) === 7) { let next = addDays(day, 1); while (days.has(next)) next = addDays(next, 1); days.add(next) }
    }
    for (const day of [...days]) if (days.has(addDays(day, 2)) && !days.has(addDays(day, 1)) && weekdayOf(addDays(day, 1)) !== 7) days.add(addDays(day, 1))
    holidays.set(year, (known = days))
  }
  return known
}
export const isHoliday = (day: Day): boolean => holidaysOf(Number(day.slice(0, 4))).has(day)

/** Nothing is printed or carried to the shops from 29 December to the first days of January. */
export const isNewYearRest = (day: Day): boolean => day.slice(5) >= '12-29' || day.slice(5) < firstSaleOf(Number(day.slice(0, 4)))
/** The same around Obon. A weekly magazine leaves out a week whose day is one of these. */
export const isShut = (day: Day): boolean => isNewYearRest(day) || NO_SALE.has(day)
/** Does any magazine come out in Japan on this day? */
export function isSaleDay(day: Day): boolean {
  const weekday = weekdayOf(day)
  return weekday !== 7 && (weekday !== 6 || SALE_SATURDAYS.has(day)) && !isHoliday(day) && !isShut(day)
}
/**
 * Weeks in which a weekly magazine often skips an issue: from the last days of December to the middle of January (Weekly Young
 * Jump left out 16 January 2025 and 15 January 2026 as well), Golden Week, Obon, and any other week with several public holidays.
 */
export const isRestWeek = (day: Day): boolean => {
  const at = day.slice(5)
  if (at >= '12-26' || at <= '01-17' || (at >= '04-27' && at <= '05-10') || (at >= '08-08' && at <= '08-20')) return true
  const monday = addDays(day, 1 - weekdayOf(day))
  return [0, 1, 2, 3, 4].filter((ahead) => isHoliday(addDays(monday, ahead))).length > 1
}
/** This day, or the first one after it on which a magazine comes out. */
export function saleDayFrom(day: Day): Day {
  while (!isSaleDay(day)) day = addDays(day, 1)
  return day
}
/** This day, or the last one before it. */
export function workdayUpTo(day: Day): Day {
  while (!isSaleDay(day)) day = addDays(day, -1)
  return day
}

/* ---------- here ---------- */

/** When a day begins in Japan and in Korea: both have the same clock, without summer time. A magazine's chapters are there from then on; some sites wait until an `hour` of it. */
export const startInTokyo = (day: Day, hour = 0): number => Date.parse(`${day}T00:00:00+09:00`) + hour * HOUR_MS
export const dayInTokyo = (moment: number): Day => new Date(moment + 9 * HOUR_MS).toISOString().slice(0, 10)
/** MangaUpdates writes American days: a chapter dated so came in the morning there, which is the evening in Arabia. */
export const morningInAmerica = (day: Day): number => Date.parse(`${day}T16:00:00Z`)

const formats = new Map<string, Intl.DateTimeFormat>()
const offsets = new Map<string, number>()
/** Day and time of a moment on the person's clock. */
function here(moment: number, zone?: string): { day: Day; clock: string } {
  if (!zone) {
    const at = new Date(moment)
    const two = (value: number): string => String(value).padStart(2, '0')
    return { day: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`, clock: `${two(at.getHours())}:${two(at.getMinutes())}` }
  }
  // Asked for a whole quarter of an hour once: a test that lets months pass asks a hundred thousand times.
  const quarter = Math.floor(moment / 900_000) * 900_000
  let offset = offsets.get(`${zone} ${quarter}`)
  if (offset === undefined) {
    let format = formats.get(zone)
    if (!format) formats.set(zone, (format = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })))
    const part = Object.fromEntries(format.formatToParts(quarter).map(({ type, value }) => [type, value]))
    offsets.set(`${zone} ${quarter}`, (offset = Date.parse(`${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}:00Z`) - quarter))
  }
  const there = new Date(moment + offset).toISOString()
  return { day: there.slice(0, 10), clock: there.slice(11, 16) }
}
export const dayHere = (moment: number, zone?: string): Day => here(moment, zone).day
/** A moment of the day after this one, on the person's clock. */
export function tomorrowFrom(moment: number, zone?: string): number {
  const { day, clock } = here(moment, zone)
  let next = moment + (24 - Number(clock.slice(0, 2))) * HOUR_MS
  // A day on which the clocks are put back has 25 hours.
  while (dayHere(next, zone) === day) next += HOUR_MS
  return next
}
/** "18:00" */
export const clockHere = (moment: number, zone?: string): string => here(moment, zone).clock

/* ---------- words ---------- */

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const

export const weekdayName = (day: Day): string => WEEKDAYS[weekdayOf(day) - 1]
export const monthName = (day: Day): string => MONTHS[Number(day.slice(5, 7)) - 1]
/** "9 July", and "9 July 2025" when that was another year. */
export const dateWords = (day: Day, today: Day): string => `${Number(day.slice(8))} ${monthName(day)}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`}`
/** "Today", "Tomorrow", "Monday 4 January". A day that is far off also has its year. */
export function dayWords(day: Day, today: Day): string {
  const ahead = daysBetween(today, day)
  if (ahead === 0) return 'Today'
  if (ahead === 1) return 'Tomorrow'
  return `${weekdayName(day)} ${Number(day.slice(8))} ${monthName(day)}${Math.abs(ahead) > 200 ? ` ${day.slice(0, 4)}` : ''}`
}
/** "in 10 days", "in 3 weeks". Nothing for today and tomorrow: they are called that. */
export function aheadWords(day: Day, today: Day): string {
  const ahead = daysBetween(today, day)
  if (ahead < 2) return ''
  return ahead < 21 ? `in ${ahead} days` : `in ${Math.round(ahead / 7)} weeks`
}

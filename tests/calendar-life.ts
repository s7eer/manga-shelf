/** Plays somebody with a bell on a work: the app is open at these times and looks once a minute, by its own rules and by what is known at each moment. */
import type { Arrival } from '../src/shared/calendar/arrivals'
import { addDays, type Day } from '../src/shared/calendar/days'
import { checkReminder, type Reminder } from '../src/shared/calendar/reminders'
import { whenOf } from '../src/shared/calendar/when'
import type { CalendarWork, PagesFacts } from '../src/shared/calendar/work'

export const RIYADH = 'Asia/Riyadh'
export const at = (time: string): number => Date.parse(`${time}:00+03:00`)

/** A work and what is known of it. `isAsking`: the app was just opened, and the answers are on their way. */
export interface Life { work: CalendarWork; pages: PagesFacts; askedAt?: number; isAsking?: boolean; arrivals?: Arrival[]; places?: string[] }
export const life = (change: Partial<CalendarWork>, days: Day[] | null = null, pages: PagesFacts = { issues: {}, own: {} }): Life => ({
  work: { id: 999_999, title: 'A Work', romaji: null, native: '作品', names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: '2020', cover: null, popularity: 1, page: '', ...change, updates: { url: null, entry: true, magazines: [], resting: false, askedAt: 0, days, ...change.updates } }, pages
})
/** Eight chapters, one every week, the newest first. */
export const weekly = (last: Day): Day[] => Array.from({ length: 8 }, (_, index) => addDays(last, -7 * index))

/** What is told, with the time, and what is kept of the reminder. `lifeAt`: what is known then. */
export function live(one: Reminder, open: [from: string, to: string][], lifeAt: (now: number) => Life): { told: string[]; kept: Reminder } {
  const told: string[] = []
  let kept = one
  for (const [from, to] of open) for (let now = at(from); now <= at(to); now += 60_000) {
    const { work, pages, askedAt = 0, isAsking = false, arrivals, places } = lifeAt(now)
    const answer = checkReminder(kept, { whenAt: (moment) => whenOf(work, pages, moment, RIYADH), noted: work.updates?.days ?? [], askedAt, isAsking, arrivals: arrivals ?? null, pages: places }, now, RIYADH)
    if (answer.due) told.push(`${new Date(now + 3 * 3_600_000).toISOString().slice(5, 16).replace('T', ' ')} ${answer.due.text}`)
    kept = answer.kept
  }
  return { told, kept }
}

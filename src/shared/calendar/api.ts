/** What the window and the main process say to each other about the calendar. */
import type { LookupResult } from '../online'
import type { Reminder, RemindOf } from './reminders'
import type { CalendarWork, PagesFacts } from './work'

/** Everything that is known at this moment, from the disk or just asked for. The window works out the sentences itself (when.ts): they change with the clock. */
export interface CalendarSnapshot {
  works: CalendarWork[]
  /** The most famous running works by AniList's number, the most famous first. */
  famous: number[]
  /** Works that have not begun yet, the most awaited first. */
  coming: number[]
  pages: PagesFacts
  /** Being asked right now: how many of how many questions are answered. */
  asking: { done: number; total: number } | null
  /** When something was asked for and came last. Null = never on this PC. */
  lookedAt: number | null
  /** Pages and lists that did not answer the last time, or with something else, by name. */
  silent: string[]
  /** Nothing at all could be reached the last time. */
  offline: boolean
  /** "Look up new series online" is on: the calendar may ask by itself. */
  allowed: boolean
}

export interface CalendarWish {
  /** Works to know about first, by AniList's number: the person's own, or what a search found. */
  works: number[]
  /** The famous ones too: the calendar's page is open. */
  famous: boolean
  /** Works with a bell. The main process knows them and adds them itself. */
  bells?: number[]
  /** What the library itself knows of works the calendar has not heard of yet: enough to look for their days while AniList is silent. */
  known?: CalendarWork[]
  /** Somebody pressed a button for it. Then it is asked although looking up by itself is switched off. */
  byHand?: boolean
}

export interface CalendarApi {
  /** What is known now, with these works of the person in it. Asks for nothing. */
  getCalendar(own: number[]): Promise<CalendarSnapshot>
  /** Ask for what is due. Returns at once; what comes arrives through onCalendar. */
  lookAtCalendar(wish: CalendarWish): Promise<void>
  onCalendar(listener: (snapshot: CalendarSnapshot) => void): () => void
  /** The most famous works of any state, for finding one while somebody types. Asks for nothing. */
  getKnownWorks(): Promise<CalendarWork[]>
  /** Works with this name on AniList, the best first, by their number: they are in the snapshot then. */
  findCalendarWorks(words: string): Promise<LookupResult<number[]>>
  /** Opens the page a day is known from, in the browser. */
  openCalendarPage(url: string): void
  getReminders(): Promise<Reminder[]>
  setReminder(work: RemindOf, on: boolean): Promise<Reminder[]>
  /** Keeps what was told and what is expected next. */
  keepReminders(changed: Reminder[]): Promise<void>
  onReminders(listener: (reminders: Reminder[]) => void): () => void
  /** A notification of Windows. */
  tellReminder(news: { title: string; text: string; ids: number[] }): void
  /** Somebody pressed one. */
  onReminderOpened(listener: (ids: number[]) => void): () => void
}

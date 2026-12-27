/** What the calendar knows, shared by its page, the reminders and Home. It is read from the disk first, and asked for by whoever needs it. */
import { useSyncExternalStore } from 'react'
import type { CalendarSnapshot, CalendarWish } from '../../../shared/calendar/api'
import { firstReading, type FirstReading } from './first-reading'
import { hasBackend } from './library'

let snapshot: CalendarSnapshot | null = null
let listening = false
const listeners = new Set<() => void>()
const put = (next: CalendarSnapshot): void => { snapshot = next; for (const listener of listeners) listener() }
let reading: FirstReading<CalendarSnapshot> | null = null

function listen(): void {
  if (listening || !hasBackend()) return
  listening = true
  reading = firstReading(put)
  window.mangaShelf.onCalendar(reading.heard)
}

/** What is known at this moment, also outside of a component. */
export const calendarNow = (): CalendarSnapshot | null => snapshot
/** Hear of everything that comes, outside of a component. Answers how to stop that. */
export function onCalendarNews(listener: () => void): () => void {
  listen()
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Null until it was read once. */
export const useCalendarSnapshot = (): CalendarSnapshot | null =>
  useSyncExternalStore(onCalendarNews, calendarNow)

/** Read what is known of these works, from the disk alone. */
export async function readCalendar(works: number[]): Promise<CalendarSnapshot | null> {
  if (!hasBackend()) return null
  listen()
  const answer = reading!.asking()
  const got = await window.mangaShelf.getCalendar(works).catch(() => null)
  if (got) answer(got)
  return got
}

/** Ask for what is due. It arrives by itself. */
export async function lookAtCalendar(wish: CalendarWish): Promise<void> {
  if (!hasBackend()) return
  listen()
  await window.mangaShelf.lookAtCalendar(wish).catch(() => undefined)
}

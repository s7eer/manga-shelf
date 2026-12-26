/** Times as the page of sites says them: short. Pure. */
import { clockOf, dayOf, daysAgo } from '../home/day-page'

/** "5 min", "3 h", "2 days", "4 months" */
export function agoShort(time: number, now: number): string {
  const minutes = Math.max(1, Math.round((now - time) / 60_000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.round(hours / 24)
  if (days < 60) return `${days} day${days === 1 ? '' : 's'}`
  return days < 730 ? `${Math.round(days / 30)} months` : `${Math.round(days / 365)} years`
}

/** "Since 14:05", "Since yesterday", "Since Sunday", "Since 13 Dec" */
export function sinceWords(time: number, now: number): string {
  const days = daysAgo(time, now)
  return `Since ${days ? (days === 1 ? 'yesterday' : dayOf(time, now)) : clockOf(time)}`
}

/** "Today, 18:50", "Sunday, 21:40", "13 Dec 2025" */
export const momentWords = (time: number, now: number): string => (daysAgo(time, now) < 300 ? `${dayOf(time, now)}, ${clockOf(time)}` : dayOf(time, now))

/** Short words about a work: by whom it is, and when its last chapter came. Pure, no React. */
import type { AniListMetadata } from '../../../shared/anilist'
import type { NextUp } from '../../../shared/next-up'
import type { Series } from '../../../shared/types'
import { daysAgo } from '../home/day-page'

const RUNS = new Set(['RELEASING', 'HIATUS'])

/** "today", "on Sunday", "in July", "in July 2025": when something came, as short as it can be said. */
export function cameWords(time: number, now: number): string {
  const days = daysAgo(time, now), date = new Date(time)
  if (days < 7) return ['today', 'yesterday'][days] ?? `on ${date.toLocaleDateString('en-GB', { weekday: 'long' })}`
  return `in ${date.toLocaleDateString('en-GB', { month: 'long', ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })}`
}

/** The number of the chapter somebody stopped at: the one they are in, or the last one they finished. Null before the first, and where it has none. */
export function stoppedAt({ chapters }: Pick<Series, 'chapters'>, next: NextUp | null): number | null {
  if (!next || next.step === 'start') return null
  const number = (next.step === 'next' ? chapters[chapters.indexOf(next.chapter) - 1] : next.chapter)?.number
  return Number.isFinite(number) ? number! : null
}

/** "Aoi Mori, since 1989", "Aoi Mori and Ren Kato, 2016" */
export function byWhom({ staff, startYear, status }: Pick<AniListMetadata, 'staff' | 'startYear' | 'status'>): string {
  const both = staff.find(({ role }) => /story\s*(&|and)\s*art/i.test(role))
  const people = both ? [both] : [staff.find(({ role }) => /story|original creator/i.test(role)), staff.find(({ role }) => /^art/i.test(role))]
  const names = [...new Set((people.some(Boolean) ? people : staff.slice(0, 1)).flatMap((one) => (one ? [one.name] : [])))]
  return [names.join(' and '), startYear && (RUNS.has(status ?? '') ? `since ${startYear}` : String(startYear))].filter(Boolean).join(', ')
}

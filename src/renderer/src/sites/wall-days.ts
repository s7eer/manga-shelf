/**
 * The wall by days: the best known works of a day first, what few know behind them, and the red line where the reader was the
 * last time. What was drawn once stays where it stands, however much comes later. Pure.
 */
import type { FeedWork } from '../../../shared/feed'
import { daysAgo } from '../home/day-page'

const ORDER = ['today', 'yesterday', 'week', 'before', 'undated'] as const
type Part = (typeof ORDER)[number]
const NAMES: Record<Part, string | undefined> = { today: 'Today', yesterday: 'Yesterday', week: 'This week', before: 'Before', undated: undefined }

export interface Day {
  /** Its part of the time, and " seen" behind it for what was there at the last visit already. All of that together is "seen". */
  key: string
  name?: string
  /** The best known first. */
  known: FeedWork[]
  /** What few know, the newest first. */
  rest: FeedWork[]
  /** The red line stands before it. */
  line?: true
  /** It was there on another day already: quieter. */
  seen?: true
  /** Its first work stands wide in any case, or in none. */
  leads?: boolean
  /** It goes on with the day above it, in rows of its own. */
  apart?: true
}

/** What is settled when a wall is made, and stays the same for as long as it stands. */
export interface Frame {
  now: number
  /** When the last visit ended. Null = there was none. */
  since: number | null
  /** Today alone would hardly fill a row: it goes together with yesterday. */
  together: boolean
  /** What stands behind the red line is quieter. */
  dims: boolean
}

/** With fewer known works than this a day does not stand alone in the morning. */
const FEW = 8
/** The mark of what nobody has marked, read or put among the most read (FeedWork.fame). */
const NOBODY = 1.5
export const isWellKnown = ({ known, fame }: FeedWork): boolean => known && fame > NOBODY

const partOf = (time: number | undefined, { now, together }: Pick<Frame, 'now' | 'together'>): Part => {
  if (time === undefined) return 'undated'
  const days = daysAgo(time, now)
  return !days || (days === 1 && together) ? 'today' : days === 1 ? 'yesterday' : days < 7 ? 'week' : 'before'
}

/** `whole`: nothing goes behind a plate, so all works count as known. That is one site alone, and novels, whose readers nobody counts. */
export function frameOf(works: readonly FeedWork[], now: number, since: number | null, whole = false): Frame {
  const alone = { now, together: false }, parts = works.map((work) => ({ work, part: partOf(work.time, alone) }))
  const today = parts.filter(({ part }) => part === 'today')
  const together = today.length > 0 && today.filter(({ work }) => whole || isWellKnown(work)).length < FEW && parts.some(({ part }) => part === 'yesterday')
  const frame = { now, since, together, dims: false }
  if (since === null) return frame
  const first = ORDER.find((part) => works.some((work) => partOf(work.time, frame) === part)), isNew = works.some(({ time }) => time !== undefined && time >= since)
  // Somebody who was here a few hours ago has the day before them all the same: it keeps its colours.
  return { ...frame, dims: isNew && partOf(since, frame) !== first }
}

const byFame = (a: FeedWork, b: FeedWork): number => b.fame - a.fame || (b.time ?? 0) - (a.time ?? 0) || (a.id < b.id ? -1 : 1)
const byTime = (a: FeedWork, b: FeedWork): number => (b.time ?? 0) - (a.time ?? 0) || (a.id < b.id ? -1 : 1)

/** The works in days, and the line where the last visit ended. */
export function daysOf(works: readonly FeedWork[], frame: Frame, whole = false): Day[] {
  const { since, together, dims } = frame, days: Day[] = []
  const isOld = ({ time }: FeedWork): boolean => since !== null && time !== undefined && time < since
  const add = (key: string, list: FeedWork[], more: Partial<Day>): void => {
    const known = list.filter(isWellKnown).sort(byFame), rest = list.filter((work) => !isWellKnown(work)).sort(byTime)
    if (list.length) days.push({ key, ...more, known: whole ? [...known, ...rest] : known, rest: whole ? [] : rest })
  }
  let behind = false
  for (const part of ORDER) {
    // What was seen on another day is one run behind the line, whenever it came.
    if (part === 'undated' && dims) add('seen', works.filter(isOld), { line: true, seen: true, leads: false })
    const own = works.filter(({ time }) => partOf(time, frame) === part), name = part === 'today' && together ? 'Since yesterday' : NAMES[part]
    add(part, own.filter((work) => !isOld(work)), { name })
    const old = dims ? [] : own.filter(isOld)
    // With nothing before it the line would say nothing.
    add(`${part} seen`, old, !behind && days.length ? { line: true } : { name })
    behind ||= old.length > 0
  }
  return days
}

/** A day that goes on below itself is called "week+1" there, and "week+2" after that. */
const dayOf = (key: string): string => key.replace(/\+\d+$/, '')
const nextOf = (key: string): string => `${dayOf(key)}+${Number(/\+(\d+)$/.exec(key)?.[1] ?? 0) + 1}`

/** When this part of the time began: so far back the sites have to be read for it. */
export function beganAt(key: string, { now, together }: Pick<Frame, 'now' | 'together'>): number {
  const days = { today: together ? 1 : 0, yesterday: 1, week: 6, seen: 6 }[dayOf(key).replace(/ seen$/, '')], start = new Date(now)
  return days === undefined ? 0 : new Date(start.getFullYear(), start.getMonth(), start.getDate() - days).getTime()
}

/** The feed's own order, without days. */
export const inOneRun = (works: readonly FeedWork[]): Day[] => (works.length ? [{ key: 'all', known: [...works], rest: [] }] : [])

/** The best known works of the last days, for a first row that has room for them. */
export function bestOf(days: readonly Day[], count: number): FeedWork[] {
  const from = days.some(({ seen }) => !seen) ? days.filter(({ seen }) => !seen) : days
  return from.flatMap(({ known, rest }) => (known.length > 3 ? known : [...known, ...rest])).slice(0, Math.max(0, count))
}

const rankOf = (part: string): number => { const key = dayOf(part); return key === 'seen' ? ORDER.indexOf('undated') * 2 - 0.5 : ORDER.indexOf(key.replace(/ seen$/, '') as Part) * 2 + Number(key.endsWith(' seen')) }
const all = ({ known, rest }: Day): FeedWork[] => [...known, ...rest]
/** The key of the plate behind which the rest of a day waits. */
export const plateOf = (key: string): string => `${key} rest`

/**
 * More has come. `before`: the wall as it stands, and `drawn` what of it was drawn, by the keys of its strips and plates. That stays;
 * everything below it is laid out anew. Where a work turned out to be none for this page, another one takes its place, so that the
 * others keep theirs. `kept`: so many places of the first day were kept free. `scrolls`: the sites were asked how it goes on, so
 * what comes for the last day follows under it, also when all of it was drawn; but not what is named there, which was late before. `late`:
 * known works that would stand among the drawn ones, and wait for the next visit.
 */
export function goOn(before: readonly Day[], fresh: readonly Day[], drawn: ReadonlySet<string>, kept = 0, scrolls: ReadonlySet<string> | null = null): { days: Day[]; late: FeedWork[] } {
  const isDrawn = ({ id }: FeedWork): boolean => drawn.has(id)
  const hasRest = (day: Day): boolean => drawn.has(plateOf(day.key)) || day.rest.some(isDrawn)
  const last = before.findLastIndex((day) => hasRest(day) || day.known.some(isDrawn))
  if (last < 0) return { days: [...fresh], late: [] }
  const now = new Map(fresh.flatMap(all).map((work) => [work.id, work])), anew = new Map(fresh.map((day) => [day.key, day]))
  /** The last one that was begun has rows that nobody saw yet. */
  const isOpen = !hasRest(before[last]) && !isDrawn(before[last].known.at(-1)!)
  const begun = before.slice(0, last + 1).map((day, at): Day => ({ ...day, known: at === last && isOpen ? day.known.filter(isDrawn) : day.known, rest: hasRest(day) ? day.rest : [] }))
  const stay = new Set(begun.flatMap(all).map(({ id }) => id))
  // A picture that changes under one's eyes would be a jump as well.
  const still = (works: readonly FeedWork[], others: readonly FeedWork[] = []): FeedWork[] => {
    const free = others.filter(({ id }) => !stay.has(id))
    return works.flatMap((work) => {
      const next = now.get(work.id), other = next ? undefined : free.shift()
      if (other) stay.add(other.id)
      return next ? [{ ...next, thumbnail: work.thumbnail, art: work.art }] : other ? [other] : []
    })
  }
  const stands = begun.map((day): Day => { const own = anew.get(dayOf(day.key)); return { ...day, known: still(day.known, own?.known), rest: still(day.rest, own?.rest) } })

  const here = new Set(stands.flatMap(all).map(({ id }) => id))
  const take = (works: readonly FeedWork[] = [], most = Infinity): FeedWork[] => {
    const some = works.filter(({ id }) => !here.has(id)).slice(0, most)
    for (const { id } of some) here.add(id)
    return some
  }
  // Once nobody waited any more, what few know took the free places.
  const places = hasRest(before[0]) ? 0 : kept
  // The plate of what few know takes one of the free places, or it would begin a row of its own and push down what stands below.
  const few = places ? (anew.get(stands[0].key)?.rest ?? []).filter(({ id }) => !here.has(id)).length : 0
  if (places) stands[0].known.push(...take(anew.get(stands[0].key)?.known, places - Math.min(1, few)))
  const { key, seen } = stands[last], own = anew.get(dayOf(key))
  if (isOpen) stands[last].known.push(...take(own?.known))
  stands.forEach((day, at) => { if ((at === last && isOpen) || (!at && places)) day.rest = take(anew.get(dayOf(day.key))?.rest) })
  const further: Day | null = scrolls && !isOpen ? { key: nextOf(key), known: take(own?.known.filter(({ id }) => !scrolls.has(id))), rest: take(own?.rest), leads: false, apart: true, ...(seen ? { seen } : {}) } : null
  if (further && all(further).length) stands.push(further)
  const isBelow = (day: Day): boolean => rankOf(day.key) > rankOf(key)
  const below = fresh.filter(isBelow).map((day) => ({ ...day, known: take(day.known), rest: take(day.rest) })).filter((day) => all(day).length)
  return { days: [...stands, ...below], late: fresh.filter((day) => !isBelow(day)).flatMap(({ known }) => known).filter(({ id }) => !here.has(id)) }
}

/**
 * How the page of sites stands. It is made once, when the sites have answered, and then nothing on it moves: what comes later goes
 * below what was seen, or waits for "New works" and the next visit. It is kept while a work is looked at, so coming back lands on
 * the same page.
 */
import { useEffect, useReducer, useState } from 'react'
import type { Feed, FeedSite, FeedWork } from '../../../shared/feed'
import type { Library } from '../../../shared/types'
import { bannerOf } from '../home/key-art'
import type { Room } from '../strips/strip-rows'
import { firstRow } from './first-row'
import { lastRead, type OwnWork, type OwnWorks } from './own-works'
import { AT_FIRST } from './useSitesFeed'
import { beginVisit, noteVisit } from './visit'
import { bestOf, daysOf, frameOf, goOn, inOneRun, type Day, type Frame } from './wall-days'

export interface Stand {
  /** Own works by their pages. They keep their place for this visit, whatever becomes of them meanwhile. */
  fresh: string[]
  more: string[]
  going: string[]
  /** Their wide pictures as they were: one that comes later would change the picture under one's eyes. */
  art: Map<string, string | null>
  /** Nothing stands before the red line, so there is none. */
  quiet: boolean
  /** Since when something is new for the reader: the last visit, or a chapter from before it that still waits. Null = nothing is. */
  begins: number | null
  /** Places for the best known works of the last days beside them, and the works once they are here. */
  places: number
  best: FeedWork[]
  /** Null while the sites are being asked. */
  frame: Frame | null
  /** Nothing goes behind a plate (see frameOf). It stays so while the page stands, however much becomes known of its works. */
  whole: boolean
  /** The works were here in its first frame: nothing has to be kept free for them. */
  atOnce: boolean
  days: Day[]
  /** Strips and plates that were drawn, by their keys. */
  drawn: Set<string>
  /** Free places at the end of the first day that are kept for sites that are still answering. */
  free: number
  /** Known works that wait for the next visit, and which ones ever did. */
  late: number
  waits: Set<string>
  /** Sites were still being asked for their newest works the last time: what comes from them is late, and not the next page of the wall. */
  awaits: boolean
  /** What the wall was laid out from last. */
  from: readonly FeedWork[] | null
  /** As many works are asked for, and so far back. */
  count: number
  until?: number
  /** The plate that is open. */
  open: string | null
  /** The sites were asked a few times and nothing came that fills a row: what is here is shown to its end, and going on takes a press. */
  rests: boolean
  /** Days whose last row keeps its free places: its strips are as wide as those above them. */
  gaps: Set<string>
}

/** One opening of the page: when the last visit ended, and how the page stands for every choice that was made. */
interface Visit { since: number | null; stands: Map<string, Stand> }
const visits = new Map<number, Visit>()
const MOST_VISITS = 4
const NOTE_MS = 60_000

/** The page is opened, or shown again with Back: only the first begins anew. */
function open(entry: number, now: number): Visit {
  const old = visits.get(entry)
  if (old) return old
  const visit = { since: beginVisit(now), stands: new Map() }
  visits.set(entry, visit)
  if (visits.size > MOST_VISITS) visits.delete(visits.keys().next().value!)
  return visit
}

const MOVES = ['pointermove', 'keydown', 'wheel'] as const
/** Notes until when somebody was here, for the next visit. A page that is left open at night was not looked at till the morning. */
export function useVisit(entry: number): Visit {
  const [visit] = useState(() => open(entry, Date.now()))
  useEffect(() => {
    let seen = Date.now()
    const move = () => { seen = Date.now() }, note = () => noteVisit(seen)
    const timer = window.setInterval(note, NOTE_MS)
    for (const name of MOVES) window.addEventListener(name, move, { passive: true })
    window.addEventListener('pagehide', note)
    return () => { window.clearInterval(timer); for (const name of MOVES) window.removeEventListener(name, move); window.removeEventListener('pagehide', note); note() }
  }, [])
  return visit
}

/** Since when these are new: the last visit, or a chapter from before it that still waits. Null = there are none. */
const sinceWhen = (fresh: readonly OwnWork[], since: number | null): number | null => (fresh.length ? Math.min(since ?? Infinity, ...fresh.map(({ news }) => news!.time)) : null)

const HOUR = 3_600_000
/** A list that is older than this does not count as the newest: the page waits a moment for its site. */
const STALE_MS = 3 * HOUR
/** The page waits so long for nearly all sites, for most, and for any. */
const WAITS_MS = [1800, 4500, 9000]

/** Has the page of this choice waited long enough? 0 to 3 of its steps are over. */
function usePatience(key: string): number {
  const [state, step] = useReducer((old: { key: string; over: number }, next: { key: string; over: number }) => (next.key === old.key && next.over <= old.over ? old : next), { key, over: 0 })
  useEffect(() => {
    step({ key, over: 0 })
    const timers = WAITS_MS.map((ms, i) => window.setTimeout(() => step({ key, over: i + 1 }), ms))
    return () => { for (const timer of timers) window.clearTimeout(timer) }
  }, [key])
  return state.key === key ? state.over : 0
}
export const waitsFor = ({ state, at = 0 }: FeedSite, now: number): boolean => state === 'asking' && now - at > STALE_MS

export interface WallAsk {
  key: string
  feed: Feed | null
  own: OwnWorks
  /** Own works that go with what is chosen. */
  fits(own: OwnWork): boolean
  library: Library
  room: Room
  /** Nothing goes behind a plate (see frameOf). */
  whole: boolean
  popular: boolean
  offline: boolean
}
export interface Wall extends Stand {
  /** The same page, to note on it what was drawn. */
  stand: Stand
  /** The works are here. Until then their places are drawn. */
  ready: boolean
  /** Sites are still answering. */
  waiting: boolean
  since: number | null
  /** A work of the reader's own has something new that is not on the page. */
  ownLate: boolean
}

/** The page of this choice as it stands now. */
export function useWall(visit: Visit, { key, feed, own, fits, library, room, whole, popular, offline }: WallAsk): Wall {
  const over = usePatience(key), now = Date.now()
  let stand = visit.stands.get(key)
  const isNew = !stand
  if (!stand) {
    const fresh = own.fresh.filter(fits), going = own.going.filter(fits), quiet = !own.fresh.length || (offline && !fresh.length)
    const row = firstRow(fresh.map(({ url }) => url), going.map(({ url }) => url), room, { quiet, best: !offline })
    stand = {
      fresh: row.fresh, more: row.more, going: row.going, art: new Map([...fresh, ...going].map(({ url, series }) => [url, bannerOf(series)])), quiet, begins: sinceWhen(own.fresh, visit.since), places: row.best, best: [],
      frame: null, whole: false, atOnce: false, days: [], drawn: new Set(), free: 0, late: 0, waits: new Set(), awaits: false, from: null, count: AT_FIRST, open: null, rests: false, gaps: new Set()
    }
    visit.stands.set(key, stand)
  }

  const waited = feed?.sites.filter((site) => waitsFor(site, now)).length ?? 0, waiting = waited > 0 && over < WAITS_MS.length && !offline
  const share = waited / Math.max(1, feed?.sites.length ?? 1)
  const isHere = !!feed && (!waiting || (feed.works.length > 0 && ((over > 0 && share <= 1 / 3) || (over > 1 && share < 1))))
  if (feed && (stand.frame ? stand.from !== feed.works : isHere)) {
    lay(stand, feed.works, { visit, library, whole, popular, now })
    if (isNew) stand.atOnce = true
  }
  stand.awaits = waited > 0
  const { fresh, more, going } = stand, here = new Set([...fresh, ...more, ...going])
  // A chapter that comes for a work in the row is said there at once. The title does not go on that nothing is new.
  const begins = stand.begins ?? sinceWhen(own.fresh.filter(({ url }) => going.includes(url)), visit.since)
  return { ...stand, stand, begins, ready: !!stand.frame, waiting, since: visit.since ?? lastRead(library), ownLate: own.fresh.some((one) => fits(one) && !here.has(one.url)) }
}

/** Lays out the wall, the first time or because more has come. */
function lay(stand: Stand, works: readonly FeedWork[], { visit, library, whole, popular, now }: { visit: Visit; library: Library; whole: boolean; popular: boolean; now: number }): void {
  const own = new Set([...stand.fresh, ...stand.more, ...stand.going]), series = new Set(library.series.flatMap(({ id, web }) => (web && own.has(web.url) ? [id] : [])))
  const isOwn = (work: FeedWork): boolean => (!!work.seriesId && series.has(work.seriesId)) || work.places.some(({ url }) => own.has(url))
  if (!stand.frame) stand.whole = whole
  const others = works.filter((work) => !isOwn(work)), inDays = (frame: Frame, list: readonly FeedWork[]): Day[] => (popular ? inOneRun(list) : daysOf(list, frame, stand.whole))
  stand.from = works
  if (!stand.frame) {
    const frame = (stand.frame = frameOf(others, now, visit.since, whole))
    stand.best = bestOf(inDays(frame, others), stand.places)
    const taken = new Set(stand.best.map(({ id }) => id))
    stand.days = inDays(frame, others.filter(({ id }) => !taken.has(id)))
    return
  }
  const { frame, drawn } = stand, here = new Map(works.map((work) => [work.id, work])), first = new Set(stand.best.map(({ id }) => id))
  const spare = bestOf(inDays(frame, others.filter(({ id }) => !first.has(id) && !drawn.has(id))), stand.places)
  stand.best = stand.best.flatMap((work) => { const next = here.get(work.id); return next ? [{ ...next, thumbnail: work.thumbnail, art: work.art }] : spare.splice(0, 1) })
  const taken = new Set(stand.best.map(({ id }) => id))
  const { days, late } = goOn(stand.days, inDays(frame, others.filter(({ id }) => !taken.has(id))), drawn, stand.free, stand.count > AT_FIRST && !stand.awaits ? stand.waits : null)
  stand.days = days
  // A further page of the sites also brings older works that belong above: they are no news, and stand there at the next visit.
  for (const { id, time = 0 } of late) if (stand.awaits || time > frame.now) stand.waits.add(id)
  stand.late = late.filter(({ id }) => stand.waits.has(id)).length
}


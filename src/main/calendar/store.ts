/**
 * What the calendar has learned, in userData/calendar.json, so that it works without a connection and asks seldom.
 * It can be thrown away at any time: everything in it can be asked for again. What the person chose is not in here.
 */
import { join } from 'node:path'
import type { AnimeText } from '../../shared/anime-stop'
import type { Day } from '../../shared/calendar/days'
import type { IssuePageRead } from '../../shared/calendar/issue-pages'
import { isPageId, type PageId, type PageRead } from '../../shared/calendar/pages'
import type { CalendarWork, ShopFacts, WorkPageRead } from '../../shared/calendar/work'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from '../fs-safe'
import type { Outcome } from './doors'

/** A work as AniList described it. */
export interface StoredWork { work: Omit<CalendarWork, 'updates'>; at: number; usedAt: number }
/** What MangaUpdates said of it. */
export interface StoredUpdates {
  /** Its number there. Null = it has no entry that is surely this work. */
  id: number | null
  magazines: string[]
  resting: boolean
  /** When its entry was read, and when its chapters were. 0 = not yet. */
  entryAt: number
  days: Day[]
  daysAt: number
  triedAt: number
  /** What its entry says of an anime (main/anime/). Null = nothing. Absent = it was read before the app looked for that. */
  anime?: AnimeText | null
}
export interface Stored<Read> {
  /** When it was read well, and what it said then. */
  at: number
  read: Read | null
  triedAt: number
  last: Outcome
}
export type StoredPage = Stored<PageRead>
/** The page of one work. `place`: where it stands on its site, once that is found. */
export interface StoredWorkPage extends Stored<WorkPageRead> { place?: string }
/** Works by AniList's number, in its order. */
export interface StoredList { at: number; ids: number[] }
export interface StoredCalendar {
  version: 1
  famous: StoredList
  /** Works that have not begun yet. */
  coming: StoredList
  /** The most famous works of any state, for the search. */
  known: StoredList
  works: Record<string, StoredWork>
  updates: Record<string, StoredUpdates>
  pages: Partial<Record<PageId, StoredPage>>
  /** The shop's word on a magazine, by its id. */
  shop: Record<string, Stored<ShopFacts>>
  /** The pages of the issues on sale, by the magazine's id. */
  issuePages: Record<string, Stored<IssuePageRead>>
  /** The pages of single works, by AniList's number. */
  workPages: Record<string, StoredWorkPage>
  lookedAt: number | null
}

const empty = (): StoredCalendar => ({ version: 1, famous: { at: 0, ids: [] }, coming: { at: 0, ids: [] }, known: { at: 0, ids: [] }, works: {}, updates: {}, pages: {}, shop: {}, issuePages: {}, workPages: {}, lookedAt: null })
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (raw: unknown): StoredList => {
  const { at, ids } = isObject(raw) ? raw : {}
  return { at: isTime(at) ? at : 0, ids: Array.isArray(ids) ? ids.filter((id): id is number => Number.isSafeInteger(id)) : [] }
}
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
/** Only what has the fields it needs. Written by this app alone, so the values inside are believed. */
const pick = <T>(raw: unknown, isWhole: (value: Record<string, unknown>) => boolean): Record<string, T> =>
  Object.fromEntries(Object.entries(isObject(raw) ? raw : {}).filter(([, value]) => isObject(value) && isWhole(value))) as Record<string, T>

const isStored = ({ at, triedAt, read }: Record<string, unknown>): boolean => isTime(at) && isTime(triedAt) && (read === null || isObject(read))

/** Works that nobody looked at for this long are forgotten. */
const FORGET_MS = 60 * 86_400_000

export class CalendarStore {
  readonly file: string
  private state: StoredCalendar | null = null

  constructor(directory: string, private readonly now: () => number = Date.now) {
    this.file = join(directory, 'calendar.json')
  }

  /** Read when it is needed first: nothing of this is part of the start. */
  get(): StoredCalendar {
    return (this.state ??= this.load())
  }

  private load(): StoredCalendar {
    try {
      const raw: unknown = JSON.parse(readTextWithRetry(this.file))
      if (!isObject(raw) || raw.version !== 1) return empty()
      return {
        version: 1,
        famous: listOf(raw.famous), coming: listOf(raw.coming), known: listOf(raw.known),
        works: pick<StoredWork>(raw.works, ({ work, at }) => isObject(work) && typeof work.title === 'string' && Number.isSafeInteger(work.id) && Array.isArray(work.names) && isTime(at)),
        updates: pick<StoredUpdates>(raw.updates, ({ days, magazines, daysAt, entryAt }) => Array.isArray(days) && Array.isArray(magazines) && isTime(daysAt) && isTime(entryAt)),
        pages: Object.fromEntries(Object.entries(pick<StoredPage>(raw.pages, ({ at, triedAt, read }) => isTime(at) && isTime(triedAt) && (read === null || (isObject(read) && isObject(read.issues) && isObject(read.own))))).filter(([id]) => isPageId(id))),
        shop: pick<Stored<ShopFacts>>(raw.shop, isStored), issuePages: pick<Stored<IssuePageRead>>(raw.issuePages, isStored), workPages: pick<StoredWorkPage>(raw.workPages, isStored),
        lookedAt: isTime(raw.lookedAt) ? raw.lookedAt : null
      }
    } catch (error) {
      if (!isMissingError(error)) console.error('The calendar could not be read; it is asked for again', error)
      return empty()
    }
  }

  save(): void {
    if (!this.state) return
    const { famous, coming, known, works, updates, workPages } = this.state
    const listed = new Set([...famous.ids, ...coming.ids, ...known.ids].map(String))
    // Taken out of the same objects: a question that is on its way writes its answer into them.
    for (const [id, { usedAt }] of Object.entries(works)) if (!listed.has(id) && this.now() - usedAt > FORGET_MS) delete works[id]
    for (const kept of [updates, workPages]) for (const id of Object.keys(kept)) if (!works[id]) delete kept[id]
    try {
      writeTextDurablySync(this.file, JSON.stringify(this.state), { backup: false })
    } catch (error) {
      console.error('The calendar could not be kept', error)
    }
  }
}

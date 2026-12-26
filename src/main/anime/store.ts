/**
 * What was asked about the anime of works, in userData/anime.json, so that each is asked about seldom and all of it is there
 * without a connection. It can be thrown away at any time: everything in it can be asked for again.
 */
import { join } from 'node:path'
import type { Aired, AnimeText } from '../../shared/anime-stop'
import { readKnownWork, type CalendarWork } from '../../shared/calendar/work'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from '../fs-safe'

/** One work. */
export interface StoredAnime {
  /** Its number at MangaUpdates. Null = it has no entry there that is surely this work. */
  entry: number | null
  /** What its entry says of the anime. Null = nothing. */
  text: AnimeText | null
  at: number
  /** What AniList has of its anime, where the text alone does not tell enough, and when it was asked. */
  aired?: Aired & { at: number; missing?: true }
}
export interface StoredAnimes {
  version: 1
  /** By AniList's number. */
  works: Record<string, StoredAnime>
  /** A name alone is not proof. Keep what each page must agree with. */
  names: Record<string, { work: CalendarWork | null; at: number }>
}

const empty = (): StoredAnimes => ({ version: 1, works: {}, names: {} })
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const isNumber = (value: unknown): value is number | null => value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [])
/** Every entry that is whole, read by `read`; the others are left out. */
const pick = <T>(raw: unknown, read: (value: Record<string, unknown>) => T | null): Record<string, T> =>
  Object.fromEntries(Object.entries(isObject(raw) ? raw : {}).flatMap(([key, value]) => { const one = isObject(value) ? read(value) : null; return one ? [[key, one]] : [] }))

function readWork({ entry, text, at, aired }: Record<string, unknown>): StoredAnime | null {
  if (!isNumber(entry) || !isTime(at)) return null
  const said = isObject(text) && typeof text.start === 'string' && typeof text.end === 'string' ? { start: text.start, end: text.end } : null
  const shown = isObject(aired) && isTime(aired.at) ? {
    at: aired.at, series: texts(aired.series), films: texts(aired.films),
    ...(aired.awaited === true ? { awaited: true as const } : {}),
    ...(aired.missing === true ? { missing: true as const } : {})
  } : null
  return { entry, text: said, at, ...(shown ? { aired: shown } : {}) }
}

/** Nobody has opened the work for so long: what was asked is far too old by then. */
const FORGET_MS = 120 * 86_400_000

export class AnimeStore {
  readonly file: string
  private state: StoredAnimes | null = null

  constructor(directory: string, private readonly now: () => number = Date.now) {
    this.file = join(directory, 'anime.json')
  }

  /** Read when it is needed first: nothing of this is part of the start. */
  get(): StoredAnimes {
    return (this.state ??= this.load())
  }

  private load(): StoredAnimes {
    try {
      const raw: unknown = JSON.parse(readTextWithRetry(this.file))
      if (!isObject(raw) || raw.version !== 1) return empty()
      const names = pick(raw.names, ({ work, at }) => {
        const found = readKnownWork(work)
        return isTime(at) && (found || work === null) ? { work: found, at } : null
      })
      return { version: 1, works: pick(raw.works, readWork), names }
    } catch (error) {
      if (!isMissingError(error)) console.error('What is known of anime could not be read; it is asked for again', error)
      return empty()
    }
  }

  save(): void {
    const state = this.get()
    for (const kept of [state.works, state.names]) for (const [key, { at }] of Object.entries(kept)) if (this.now() - at > FORGET_MS) delete kept[key]
    try {
      writeTextDurablySync(this.file, JSON.stringify(state), { backup: false })
    } catch (error) {
      console.error('What is known of anime could not be kept', error)
    }
  }
}

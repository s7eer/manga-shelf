/**
 * What is known of works, found by their names without asking anybody: what each one is, how it is rated, its mark and its
 * readers. Somebody can have a table of them in their data folder (KnownWorks); it is read when it is first needed. Without
 * one the works are learned: AniList is asked for them by name, and its answers are kept (LearnedWorks).
 */
import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import type { WorkKind } from '../../shared/kinds'
import { nameKey } from '../../shared/title-key'
import { isMissingError } from '../fs-safe'
import { MARK_FROM, MARK_STEP, NAME_BYTES, NUMBER_OF_OTHERS, READER_STEP, WORK_BYTES } from './known-format'
import { plainName } from './names'

export type Rating = 'safe' | 'suggestive' | 'erotica' | 'pornographic'

export interface KnownWork {
  /** The same in every version of the table. */
  number: number
  /** AniList's number, where the work has one. */
  aniList: number | null
  /** "comic" = from none of the three countries. */
  kind: Exclude<WorkKind, 'novel'>
  rating: Rating
  /** From 1 to 10. */
  mark: number
  readers: number
  /** As so many readers it counts among the popular works. */
  weight: number
  gore: boolean
  /** Romance, a harem, or love among girls or boys. */
  love: boolean
  /** A harem, children, or a family. */
  harem: boolean
}

export interface Match {
  work: KnownWork
  /** Works that go by the same name, this one first. */
  all: KnownWork[]
}

const KINDS = ['manga', 'manhwa', 'manhua', 'comic'] as const
const RATINGS = ['safe', 'suggestive', 'erotica'] as const
/** With a name of so many letters it is the same work, though one calls it a manhwa and the other a manhua: the two are often mixed up. */
const LONG_NAME = 16
/** Do these two kinds tell two works of one name apart? A webtoon written in English is a comic here, and anything elsewhere. */
export const isOtherKind = (a: WorkKind, b: WorkKind, key: string): boolean =>
  a !== b && a !== 'comic' && b !== 'comic' && !(key.length >= LONG_NAME && a !== 'manga' && b !== 'manga')
const HASH_BYTES = NAME_BYTES - 2
/** Shorter names belong to too many works. */
const SHORTEST = 3
/** The table counts the readers of one site, which has lost many works from Korea and China, and their readers with them. */
const LOST = 4

/** What a work is looked up by: its title, that name without what sites add, then its other names in the same way. */
export const lookupKeys = (title: string, others: readonly string[] = []): string[] =>
  [...new Set([title, ...others].flatMap((name) => [name, plainName(name)]).map(nameKey))].filter((key) => key.length >= SHORTEST)

export abstract class WorksTable {
  /** Goes up when it has learned something: what was not known before may be known now. */
  version = 0
  /** The works that go by this very name (nameKey), the best known first. */
  protected abstract withKey(key: string): readonly KnownWork[]

  named(name: string): readonly KnownWork[] {
    const key = nameKey(name)
    return key.length < SHORTEST ? [] : this.withKey(key)
  }

  /**
   * The work a site means, by the first of these names that is known. `kind`: what the site calls it. Another kind is
   * another work (see `isOtherKind`).
   */
  findByKeys(keys: readonly string[], kind?: WorkKind): Match | null {
    if (kind === 'novel') return null
    for (const key of keys) {
      const named = this.withKey(key).filter((work) => !kind || !isOtherKind(work.kind, kind, key))
      // The very kind goes before one that is only not told apart from it.
      const [work] = named.filter((one) => one.kind === kind).concat(named)
      if (work) return { work, all: named }
    }
    return null
  }

  find(title: string, others: readonly string[] = [], kind?: WorkKind): Match | null {
    return this.findByKeys(lookupKeys(title, others), kind)
  }
}

export class KnownWorks extends WorksTable {
  private readonly works: Buffer
  private readonly names: Buffer
  private readonly count: number

  constructor(packed: { works: string; names: string }) {
    super()
    this.works = Buffer.from(packed.works, 'base64')
    this.names = Buffer.from(packed.names, 'base64')
    this.count = Math.floor(this.names.length / NAME_BYTES)
  }

  private work(at: number): KnownWork {
    const from = at * WORK_BYTES
    const word = this.works[from]
    const number = this.works.readUInt32BE(from + 3)
    const flags = word >> 4, kind = KINDS[word & 3], readers = Math.round(10 ** (this.works[from + 2] / READER_STEP))
    return {
      number, aniList: number < NUMBER_OF_OTHERS ? number : null, kind, rating: RATINGS[(word >> 2) & 3] ?? 'erotica',
      mark: MARK_FROM + this.works[from + 1] / MARK_STEP, readers, weight: readers * (kind === 'manhwa' || kind === 'manhua' ? LOST : 1),
      gore: (flags & 1) > 0, love: (flags & 2) > 0, harem: (flags & 4) > 0
    }
  }

  protected withKey(key: string): KnownWork[] {
    const hash = createHash('sha256').update(key).digest().subarray(0, HASH_BYTES)
    let [low, high] = [0, this.count]
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.names.compare(hash, 0, HASH_BYTES, middle * NAME_BYTES, middle * NAME_BYTES + HASH_BYTES) < 0) low = middle + 1
      else high = middle
    }
    const found: KnownWork[] = []
    for (let at = low; at < this.count; at++) {
      const from = at * NAME_BYTES
      if (this.names.compare(hash, 0, HASH_BYTES, from, from + HASH_BYTES) !== 0) break
      const place = this.names.readUInt16BE(from + HASH_BYTES)
      if ((place + 1) * WORK_BYTES <= this.works.length) found.push(this.work(place))
    }
    return found
  }
}

/** A work as AniList told it, kept with the keys of all its names. */
export interface LearnedWork extends Pick<KnownWork, 'number' | 'kind' | 'mark' | 'readers' | 'love' | 'harem'> {
  names: string[]
  adult: boolean
  ecchi: boolean
}

export class LearnedWorks extends WorksTable {
  private readonly works = new Map<number, KnownWork>()
  private readonly byKey = new Map<string, KnownWork[]>()
  private readonly adult = new Set<number>()

  constructor(works: Iterable<LearnedWork> = []) {
    super()
    this.learn(works)
  }

  learn(works: Iterable<LearnedWork>): void {
    for (const { number, kind, mark, readers, love, harem, names, adult, ecchi } of works) {
      // It was told under another of its names already.
      const work = this.works.get(number) ?? { number, aniList: number, kind, rating: adult || ecchi ? 'suggestive' as const : 'safe' as const, mark, readers, weight: readers, gore: false, love, harem }
      this.works.set(number, work)
      if (adult) this.adult.add(number)
      // A name alone never condemns a work: a harmless one that bears it comes first.
      const rank = (one: KnownWork): number => (this.adult.has(one.number) ? 0 : 1)
      for (const key of names) {
        const same = this.byKey.get(key) ?? []
        if (!same.includes(work)) this.byKey.set(key, [...same, work].sort((a, b) => rank(b) - rank(a) || b.readers - a.readers))
      }
    }
    this.version++
  }

  protected withKey(key: string): readonly KnownWork[] {
    return this.byKey.get(key) ?? []
  }
}

/** Is this the text of such a table? */
export const isTable = (raw: unknown): raw is { works: string; names: string } => {
  const { works, names } = (raw ?? {}) as Record<string, unknown>
  return typeof works === 'string' && typeof names === 'string' && works.length > 0 && names.length > 0
}

/** The table in this data folder. Null when there is none, or none that can be read. */
export async function tableIn(directory: string): Promise<KnownWorks | null> {
  try {
    const raw: unknown = JSON.parse(await fsp.readFile(join(directory, 'known-works.json'), 'utf8'))
    if (isTable(raw)) return new KnownWorks(raw)
    throw new Error('It has no works in it')
  } catch (error) {
    if (!isMissingError(error)) console.error('The table of known works could not be read', error)
    return null
  }
}

/** The same for everybody who asks. It is large, so it is read once, when it is first needed. One that was not there yet is looked for again: it can come with a backup. */
export function tableOf(directory: string): () => Promise<KnownWorks | null> {
  let table: Promise<KnownWorks | null> | undefined
  return () => (table ??= tableIn(directory).then((found) => { if (!found) table = undefined; return found }))
}

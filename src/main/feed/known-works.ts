/**
 * its mark and its readers. data/known-works.json holds them (scripts/build-known-works.mjs), read when it is first needed.
 */
import { createHash } from 'node:crypto'
import type { WorkKind } from '../../shared/kinds'
import { nameKey } from '../../shared/title-key'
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

export class KnownWorks {
  private readonly works: Buffer
  private readonly names: Buffer
  private readonly count: number

  constructor(packed: { works: string; names: string }) {
    this.works = Buffer.from(packed.works, 'base64')
    this.names = Buffer.from(packed.names, 'base64')
    this.count = Math.floor(this.names.length / NAME_BYTES)
  }

  private work(at: number): KnownWork {
    const from = at * WORK_BYTES
    const word = this.works[from]
    const number = this.works.readUInt32BE(from + 3)
    const flags = word >> 4
    return {
      number, aniList: number < NUMBER_OF_OTHERS ? number : null, kind: KINDS[word & 3], rating: RATINGS[(word >> 2) & 3] ?? 'erotica',
      mark: MARK_FROM + this.works[from + 1] / MARK_STEP, readers: Math.round(10 ** (this.works[from + 2] / READER_STEP)),
      gore: (flags & 1) > 0, love: (flags & 2) > 0, harem: (flags & 4) > 0
    }
  }

  /** The works that go by this very name, the most followed first. */
  named(name: string): KnownWork[] {
    const key = nameKey(name)
    if (key.length < SHORTEST) return []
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
      found.push(this.work(this.names.readUInt16BE(from + HASH_BYTES)))
    }
    return found
  }

  /**
   * The work a site means: by its name, by that name without what sites add, then by the other names in the same way. `kind`:
   * what the site calls it. Another kind is another work (see `isOtherKind`).
   */
  find(title: string, others: readonly string[] = [], kind?: WorkKind): Match | null {
    if (kind === 'novel') return null
    for (const name of [title, ...others].flatMap((one) => [...new Set([one, plainName(one)])])) {
      const named = this.named(name).filter((work) => !kind || !isOtherKind(work.kind, kind, nameKey(name)))
      // The very kind goes before one that is only not told apart from it.
      const [work] = named.filter((one) => one.kind === kind).concat(named)
      if (work) return { work, all: named }
    }
    return null
  }
}

let table: Promise<KnownWorks> | undefined
/** The table of this version. It is a file of its own beside the program, so that the start does not read it. */
export const knownWorks = (): Promise<KnownWorks> => (table ??= import('../data/known-works.json').then((packed) => new KnownWorks(packed.default)))

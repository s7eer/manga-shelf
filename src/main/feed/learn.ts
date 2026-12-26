/**
 * What only AniList and MangaUpdates know of the works on the page. Both are asked seldom, and the answers are kept: AniList
 * by number, fifty works in one question; MangaUpdates by name, one work after the other, only for what nobody else knows and
 * only while somebody looks at the page. Nothing goes out but numbers and names from the lists of the sites.
 */
import type { AniListClient } from '../anilist'
import type { PoliteAsker } from '../calendar/asker'
import { workKey } from '../../shared/title-key'
import type { Asked, Judged } from './arrange'
import { AT_ONCE, askAniList } from './ask-anilist'
import { askUpdates } from './ask-updates'
import type { StoredFeed } from './store'

export interface LearnOptions {
  aniList?: Pick<AniListClient, 'query'>
  asker?: Pick<PoliteAsker, 'ask'>
  /** "Look up new series online" is on. */
  allowed?: () => boolean
  now: () => number
  stored: StoredFeed
  /** The works on the page that nobody knows, in their order. Empty when nobody looks at it any more. */
  unknown: () => readonly Judged[]
  /** Works that are not shown before AniList has said what it knows. */
  doubted: () => readonly Judged[]
  /** Something is known now that was not before. */
  learnt: (from: 'aniList' | 'updates') => void
}

const DAY = 86_400_000
/** So many works AniList is asked about in one go, a minute before the next, and about each of them once a week. */
const MOST_WORKS = 150
const NEXT_GO_MS = 60_000
const ANILIST_KEEPS = 7 * DAY
/** MangaUpdates: a question every two seconds, sixty a day. */
const UPDATES_GAP_MS = 2000
const UPDATES_A_DAY = 60
const FOUND_KEEPS = 30 * DAY
const NOT_FOUND_KEEPS = 7 * DAY
/** After a failure neither is asked for this long. */
const REST_MS = 10 * 60_000

const titleKey = (title: string): string => workKey(title).slice(0, 200)
/** Is an answer from then still good? One from a time that is still to come was noted while the clock was wrong. */
const isGood = (at: number, now: number, keeps: number): boolean => at <= now && now - at < keeps

export class Learner implements Asked {
  private closed = false
  private readonly busy = { aniList: false, updates: false }
  private readonly rests = { aniList: 0, updates: 0 }
  /** AniList did not answer the last time: nothing waits for it. */
  private failed = false

  constructor(private readonly options: LearnOptions) {}

  aniList(number: number): StoredFeed['aniList'][string] | null {
    return this.options.stored.aniList[number] ?? null
  }

  waitsFor(number: number): boolean {
    const { aniList: client, allowed, stored } = this.options
    return !!client && !this.failed && allowed?.() !== false && !stored.aniList[number]
  }

  updates(title: string): StoredFeed['updates'][string]['found'] {
    return this.options.stored.updates[titleKey(title)]?.found ?? null
  }

  /** Ask about what is due. `works`: what stands on the page, the first first. */
  look(works: Iterable<Judged>): void {
    if (this.closed || this.options.allowed?.() === false) return
    void this.askAniList(works)
    void this.askUpdates()
  }

  close(): void { this.closed = true }

  /** The connection may be back: who did not answer can be asked again. */
  wake(): void {
    if (this.failed) this.rests.aniList = 0
    this.failed = false
    this.rests.updates = 0
  }

  /** Until when is noted by the clock: set back, it would last for days. */
  private isResting(who: 'aniList' | 'updates'): boolean {
    const left = this.rests[who] - this.options.now()
    return left > 0 && left <= REST_MS
  }

  private async askAniList(works: Iterable<Judged>): Promise<void> {
    const { aniList: client, stored: { aniList }, now, doubted, learnt } = this.options
    if (!client || this.busy.aniList || this.isResting('aniList')) return
    const due = new Set<number>()
    for (const { work } of [...doubted(), ...works]) {
      const number = work.known?.aniList
      if (number && !isGood(aniList[number]?.at ?? 0, now(), ANILIST_KEEPS)) due.add(number)
      if (due.size >= MOST_WORKS) break
    }
    if (!due.size) return
    this.busy.aniList = true
    try {
      for (let from = 0; from < due.size && !this.closed; from += AT_ONCE) {
        for (const [number, facts] of await askAniList(client, [...due].slice(from, from + AT_ONCE))) aniList[number] = { ...facts, at: now() }
        learnt('aniList')
      }
      this.rests.aniList = now() + NEXT_GO_MS
      this.failed = false
    } catch {
      this.rests.aniList = now() + REST_MS
      this.failed = true
      learnt('aniList')
    } finally {
      this.busy.aniList = false
    }
  }

  private async askUpdates(): Promise<void> {
    const { asker, stored: { updates, asked }, now, unknown, learnt } = this.options
    if (!asker || this.busy.updates) return
    this.busy.updates = true
    const isDue = ({ work }: Judged): boolean => {
      const kept = updates[titleKey(work.entries[0].item.title)]
      return !kept || !isGood(kept.at, now(), kept.found ? FOUND_KEEPS : NOT_FOUND_KEEPS)
    }
    try {
      while (!this.closed && !this.isResting('updates')) {
        const day = new Date(now()).toISOString().slice(0, 10)
        if (asked.day !== day) Object.assign(asked, { day, count: 0 })
        const next = asked.count < UPDATES_A_DAY && unknown().find(isDue)
        if (!next) return
        asked.count++
        const { item, kind } = next.work.entries[0]
        updates[titleKey(item.title)] = { found: await askUpdates(asker, item.title, kind), at: now() }
        learnt('updates')
        await new Promise((done) => { setTimeout(done, UPDATES_GAP_MS).unref?.() })
      }
    } catch {
      this.rests.updates = now() + REST_MS
    } finally {
      this.busy.updates = false
    }
  }
}

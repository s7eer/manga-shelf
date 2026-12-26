/**
 * Downloads that wait for their site. A lost connection, a site that is down and one that asks for a pause are no
 * failure of a chapter: the site is left in peace for a while, longer each time, and what waits for it goes on by
 * itself. So a work that was left to download over night is there in the morning.
 *
 * Whether a site is silent or only one page of it hangs, nobody but another chapter can tell. So a different one is
 * asked for each time, and a chapter that breaks off again and again while others get through is at fault itself.
 */
import type { LookupErrorCode } from '../shared/online'
import type { SourceId } from '../shared/sources'

/** What a site is waited for: any answer at all, or the end of the pause it asked for. */
export type WaitsFor = 'answer' | 'pause'

/** Nobody answered, or the site asked for a pause: that says nothing about the chapter. Null for every other error. */
export const waitsFor = (code: LookupErrorCode | undefined): WaitsFor | null =>
  (code === 'offline' || code === 'timeout' || code === 'down' ? 'answer' : code === 'rate-limited' ? 'pause' : null)

/** A silent site is asked again after this long, then after twice as long, and so on up to eight times (two minutes). */
const FIRST_MS = 15_000
const LONGEST = 8
/** One that said "too many requests" is left in peace this many times longer. */
const PAUSE = 4
/** So often may a chapter break off while others get through. A bad line can hit the same one twice; a site that refuses a page once more means that page. */
const MOST: Record<WaitsFor, number> = { answer: 3, pause: 1 }

interface Rest {
  why: WaitsFor
  times: number
  /** Null while the site is tried again. */
  timer: NodeJS.Timeout | null
}

export class SiteRests {
  private readonly rests = new Map<SourceId, Rest>()
  /** How many chapters each site gave so far. */
  private readonly answers = new Map<SourceId, number>()
  /** Chapters that broke off: how many their site had given then, and how often it happened with others getting through in between. */
  private readonly brokeOff = new WeakMap<object, { given: number; times: number }>()

  constructor(private readonly goOn: () => void, private readonly firstMs = FIRST_MS) {}

  private given(sourceId: SourceId): number {
    return this.answers.get(sourceId) ?? 0
  }

  /** The site gave a chapter: it is there. */
  answered(sourceId: SourceId): void {
    this.answers.set(sourceId, this.given(sourceId) + 1)
    this.end(sourceId)
  }

  /** A chapter broke off. May it wait and be tried again, or is it the chapter itself? */
  mayWait(chapter: { sourceId: SourceId }, why: WaitsFor): boolean {
    const given = this.given(chapter.sourceId)
    const before = this.brokeOff.get(chapter)
    const times = (before?.times ?? 0) + (before?.given === given ? 0 : 1)
    this.brokeOff.set(chapter, { given, times })
    return times <= MOST[why]
  }

  /** Leave a site in peace for a while. */
  begin(sourceId: SourceId, why: WaitsFor): void {
    const times = this.end(sourceId) + 1
    const ms = this.firstMs * Math.min(2 ** (times - 1), LONGEST) * (why === 'pause' ? PAUSE : 1)
    const rest: Rest = { why, times, timer: setTimeout(() => { rest.timer = null; this.goOn() }, ms) }
    rest.timer?.unref?.()
    this.rests.set(sourceId, rest)
  }

  /** The rest is over: the site answered, or somebody wants a chapter now. Answers how many there were in a row. */
  end(sourceId: SourceId): number {
    const rest = this.rests.get(sourceId)
    clearTimeout(rest?.timer ?? undefined)
    this.rests.delete(sourceId)
    return rest?.times ?? 0
  }

  /** What the chapters of this site wait for, if it is not only for their turn. */
  why(sourceId: SourceId): WaitsFor | undefined {
    return this.rests.get(sourceId)?.why
  }

  /** The next chapter to try: none of a site that rests, and one that broke off in this silence only when there is no other. */
  next<Chapter extends { sourceId: SourceId }>(waiting: Chapter[]): Chapter | undefined {
    const free = waiting.filter((chapter) => !this.rests.get(chapter.sourceId)?.timer)
    return free.find((chapter) => this.brokeOff.get(chapter)?.given !== this.given(chapter.sourceId)) ?? free[0]
  }

  stop(): void {
    for (const sourceId of [...this.rests.keys()]) this.end(sourceId)
  }
}

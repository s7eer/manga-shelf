/**
 * How fast this person reads, in words a minute, learned from their reading. A
 * window full of text is read in a minute or so and then moved on in one go, so
 * single movements say nothing: words and time are gathered until there is
 * enough of both.
 */

/** Before anything is known: usual speeds of silent reading. Arabic is read more slowly than English. */
export const USUAL_PACE = { rtl: 160, ltr: 220 } as const

const ENOUGH_MS = 60_000
/** Longer than this without moving, and the person was away. */
const AWAY_MS = 4 * 60_000
/** Slower or faster than this is not reading. */
const SLOWEST = 40
const FASTEST = 900
/** What a new measure counts against what is known. */
const WEIGHT = 0.3

export class Pace {
  private words = 0
  private ms = 0
  private last: number | null = null

  constructor(private known: number, private readonly learned: (wordsPerMinute: number) => void = () => {}) {}

  get wordsPerMinute(): number { return this.known }

  /** The person moved on by this many words (or back: less than 0). `now` in ms. */
  moved(words: number, now: number): void {
    const before = this.last
    this.last = now
    if (before === null || now - before > AWAY_MS || words < 0) { this.forget(); this.last = now; return }
    this.words += words
    this.ms += now - before
    if (this.ms < ENOUGH_MS) return
    const pace = this.words / (this.ms / 60_000)
    this.words = 0
    this.ms = 0
    if (pace < SLOWEST || pace > FASTEST) return
    this.known = Math.round(this.known * (1 - WEIGHT) + pace * WEIGHT)
    this.learned(this.known)
  }

  /** A jump to another place, or the window was left: what was gathered says nothing. */
  forget(): void {
    this.words = 0
    this.ms = 0
    this.last = null
  }
}

/** "6 min left", "1 h 5 min left", "less than a minute left". */
export function timeLeft(words: number, wordsPerMinute: number): string {
  const minutes = Math.round(words / Math.max(1, wordsPerMinute))
  if (minutes < 1) return 'less than a minute left'
  if (minutes < 60) return `${minutes} min left`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''} left`
}

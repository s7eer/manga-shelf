/**
 * How often to say "3 new chapters in …". A downloader that writes a chapter every
 * few seconds must not bring a message for each: the first few are told at once,
 * after that they are gathered and told together, once a minute.
 */
const AT_ONCE = 3
const WINDOW_MS = 60_000

export class ArrivalNotes {
  private readonly told = new Map<string, number[]>()
  private readonly waiting = new Map<string, number>()

  /** Chapters arrived in `series`. Answers how many to tell now, or how long to wait before asking `due`. */
  arrived(series: string, count: number, now: number): { tell: number } | { wait: number } {
    const recent = (this.told.get(series) ?? []).filter((at) => now - at < WINDOW_MS)
    const total = (this.waiting.get(series) ?? 0) + count
    if (recent.length < AT_ONCE) {
      this.told.set(series, [...recent, now])
      this.waiting.delete(series)
      return { tell: total }
    }
    this.waiting.set(series, total)
    return { wait: Math.max(0, recent[recent.length - 1] + WINDOW_MS - now) }
  }

  /** The gathered chapters of a series, once their wait is over (0 = told in the meantime). */
  due(series: string, now: number): number {
    const total = this.waiting.get(series) ?? 0
    if (!total) return 0
    this.waiting.delete(series)
    this.told.set(series, [now])
    return total
  }
}

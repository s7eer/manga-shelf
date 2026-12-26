/**
 * Gathers what comes in a row: a folder with forty works would otherwise bring forty notices, one after the other, over
 * the page somebody is reading. Told once nothing has come for a moment, and now and then while it goes on.
 */
export class Gather<T> {
  private items: T[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private first = 0

  constructor(private readonly tell: (items: T[]) => void, private readonly quietMs = 1200, private readonly mostMs = 15_000) {}

  add(item: T): void {
    if (this.items.length) clearTimeout(this.timer)
    else this.first = Date.now()
    this.items.push(item)
    this.timer = setTimeout(() => this.now(), Math.max(0, Math.min(this.quietMs, this.first + this.mostMs - Date.now())))
  }

  /** What has come and was not told of yet. */
  get pending(): readonly T[] { return this.items }

  /** Tells what has come so far, without waiting for more. */
  now(): void {
    clearTimeout(this.timer)
    const items = this.items
    this.items = []
    if (items.length) this.tell(items)
  }
}

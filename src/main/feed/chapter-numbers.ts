/** Only visible cards can start a lookup. The lists themselves stay as their sites gave them. */
import { readChapterName } from '../../shared/chapter-name'
import type { LookupErrorCode } from '../../shared/online'
import type { SourceId, SourceMangaDetails, SourceMangaSummary } from '../../shared/sources'
import { hasUncertainLock } from '../sources/structure'
import { classifyError } from '../lookup'
import type { NumberRules } from './number-rules'
import type { NumberStore } from './number-store'

const DWELL = 1500, GAP = 2500, WEEK = 7 * 86_400_000, DAILY = 60
const LONGEST_MS = 60 * 60_000
const STOP = new Set<LookupErrorCode>(['human-check', 'refused', 'rate-limited', 'moved', 'closed', 'unauthorized'])

interface Options {
  store: NumberStore
  rules?: NumberRules
  eligible?(site: SourceId, url: string): boolean
  mayAsk(site: SourceId, url: string): boolean
  /** Where the page of this work is asked for. */
  place?(site: SourceId, url: string): string
  ask(site: SourceId, url: string, signal: AbortSignal): Promise<number | null>
  tell(url: string, number: string): void
}

export function openNumber(work: SourceMangaDetails): number | null {
  for (const chapter of work.chapters) {
    if (chapter.locked || hasUncertainLock(chapter)) continue
    const number = chapter.number ?? readChapterName(chapter.title).number
    if (number !== null) return number
  }
  return null
}

export class ChapterNumbers {
  private readonly listed = new Map<string, SourceId>()
  private visible = new Map<string, number>()
  private readonly running = new Map<SourceId, AbortController>()
  private timer?: NodeJS.Timeout
  private closed = false
  private paused = false

  constructor(private readonly options: Options) {}

  /** A cached list can identify a work, but cannot renew its number. */
  list(items: readonly SourceMangaSummary[], fresh = true): void {
    for (const { sourceId, url, latestChapter } of items) {
      if (url.length > 1000 || !/^https?:\/\//i.test(url)) continue
      this.listed.delete(url)
      this.listed.set(url, sourceId)
      if (this.listed.size > 30_000) this.listed.delete(this.listed.keys().next().value!)
      if (fresh && latestChapter) this.learn(url, readChapterName(latestChapter).number)
    }
  }

  learn(url: string, number: number | null): void {
    if (this.closed || number === null || !Number.isFinite(number) || url.length > 1000) return
    const before = this.options.store.get(url)?.number
    this.options.store.keep(url, number)
    if (before !== number && this.visible.has(url)) this.options.tell(url, String(number))
  }

  trouble(site: SourceId, code: LookupErrorCode): void {
    if (this.closed || !STOP.has(code)) return
    this.options.store.today(site).failures = 2
    this.options.store.changed()
  }

  show(urls: readonly string[]): void {
    const next = new Map<string, number>()
    for (const url of urls) {
      if (!this.listed.has(url)) continue
      next.set(url, this.visible.get(url) ?? Date.now())
      const kept = this.options.store.get(url)
      if (kept && !this.visible.has(url)) this.options.tell(url, String(kept.number))
    }
    this.visible = next
    this.look()
  }

  /** A hidden window does not count towards the time a work has been in view. */
  pause(value: boolean): void {
    if (this.paused === value) return
    this.paused = value
    if (value) {
      for (const control of this.running.values()) control.abort()
    } else {
      for (const url of this.visible.keys()) this.visible.set(url, Date.now())
    }
    this.look()
  }

  /** Somebody waits for this site: a question about a number is called off and put again later. */
  makeWay(site: SourceId): void {
    this.running.get(site)?.abort()
  }

  private look(): void {
    clearTimeout(this.timer)
    if (this.closed || this.paused) return
    const { store, mayAsk, rules, eligible, place } = this.options
    const now = Date.now()
    let wait = Infinity
    const checked = new Set<SourceId>()
    for (const [url, since] of this.visible) {
      const site = this.listed.get(url)
      if (!site || this.running.has(site) || checked.has(site)) continue
      const at = store.get(url)?.at
      if (at !== undefined && now >= at && now - at < WEEK) continue
      const today = store.today(site)
      if (today.failures >= 2 || today.asked.length >= DAILY || today.asked.includes(url)) continue
      const due = Math.max(since + DWELL, today.last + GAP)
      if (due > now) { wait = Math.min(wait, due - now); continue }
      if (eligible && !eligible(site, url)) continue
      if (!mayAsk(site, url)) { checked.add(site); wait = Math.min(wait, 1000); continue }
      const control = new AbortController()
      const allowed = rules?.check(place?.(site, url) ?? url, control.signal) ?? true
      if (!allowed) continue
      checked.add(site)
      this.running.set(site, control)
      if (allowed !== true) {
        void allowed.catch((error) => this.trouble(site, classifyError(error))).finally(() => {
          this.running.delete(site)
          this.look()
        })
        continue
      }
      today.asked.push(url)
      today.last = now
      store.changed()
      void this.read(site, url, control.signal)
    }
    if (Number.isFinite(wait)) {
      this.timer = setTimeout(() => this.look(), Math.max(1, Math.min(wait, LONGEST_MS)))
      this.timer.unref?.()
    }
  }

  private async read(site: SourceId, url: string, signal: AbortSignal): Promise<void> {
    const today = this.options.store.today(site)
    let number: number | null = null, code: LookupErrorCode | null = null
    try {
      number = await this.options.ask(site, url, signal)
    } catch (error) {
      code = classifyError(error, signal.aborted)
      if (code !== 'cancelled') this.trouble(site, code)
    }
    this.running.delete(site)
    if (this.closed) return
    if (code === 'cancelled' || signal.aborted) {
      const at = today.asked.indexOf(url)
      if (at >= 0) today.asked.splice(at, 1)
      this.options.store.changed()
      this.look()
      return
    }
    if (today.failures < 2) today.failures = number === null ? today.failures + 1 : 0
    this.options.store.changed()
    this.learn(url, number)
    this.look()
  }

  close(): void {
    this.closed = true
    clearTimeout(this.timer)
    for (const control of this.running.values()) control.abort()
    this.options.store.flush()
  }
}

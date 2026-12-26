/**
 * What the app leaves alone for a while when it gets the next chapters by itself (keep-ahead.ts): a chapter that its site
 * keeps locked, a site that moved, turns the app away or wants a proof of being human, an address that led nowhere. It is written down, so that a new
 * start asks nobody again. With it stands since when the app gets chapters by itself: what was read last before that
 * does not count, or the first start of this version would fetch three chapters of everything.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { LookupErrorCode } from '../shared/online'

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
/** Asked again after this long, and after longer each time: it may have been the sign-in page of a hotel. */
const LATER_MS = [HOUR / 6, HOUR, 6 * HOUR, DAY]
/** These do not change within the hour. */
const FOR_A_DAY: readonly LookupErrorCode[] = ['locked', 'human-check', 'explicit', 'refused', 'moved', 'closed']

interface Left { until: number; times: number }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export class LeftAlone {
  /** When the app began to get chapters by itself. */
  since = Date.now()
  /** By the address of a chapter, or the id of a whole site. */
  private readonly left = new Map<string, Left>()

  constructor(private readonly file: string) {
    const now = Date.now()
    try {
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
      const { since, left } = isObject(raw) ? raw : {}
      for (const [key, entry] of Object.entries(isObject(left) ? left : {})) {
        if (isObject(entry) && typeof entry.until === 'number' && typeof entry.times === 'number' && Math.abs(entry.until - now) < 2 * DAY) this.left.set(key, { until: entry.until, times: entry.times })
      }
      // A moment that lies ahead comes from a clock that was wrong.
      if (typeof since === 'number' && since <= now) { this.since = since; return }
    } catch { /* The first start, or a file that cannot be read: it begins now. */ }
    this.save()
  }

  has = (...keys: string[]): boolean => this.wait(keys) !== null

  /** Milliseconds until the first of these may be asked for again; null when none of them is left alone. */
  wait(keys: string[]): number | null {
    const waits = keys.map((key) => (this.left.get(key)?.until ?? 0) - Date.now()).filter((ms) => ms > 0)
    return waits.length ? Math.min(...waits) : null
  }

  leave(key: string, why: LookupErrorCode): void {
    const times = FOR_A_DAY.includes(why) ? LATER_MS.length : Math.min(LATER_MS.length, (this.left.get(key)?.times ?? 0) + 1)
    this.left.set(key, { until: Date.now() + LATER_MS[times - 1], times })
    this.save()
  }

  /** It could be had after all. */
  forget(key: string): void {
    if (this.left.delete(key)) this.save()
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const temp = `${this.file}.${process.pid}.tmp`
      writeFileSync(temp, JSON.stringify({ version: 1, since: this.since, left: Object.fromEntries(this.left) }), 'utf8')
      renameSync(temp, this.file)
    } catch (error) {
      console.error('What is left alone could not be noted', error)
    }
  }
}

/** Disposable numbers and the limits that still count when the app starts again. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isSourceId, type SourceId } from '../../shared/sources'
import { writeTextDurablySync } from '../fs-safe'

const MOST = 5000
const SAVE_MS = 10_000
interface Kept { number: number; at: number }
interface Today { day: string; asked: string[]; failures: number; last: number }

export class NumberStore {
  private readonly works = new Map<string, Kept>()
  private readonly sites = new Map<SourceId, Today>()
  private readonly file: string
  private timer?: NodeJS.Timeout

  constructor(directory: string) {
    this.file = join(directory, 'chapter-numbers.json')
    try {
      const { works, sites } = JSON.parse(readFileSync(this.file, 'utf8'))
      for (const [url, entry] of works.slice(-MOST)) {
        if (typeof url === 'string' && url.length <= 1000 && Number.isFinite(entry?.number) && Number.isFinite(entry.at)) {
          this.works.set(url, { number: entry.number, at: entry.at })
        }
      }
      for (const [id, value] of sites) {
        if (isSourceId(id) && value?.day === new Date().toDateString() && Array.isArray(value.asked) &&
          value.asked.every((key: unknown) => typeof key === 'string') && Number.isFinite(value.failures) && Number.isFinite(value.last)) this.sites.set(id, value)
      }
    } catch { /* Missing or damaged: the lists will fill it again. */ }
  }

  get(url: string): Kept | undefined { return this.works.get(url) }

  keep(url: string, number: number): void {
    this.works.delete(url)
    this.works.set(url, { at: Date.now(), number })
    if (this.works.size > MOST) this.works.delete(this.works.keys().next().value!)
    this.changed()
  }

  today(id: SourceId): Today {
    const day = new Date().toDateString()
    let today = this.sites.get(id)
    if (today?.day !== day) {
      today = { day, asked: [], failures: 0, last: today?.last ?? 0 }
      this.sites.set(id, today)
    }
    return today
  }

  changed(): void {
    this.timer ??= setTimeout(() => this.flush(), SAVE_MS)
    this.timer.unref?.()
  }

  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = undefined
    const day = new Date().toDateString()
    const sites = [...this.sites].filter(([, entry]) => entry.day === day)
    try {
      writeTextDurablySync(this.file, JSON.stringify({ works: [...this.works], sites }), { backup: false })
    } catch (error) { console.error('Chapter numbers could not be kept', error) }
  }
}

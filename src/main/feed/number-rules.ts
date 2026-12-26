/** Rules for automatic visits to work pages. One robots.txt per origin for the day. */
import { LookupError } from '../lookup'
import { textUpTo } from '../read-up-to'
import type { SourceFetcher } from '../sources/base'
import { checkedPage, refusingHumanChecks } from '../sources/human-check'
import { isClosed, readRobots, type RobotsRule } from '../sources/robots'

export class NumberRules {
  private readonly kept = new Map<string, { day: string; rules: RobotsRule[] }>()
  private readonly fetch: SourceFetcher

  constructor(fetch: SourceFetcher) { this.fetch = refusingHumanChecks(fetch) }

  /** After a wait the card, window and queue must all be checked again. */
  check(url: string, signal?: AbortSignal): boolean | Promise<void> {
    const { origin } = new URL(url)
    const day = new Date().toDateString()
    const known = this.kept.get(origin)
    if (known?.day === day) return !isClosed(known.rules, url)
    // Until its rules are here everything is closed.
    const entry = { day, rules: [{ open: false, path: '/' }] }
    this.kept.set(origin, entry)
    const timeout = AbortSignal.timeout(8000)
    return this.fetch(origin + '/robots.txt', { signal: signal ? AbortSignal.any([signal, timeout]) : timeout }).then(async (response) => {
      if (response.status === 404 || response.status === 410) { entry.rules = []; return }
      if (!response.ok) throw new LookupError(response.status === 429 ? 'rate-limited' : 'refused')
      entry.rules = readRobots(checkedPage(await textUpTo(response, 512 * 1024)))
    }).catch((error) => {
      // A visit called off by the app (window hidden, site busy) must not close the site for the day.
      if (signal?.aborted && this.kept.get(origin) === entry) this.kept.delete(origin)
      throw error
    })
  }
}

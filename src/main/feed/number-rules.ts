/** Rules for automatic visits to work pages. One robots.txt per origin for the day. */
import { LookupError } from '../lookup'
import { textUpTo } from '../read-up-to'
import type { SourceFetcher } from '../sources/base'
import { checkedPage, refusingHumanChecks } from '../sources/human-check'

type Allows = (path: string) => boolean

/** Match * and a final $ without putting a site's words into a regular expression. */
function matches(path: string, pattern: string): boolean {
  const exact = pattern.endsWith('$')
  const parts = (exact ? pattern.slice(0, -1) : pattern).split('*')
  let from = 0
  for (const [index, part] of parts.entries()) {
    const at = exact && index === parts.length - 1 ? path.length - part.length : path.indexOf(part, from)
    if (at < from || (!index && at !== 0) || !path.startsWith(part, at)) return false
    from = at + part.length
  }
  return true
}

function rules(text: string): Allows {
  const entries: { path: string; allow: boolean }[] = []
  let applies = false, started = false
  for (const line of text.split(/[\r\n]+/)) {
    const field = line.split('#', 1)[0], colon = field.indexOf(':')
    if (colon < 0) continue
    const key = field.slice(0, colon).trim(), value = field.slice(colon + 1).trim()
    if (key.toLowerCase() === 'user-agent') {
      applies = (!started && applies) || value === '*'
      started = false
    } else if (/^(disallow|allow)$/i.test(key)) {
      started = true
      if (applies && value) entries.push({ path: value, allow: key.toLowerCase() === 'allow' })
    }
  }
  entries.sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))
  return (path) => entries.find((entry) => matches(path, entry.path))?.allow ?? true
}

export class NumberRules {
  private readonly kept = new Map<string, { day: string; allows: Allows }>()
  private readonly fetch: SourceFetcher

  constructor(fetch: SourceFetcher) { this.fetch = refusingHumanChecks(fetch) }

  /** After a wait the card, window and queue must all be checked again. */
  check(url: string, signal?: AbortSignal): boolean | Promise<void> {
    const { origin, pathname, search } = new URL(url)
    const day = new Date().toDateString()
    const known = this.kept.get(origin)
    if (known?.day === day) return known.allows(pathname + search)
    const entry = { day, allows: (() => false) as Allows }
    this.kept.set(origin, entry)
    const timeout = AbortSignal.timeout(8000)
    return this.fetch(origin + '/robots.txt', { signal: signal ? AbortSignal.any([signal, timeout]) : timeout }).then(async (response) => {
      if (response.status === 404 || response.status === 410) { entry.allows = () => true; return }
      if (!response.ok) throw new LookupError(response.status === 429 ? 'rate-limited' : 'refused')
      entry.allows = rules(checkedPage(await textUpTo(response, 512 * 1024)))
    }).catch((error) => {
      // A visit called off by the app (window hidden, site busy) must not close the site for the day.
      if (signal?.aborted && this.kept.get(origin) === entry) this.kept.delete(origin)
      throw error
    })
  }
}

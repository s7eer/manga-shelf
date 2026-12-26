/**
 * Asks for the lists of sites that somebody keeps (shared/site-list.ts), and has the last good one of each in
 * userData/site-lists.json. The addresses are theirs alone, in sites.json: this program knows none. They are looked at again when
 * a site was asked: once a day, and once more when a site is in trouble. So whoever reads only files asks nobody.
 */
import type { ListProblem } from '../shared/list-look'
import type { LookupErrorCode } from '../shared/online'
import { readSiteList, SITE_LIST_LIMITS, type SiteList, type SiteListRules } from '../shared/site-list'
import { isSourceId } from '../shared/sources'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'
import { textUpTo } from './read-up-to'
import { isListAddress, normalizeRecipe, type KeptList } from './site-store'
import { siteOrigin, withScheme } from './sources/detect-site'

const HOUR = 60 * 60_000
const EVERY_MS = 24 * HOUR
/** A site that is in trouble may have moved since. */
const TROUBLE_MS = 6 * HOUR
/** Nobody answered. Most likely there is no connection. */
const AGAIN_MS = HOUR / 6
const PATIENCE_MS = 15_000
/** What a site answers when it has gone somewhere else, or closed. One whose name is gone answers nothing at all, or somebody else's page stands there. */
const TROUBLE: ReadonlySet<LookupErrorCode> = new Set(['moved', 'down', 'human-check', 'refused', 'offline', 'timeout', 'other-page'])

export const SITE_LIST_RULES: SiteListRules = { isId: isSourceId, origin: siteOrigin, recipe: normalizeRecipe }

/** The https address of something on a public site, as it is kept. Null for the address of the site itself, and for what is none. */
export function listAddress(input: string): string | null {
  const origin = siteOrigin(input)
  if (!origin) return null
  // Without the place on the page: that is not asked for.
  const { pathname, search } = new URL(withScheme(input)), address = `${origin}${pathname}${search}`
  return (pathname !== '/' || search) && isListAddress(address) ? address : null
}

/** A list, with its text as it came: a later version may read more in it. */
export interface FoundList {
  list: SiteList
  text: string
}
/** What lies at an address, or why there is none. */
export type ListFound = ({ ok: true } & FoundList) | { ok: false; problem: ListProblem; line?: number }

export function foundIn(text: string): ListFound {
  if (Buffer.byteLength(text) > SITE_LIST_LIMITS.bytes) return { ok: false, problem: 'large' }
  const read = readSiteList(text, SITE_LIST_RULES)
  return read.ok ? { ...read, text } : read
}

interface Kept {
  /** When somebody answered last. Kept, so that it does not matter how often the app starts. */
  askedAt: number
  /** The last good one, and when it came. */
  text?: string
  at?: number
  /** That answer was no list. */
  silent?: true
  /** What somebody has seen of it (`mark` in list-rows.ts). Absent = nobody looked yet, as after a backup was brought back. */
  seen?: string[]
}

export interface SiteListOptions {
  file: string
  /** The lists somebody keeps. */
  kept: () => readonly KeptList[]
  fetch: (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>
  /** False when a host points into this computer or the home network. */
  isPublicHost: (host: string) => Promise<boolean>
  now?: () => number
}

const parse = (text: string): unknown => { try { return JSON.parse(text) } catch { return null } }

export class SiteLists {
  /** Told when one of the kept lists says something else, or nothing any more. */
  onChange: (() => void) | null = null
  private kept: Record<string, Kept> = {}
  private readonly read = new Map<string, { text: string; list: SiteList | null }>()
  private readonly triedAt = new Map<string, number>()
  private readonly asking = new Map<string, Promise<ListFound>>()
  private readonly now: () => number

  constructor(private readonly options: SiteListOptions) {
    this.now = options.now ?? Date.now
    this.load()
  }

  private load(): void {
    try {
      const { lists } = (parse(readTextWithRetry(this.options.file)) ?? {}) as { lists?: unknown }
      for (const [address, raw] of Object.entries(typeof lists === 'object' && lists !== null ? lists : {})) {
        const { askedAt, text, at, silent, seen } = (raw ?? {}) as Record<string, unknown>
        if (!isListAddress(address) || typeof askedAt !== 'number') continue
        this.kept[address] = {
          askedAt, ...(typeof text === 'string' ? { text, at: typeof at === 'number' ? at : askedAt } : {}), ...(silent === true ? { silent: true as const } : {}),
          ...(Array.isArray(seen) ? { seen: seen.filter((mark): mark is string => typeof mark === 'string') } : {})
        }
      }
    } catch (error) {
      if (!isMissingError(error)) console.error('What the lists of sites said could not be read; they are asked for again', error)
    }
  }

  /** What a kept list said last. */
  of(address: string): (FoundList & { at: number }) | null {
    const { text, at = 0 } = this.kept[address] ?? {}
    if (text === undefined) return null
    let known = this.read.get(address)
    if (known?.text !== text) {
      const found = foundIn(text)
      this.read.set(address, known = { text, list: found.ok ? found.list : null })
    }
    return known.list && { list: known.list, text, at }
  }

  isSilent(address: string): boolean {
    return this.kept[address]?.silent === true
  }

  /** What somebody has seen of it; null when nobody has looked yet. */
  seen(address: string): ReadonlySet<string> | null {
    const { seen } = this.kept[address] ?? {}
    return seen ? new Set(seen) : null
  }

  saw(address: string, marks: readonly string[]): void {
    const kept = this.kept[address]
    if (!kept || JSON.stringify(kept.seen) === JSON.stringify(marks)) return
    kept.seen = [...marks]
    this.keep()
  }

  /** Asks now, whoever wants to know. */
  ask(address: string): Promise<ListFound> {
    const running = this.asking.get(address)
    if (running) return running
    const asked = this.request(address).then((found) => {
      if (this.options.kept().some((list) => list.address === address)) this.note(address, found)
      return found
    }).finally(() => { this.asking.delete(address) })
    this.asking.set(address, asked)
    return asked
  }

  /** From now on it is looked at again. This is what it says at the moment. */
  begin(address: string, { text }: FoundList): void {
    this.kept[address] = { askedAt: this.now(), text, at: this.now() }
    this.keep()
  }

  forget(address: string): void {
    delete this.kept[address]
    this.read.delete(address)
    this.keep()
  }

  /** A site was asked. `trouble`: why it gave nothing. Answers when the lists that are due were looked at, for tests. */
  async look(trouble: LookupErrorCode | null = null): Promise<void> {
    // A clock that was set back in between must not keep a list from being asked for.
    const isWithin = (at: number, ms: number): boolean => this.now() >= at && this.now() - at < ms
    const patience = trouble && TROUBLE.has(trouble) ? TROUBLE_MS : EVERY_MS
    await Promise.all(this.options.kept().map(({ address }) =>
      (isWithin(this.kept[address]?.askedAt ?? Number.NEGATIVE_INFINITY, patience) || isWithin(this.triedAt.get(address) ?? Number.NEGATIVE_INFINITY, AGAIN_MS) ? this.asking.get(address) : this.ask(address))))
  }

  private async request(address: string): Promise<ListFound> {
    this.triedAt.set(address, this.now())
    try {
      if (!await this.options.isPublicHost(new URL(address).hostname)) return { ok: false, problem: 'silent' }
      const response = await this.options.fetch(address, { signal: AbortSignal.timeout(PATIENCE_MS), headers: { 'User-Agent': 'MangaShelf/1.0' } })
      if (!response.ok) { void response.body?.cancel().catch(() => undefined); return { ok: false, problem: 'missing' } }
      // Whatever does not begin like a list is not loaded to its end.
      const text = await textUpTo(response, SITE_LIST_LIMITS.bytes + 1, /^[\s\ufeff]*[^\s\ufeff{]/)
      const found = foundIn(text)
      return !found.ok && found.problem === 'other' && /^[\s\ufeff]*</.test(text) ? { ok: false, problem: 'page' } : found
    } catch {
      return { ok: false, problem: 'silent' }
    }
  }

  private note(address: string, found: ListFound): void {
    // Nobody was there, so nobody was asked.
    if (!found.ok && found.problem === 'silent') return
    const before = this.kept[address], now = this.now()
    const { silent: _silent, ...kept } = before ?? {}
    this.kept[address] = { ...kept, askedAt: now, ...(found.ok ? { text: found.text, at: now } : { silent: true as const }) }
    if (found.ok && found.list.skipped.length) console.warn(`The list of sites at ${new URL(address).host} was read in part. ${found.list.skipped.join('. ')}.`)
    this.keep()
    if ((found.ok && found.text !== before?.text) || !found.ok !== (before?.silent ?? false)) this.onChange?.()
  }

  private keep(): void {
    const addresses = new Set(this.options.kept().map(({ address }) => address))
    try {
      writeTextDurablySync(this.options.file, JSON.stringify({ version: 1, lists: Object.fromEntries(Object.entries(this.kept).filter(([address]) => addresses.has(address))) }), { backup: false })
    } catch (error) {
      // It counts until the app closes, and is asked for again then.
      console.error('What the lists of sites say could not be kept', error)
    }
  }
}

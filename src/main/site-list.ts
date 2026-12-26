/**
 * Asks for the list of sites (shared/site-list.ts), keeps the last good one in userData/site-list.json and hands it on.
 * It is looked at when a site was asked: once a day, and once more when a site is in trouble. So whoever reads only files
 * asks nobody. As long as SITE_LIST_ADDRESS is empty there is no list at all.
 */
import type { LookupErrorCode } from '../shared/online'
import { SITE_CATALOG } from '../shared/site-catalog'
import { readSiteList, SITE_LIST_LIMITS, type SiteList, type SiteListRules } from '../shared/site-list'
import { BUILT_IN_SOURCES, type SourceId } from '../shared/sources'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'
import { textUpTo } from './read-up-to'
import { normalizeRecipe } from './site-store'
import { siteOrigin } from './sources/detect-site'

/** Where the list lies. Apps that are installed keep this address, so it has to be a place that stays. */
export const SITE_LIST_ADDRESS = ''

const HOUR = 60 * 60_000
const EVERY_MS = 24 * HOUR
/** A site that is in trouble may have moved since. */
const TROUBLE_MS = 6 * HOUR
/** Nobody answered. Most likely there is no connection. */
const AGAIN_MS = HOUR / 6
const PATIENCE_MS = 15_000
/** What a site answers when it has gone somewhere else, or closed. One whose name is gone answers nothing at all, or somebody else's page stands there. */
const TROUBLE: ReadonlySet<LookupErrorCode> = new Set(['moved', 'down', 'human-check', 'refused', 'offline', 'timeout', 'other-page'])

export const SITE_LIST_RULES: SiteListRules = {
  knows: (id): id is SourceId => (BUILT_IN_SOURCES as readonly string[]).includes(id) || SITE_CATALOG.some((site) => site.id === id),
  origin: siteOrigin,
  recipe: normalizeRecipe
}

export interface SiteListOptions {
  file: string
  /** Empty = there is no list, and nobody is asked. */
  address: string
  fetch: (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>
  /** False when a host points into this computer or the home network. */
  isPublicHost: (host: string) => Promise<boolean>
  now?: () => number
}

const parse = (text: string): unknown => { try { return JSON.parse(text) } catch { return null } }
const said = (list: SiteList | null): string => JSON.stringify([list?.sites ?? [], list?.gone ?? []])

export class SiteListKeeper {
  /** The last good one. */
  list: SiteList | null = null
  /** Told when another one came that says something else. */
  onChange: (() => void) | null = null
  /** The list as it came: a later version may read more in it. */
  private raw: unknown = null
  /** When somebody answered last. Kept, so that it does not matter how often the app starts. */
  private askedAt = 0
  private triedAt = Number.NEGATIVE_INFINITY
  private asking: Promise<void> | null = null
  private readonly now: () => number

  constructor(private readonly options: SiteListOptions) {
    this.now = options.now ?? Date.now
    if (options.address) this.load()
  }

  private load(): void {
    try {
      const { askedAt, list } = parse(readTextWithRetry(this.options.file)) as { askedAt?: unknown; list?: unknown }
      this.list = readSiteList(list, SITE_LIST_RULES)
      if (this.list) this.raw = list
      // Null: there was none yet. One that this version cannot read is asked for at once.
      if (typeof askedAt === 'number' && (this.list || list === null)) this.askedAt = askedAt
    } catch (error) {
      if (!isMissingError(error)) console.error('The list of sites could not be read; it is asked for again', error)
    }
  }

  /** A site was asked. `trouble`: why it gave nothing. Answers when the list has been looked at, for tests. */
  look(trouble: LookupErrorCode | null = null): Promise<void> {
    // A clock that was set back in between must not keep the list from being asked for.
    const isWithin = (at: number, ms: number): boolean => this.now() >= at && this.now() - at < ms
    if (!this.options.address || isWithin(this.askedAt, trouble && TROUBLE.has(trouble) ? TROUBLE_MS : EVERY_MS) || isWithin(this.triedAt, AGAIN_MS)) return this.asking ?? Promise.resolve()
    return this.asking ??= this.ask().finally(() => { this.asking = null })
  }

  private async ask(): Promise<void> {
    this.triedAt = this.now()
    let text = ''
    try {
      const response = await this.options.fetch(this.options.address, { signal: AbortSignal.timeout(PATIENCE_MS), headers: { 'User-Agent': 'MangaShelf/1.0' } })
      if (response.ok) text = await textUpTo(response, SITE_LIST_LIMITS.bytes + 1)
    } catch {
      return
    }
    this.askedAt = this.now()
    const raw = Buffer.byteLength(text) > SITE_LIST_LIMITS.bytes ? null : await this.withoutHomes(parse(text))
    const list = readSiteList(raw, SITE_LIST_RULES)
    const before = said(this.list)
    if (list) {
      this.list = list
      this.raw = raw
      if (list.skipped.length) console.warn(`The list of sites (${list.made}) was read in part. ${list.skipped.join('. ')}.`)
    }
    this.keep()
    if (said(this.list) !== before) this.onChange?.()
  }

  /** The list without the entries whose name leads into this computer or the home network: no site lives there. */
  private async withoutHomes(raw: unknown): Promise<unknown> {
    const hosts = (readSiteList(raw, SITE_LIST_RULES)?.sites ?? []).flatMap(({ id, baseUrl, pictures = [] }) => [new URL(baseUrl).hostname, ...pictures].map((host) => ({ id, host })))
    const open = await Promise.all(hosts.map(({ host }) => this.options.isPublicHost(host).catch(() => false)))
    const homes = new Set<unknown>(hosts.filter((_, index) => !open[index]).map(({ id }) => id))
    return homes.size ? { ...raw as object, sites: (raw as { sites: { id?: unknown }[] }).sites.filter((site) => !homes.has(site?.id)) } : raw
  }

  private keep(): void {
    try {
      writeTextDurablySync(this.options.file, JSON.stringify({ version: 1, askedAt: this.askedAt, list: this.raw }), { backup: false })
    } catch (error) {
      // It counts until the app closes, and is asked for again then.
      console.error('The list of sites could not be kept', error)
    }
  }
}

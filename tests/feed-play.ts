/** Made-up sites for the tests of the page of all sites. */
import type { FeedOptions, FeedSites } from '../src/main/feed/service'
import { FeedService } from '../src/main/feed/service'
import { emptyFeed, type StoredFeed } from '../src/main/feed/store'
import type { FeedAsk } from '../src/shared/feed'
import { siteFailure, type LookupErrorCode, type LookupResult } from '../src/shared/online'
import type { SourceId, SourceInfo, SourceListing, SourceMangaSummary } from '../src/shared/sources'
import { TABLE } from './known-table'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const NOW = Date.UTC(2026, 11, 20, 12)

export const POPULAR: FeedAsk = { order: 'popular', kind: null, language: null, sites: null }
export const NEW: FeedAsk = { ...POPULAR, order: 'new' }

type Given = Partial<SourceMangaSummary> & { title: string; hours?: number }

/** A work as a site lists it; `hours`: so long ago its newest chapter came. */
export function work(site: SourceId, { hours, ...given }: Given): SourceMangaSummary {
  return {
    sourceId: site, url: `https://${site.replace('custom:', '')}/manga/${encodeURIComponent(given.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-'))}`,
    thumbnail: null, latestChapter: null, ...(hours === undefined ? {} : { latestAt: NOW - hours * HOUR }), ...given
  }
}

interface Played {
  info: SourceInfo
  pages: SourceMangaSummary[][]
  novels?: SourceMangaSummary[][]
  mostRead?: SourceMangaSummary[]
  /** So long it takes to answer. */
  takes?: number
  fails?: LookupErrorCode
}

export const site = (id: SourceId, language: SourceInfo['language'], more: Partial<SourceInfo> = {}): SourceInfo => ({ id, name: id, baseUrl: `https://${id.replace('custom:', '')}`, language, hasSearch: true, ...more })

export class PlayedSites implements FeedSites {
  readonly played = new Map<string, Played>()
  /** Every question, in the order it came: "hazelwood 1", "hazelwood novel 2", "hazelwood most". */
  readonly asked: string[] = []

  constructor(...sites: Played[]) { for (const one of sites) this.played.set(one.info.id, one) }
  of(id: string): Played { return this.played.get(id)! }
  list(): SourceInfo[] { return [...this.played.values()].map((one) => one.info) }

  private async answer(id: string, what: string, give: () => SourceListing): Promise<LookupResult<SourceListing>> {
    const { takes = 0, fails } = this.of(id)
    this.asked.push(`${id} ${what}`)
    if (takes) await new Promise((done) => { setTimeout(done, takes) })
    return fails ? siteFailure(fails) : { ok: true, value: give() }
  }
  browse(id: string, page: number, only?: 'novel'): Promise<LookupResult<SourceListing>> {
    const pages = (only ? this.of(id).novels : this.of(id).pages) ?? []
    return this.answer(id, `${only ? 'novel ' : ''}${page}`, () => ({ items: pages[page - 1] ?? [], hasMore: page < pages.length, page }))
  }
  mostRead(id: string): Promise<LookupResult<SourceListing>> {
    return this.answer(id, 'most', () => ({ items: this.of(id).mostRead ?? [], hasMore: false, page: 1 }))
  }
}

/** A disk that is only a variable: a second service that gets it is the next start of the app. */
export const disk = (): { state: StoredFeed } => ({ state: emptyFeed() })

export function play(sites: FeedSites, kept = disk(), more: Partial<FeedOptions> = {}): { service: FeedService; told: () => number } {
  let told = 0
  const service = new FeedService({
    sites, table: async () => TABLE, tell: () => { told++ },
    store: { load: async () => (kept.state = structuredClone(kept.state)), changed: () => undefined, close: () => undefined }, ...more
  })
  return { service, told: () => told }
}

export const titles = (feed: { works: { title: string }[] }): string[] => feed.works.map((one) => one.title)

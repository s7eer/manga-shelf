/**
 * SourceService: the app-facing layer over connectors.
 *
 *  - Wraps every call in a LookupResult so the renderer never sees a throw.
 *  - Keeps a short-lived in-memory cache of manga details (opening the same
 *    work twice within the TTL should not hit the site twice).
 *  - Routes image downloads to the connector whose site hosts the URL, so
 *    referer-sensitive images still go through working plumbing.
 *
 * No Electron imports; unit-testable with fake connectors.
 */
import { classifyError, LookupError } from '../lookup'
import type { NovelText } from '../../shared/novel'
import { lookupFailure, type LookupResult } from '../../shared/online'
import type {
  SourceChapterPages,
  SourceInfo,
  SourceListing,
  SourceMangaDetails
} from '../../shared/sources'
import { isPornTitle, isPornWork } from '../content-filter'
import type { SourceConnector } from './base'
import { picturesIn } from './novel-text'

const DEFAULT_CACHE_TTL_MS = 5 * 60_000
const DEFAULT_MAX_CACHE_ENTRIES = 50

export interface SourceServiceOptions {
  connectors: SourceConnector[]
  /** How long manga details stay cached (default 5 minutes). */
  cacheTtlMs?: number
  /** Upper bound on cached entries; the oldest are dropped first. */
  maxCacheEntries?: number
  /** Chapters on disk: their pages and pictures come from there, with or without a connection. */
  saved?: SavedPages
  /** Texts of novel chapters that were read or downloaded. */
  texts?: KeptTexts
}

/** What the service needs of the saved chapters (main/saved-chapters.ts). */
export interface SavedPages {
  pages(chapterUrl: string): Promise<string[] | null>
  picture(url: string): Promise<{ bytes: Uint8Array; contentType: string } | null>
}

/** What the service needs of the kept novel texts (main/novel/kept-texts.ts). */
export interface KeptTexts {
  get(url: string): Promise<NovelText | null>
  keep(url: string, text: NovelText): Promise<void>
  /** Kept until the user removes it: a downloaded chapter. */
  pin(url: string, text: NovelText): Promise<void>
}

export class SourceService {
  private readonly connectors: Map<string, SourceConnector>
  private readonly cacheTtlMs: number
  private readonly maxCacheEntries: number
  private readonly cache = new Map<string, { at: number; value: SourceMangaDetails }>()
  /** Image hosts seen in a site's own answers, so its pictures load through that site. */
  private readonly imageHosts = new Map<string, SourceConnector>()
  private readonly saved: SavedPages | undefined
  private readonly texts: KeptTexts | undefined
  /** Hosts of the pictures of saved chapters: their site may be gone, or not have been asked yet. */
  private readonly savedHosts = new Set<string>()

  constructor(options: SourceServiceOptions) {
    this.saved = options.saved
    this.texts = options.texts
    this.connectors = new Map(options.connectors.map((connector) => [connector.info.id, connector]))
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
    this.maxCacheEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES
  }

  /** Add a site, or replace the one with the same id. */
  setConnector(connector: SourceConnector): void {
    this.removeConnector(connector.info.id)
    this.connectors.set(connector.info.id, connector)
  }

  removeConnector(id: string): void {
    const old = this.connectors.get(id)
    this.connectors.delete(id)
    for (const [host, connector] of this.imageHosts) if (connector === old) this.imageHosts.delete(host)
    for (const key of this.cache.keys()) if (key.startsWith(`${id}:`)) this.cache.delete(key)
  }

  /** Followed works show their covers before anything else was asked of their site. */
  noteFollowed(works: Array<{ sourceId: string; thumbnail: string | null }>): void {
    for (const work of works) {
      const connector = this.connector(work.sourceId)
      if (connector) this.noteImages(connector, [work.thumbnail])
    }
  }

  /** Works whose own page turned out to be pornographic: gone from every later listing. */
  private readonly refused = new Set<string>()

  private clean(listing: SourceListing): SourceListing {
    return { ...listing, items: listing.items.filter((item) => !this.refused.has(item.url) && !isPornTitle(item.title)) }
  }

  private noteImages(connector: SourceConnector, urls: Array<string | null>): void {
    for (const url of urls) {
      if (!url) continue
      try {
        const host = new URL(url).hostname
        if (!this.imageHosts.has(host)) this.imageHosts.set(host, connector)
      } catch { /* not an address */ }
    }
  }

  /** Every source, in display order. */
  list(): SourceInfo[] {
    return [...this.connectors.values()].map((connector) => connector.info)
  }

  async browse(sourceId: string, page: number): Promise<LookupResult<SourceListing>> {
    const connector = this.connector(sourceId)
    if (!connector) return lookupFailure('not-found')
    return this.run(async () => {
      const listing = this.clean(await connector.browse(page))
      this.noteImages(connector, listing.items.map((item) => item.thumbnail))
      return listing
    })
  }

  async search(sourceId: string, query: string): Promise<LookupResult<SourceListing>> {
    const connector = this.connector(sourceId)
    if (!connector) return lookupFailure('not-found')
    return this.run(async () => {
      const listing = this.clean(await connector.search(query))
      this.noteImages(connector, listing.items.map((item) => item.thumbnail))
      return listing
    })
  }

  async details(sourceId: string, url: string): Promise<LookupResult<SourceMangaDetails>> {
    const connector = this.connector(sourceId)
    if (!connector) return lookupFailure('not-found')
    const key = `${sourceId}:${url}`
    const cached = this.cache.get(key)
    if (cached && Date.now() - cached.at < this.cacheTtlMs) return { ok: true, value: cached.value }
    const result = await this.run(async () => {
      const work = await connector.details(url)
      if (!isPornWork(work)) return work
      this.refused.add(url)
      throw new LookupError('porn')
    })
    if (result.ok) {
      this.noteImages(connector, [result.value.thumbnail])
      this.cache.set(key, { at: Date.now(), value: result.value })
      if (this.cache.size > this.maxCacheEntries) {
        const oldest = [...this.cache.entries()].sort((a, b) => a[1].at - b[1].at)
        for (const [entryKey] of oldest.slice(0, this.cache.size - this.maxCacheEntries)) this.cache.delete(entryKey)
      }
    }
    return result
  }

  /** What a site lists as changed last: its own newest list, or the first page of its catalog. */
  async newest(sourceId: string): Promise<LookupResult<SourceListing>> {
    const connector = this.connector(sourceId)
    if (!connector) return lookupFailure('not-found')
    return this.run(async () => this.clean(await (connector.newest?.() ?? connector.browse(1))))
  }

  isNovelSite(sourceId: string): boolean {
    return this.connector(sourceId)?.info.novels === true
  }

  /** The text of a novel's chapter: the copy on this PC first, then the site. */
  async novelChapter(sourceId: string, chapterUrl: string, options: { pin?: boolean } = {}): Promise<LookupResult<NovelText>> {
    const connector = this.connector(sourceId)
    const here = await this.texts?.get(chapterUrl)
    if (here) {
      if (connector) this.noteImages(connector, picturesIn(here))
      if (options.pin) await this.texts?.pin(chapterUrl, here)
      return { ok: true, value: here }
    }
    if (!connector?.novelChapter) return lookupFailure('not-found')
    return this.run(async () => {
      const text = await connector.novelChapter!(chapterUrl)
      this.noteImages(connector, picturesIn(text))
      await (options.pin ? this.texts?.pin(chapterUrl, text) : this.texts?.keep(chapterUrl, text))
      return text
    })
  }

  /** A chapter on disk answers first; `fresh` asks the site all the same (it is being downloaded again). */
  async chapterPages(sourceId: string, chapterUrl: string, fresh = false): Promise<LookupResult<SourceChapterPages>> {
    const saved = fresh ? null : await this.savedPages(chapterUrl)
    if (saved) return { ok: true, value: { chapterUrl, images: saved } }
    const connector = this.connector(sourceId)
    if (!connector) return lookupFailure('not-found')
    return this.run(async () => {
      const pages = await connector.chapterPages(chapterUrl)
      this.noteImages(connector, pages.images)
      return pages
    })
  }

  private async savedPages(chapterUrl: string): Promise<string[] | null> {
    const pages = await this.saved?.pages(chapterUrl)
    if (!pages?.length) return null
    for (const page of pages) try { this.savedHosts.add(new URL(page).hostname) } catch { /* not an address */ }
    return pages
  }

  /** One image (cover or chapter page): from a saved chapter, or fetched through the site's connector. */
  async fetchImageBytes(url: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    if (!/^https?:\/\//i.test(url)) return null
    const here = await this.saved?.picture(url)
    if (here) return here
    const connector = this.connectorForHost(url)
    if (!connector?.fetchImage) return null
    return connector.fetchImage(url)
  }

  /** One image (cover or chapter page) as a data: URL, fetched through the site's connector. */
  async imageData(url: string): Promise<LookupResult<string>> {
    if (!/^https?:\/\//i.test(url)) return lookupFailure('not-found')
    return this.run(async () => {
      const bytes = await this.fetchImageBytes(url)
      if (!bytes) throw new LookupError('not-found')
      const mime = bytes.contentType.split(';')[0].trim() || sniffMime(bytes.bytes)
      return `data:${mime};base64,${Buffer.from(bytes.bytes).toString('base64')}`
    })
  }

  /**
   * The page images of one web chapter, found by its URL alone: the reader
   * enhances pages without naming the site. Connectors whose site hosts the
   * URL are tried first, then the rest, so an unknown host still resolves.
   * Null when no site answers with pages.
   */
  async findChapterPages(chapterUrl: string): Promise<string[] | null> {
    const saved = await this.savedPages(chapterUrl)
    if (saved) return saved
    let host = ''
    try {
      host = new URL(chapterUrl).hostname
    } catch {
      return null
    }
    const matching: SourceConnector[] = []
    const rest: SourceConnector[] = []
    for (const connector of this.connectors.values()) {
      if (hostMatches(connector.info.baseUrl, host)) matching.push(connector)
      else rest.push(connector)
    }
    for (const connector of [...matching, ...rest]) {
      try {
        const result = await connector.chapterPages(chapterUrl)
        if (result.images.length) {
          this.noteImages(connector, result.images)
          return result.images
        }
      } catch {
        // This site did not answer for the chapter; try the next one.
      }
    }
    return null
  }

  /** Hostname suffixes whose images the app may proxy through manga://web/. */
  webImageHosts(): string[] {
    const hosts = new Set<string>([...this.imageHosts.keys(), ...this.savedHosts])
    for (const connector of this.connectors.values()) {
      for (const host of connector.imageHostSuffixes) hosts.add(host)
    }
    return [...hosts]
  }

  /** Fetch one remote image as a Response, for the manga://web/ protocol host. */
  async webImageResponse(url: string): Promise<Response> {
    const here = await this.saved?.picture(url)
    if (here) return new Response(here.bytes, { status: 200, headers: { 'Content-Type': here.contentType } })
    const connector = this.connectorForHost(url)
    if (!connector?.fetchImage) throw new LookupError('not-found')
    const { bytes, contentType } = await connector.fetchImage(url)
    return new Response(bytes, {
      status: 200,
      headers: { 'Content-Type': contentType.split(';')[0].trim() || sniffMime(bytes) }
    })
  }

  private connector(sourceId: string): SourceConnector | null {
    return this.connectors.get(sourceId) ?? null
  }

  /** The connector whose site hosts this URL; the first connector when unknown. */
  private connectorForHost(url: string): SourceConnector | null {
    try {
      const host = new URL(url).hostname
      for (const connector of this.connectors.values()) {
        if (hostMatches(connector.info.baseUrl, host)) return connector
      }
      const known = this.imageHosts.get(host)
      if (known) return known
    } catch {
      /* fall through to the first connector */
    }
    return [...this.connectors.values()][0] ?? null
  }

  private async run<T>(work: () => Promise<T>): Promise<LookupResult<T>> {
    try {
      return { ok: true, value: await work() }
    } catch (error) {
      return lookupFailure(classifyError(error))
    }
  }
}

/** True when `host` belongs to the site that serves `baseUrl` (or its subdomains). */
function hostMatches(baseUrl: string, host: string): boolean {
  try {
    const baseHost = new URL(baseUrl).hostname
    return host === baseHost || host.endsWith(`.${baseHost}`) || baseHost.endsWith(`.${host}`)
  } catch {
    return false
  }
}

/** Guess an image MIME type from magic bytes when the server sends none. */
function sniffMime(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif'
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'image/webp'
  return 'application/octet-stream'
}
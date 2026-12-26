/**
 * SourceService: the app-facing layer over connectors.
 *
 *  - Wraps every call in a LookupResult so the renderer never sees a throw.
 *  - Keeps a short-lived in-memory cache of manga details and of chapters' page
 *    lists (opening the same one twice within the TTL should not hit the site twice).
 *  - Routes image downloads to the connector whose site hosts the URL, so
 *    referer-sensitive images still go through working plumbing.
 *
 * No Electron imports; unit-testable with fake connectors.
 */
import { classifyError, LookupError } from '../lookup'
import type { NovelText } from '../../shared/novel'
import { siteFailure, type LookupErrorCode, type LookupResult } from '../../shared/online'
import type {
  KnownSize,
  SourceChapterPages,
  SourceInfo,
  SourceListing,
  SourceMangaDetails,
  SourceMangaSummary
} from '../../shared/sources'
import type { Library } from '../../shared/types'
import { isExplicitWork } from '../content-filter'
import { samePicture, type PageLists } from '../page-lists'
import { PICTURE_TYPES, pictureKind } from '../picture-kind'
import { NoPicture, RANK, type WebPictures } from '../web-pictures'
import type { SourceConnector, VolumeSite } from './base'
import { picturesIn } from './novel-text'
import type { KeptMostRead } from '../most-read'
import { openNumber, type ChapterNumbers } from '../feed/chapter-numbers'
import type { SourceId } from '../../shared/sources'
import { Told } from './told'

/** What is read most changes slowly. */
const MOST_READ_MS = 24 * 60 * 60_000
/** Further down nobody can say of a work that it is read much. */
const MOST_READ = 40
/** The site was not there. Everything else is an answer: it has no such list, or keeps it to itself. */
const NOT_THERE: ReadonlySet<LookupErrorCode> = new Set(['offline', 'timeout', 'down', 'rate-limited', 'cancelled'])
/** Said by the site itself, so it is there. */
const OWN_WORD: ReadonlySet<LookupErrorCode> = new Set(['explicit', 'locked', 'cancelled'])

const DEFAULT_CACHE_TTL_MS = 5 * 60_000
const DEFAULT_MAX_CACHE_ENTRIES = 50
/** A chapter's page list is as good as new for this long. */
const PAGES_TTL_MS = 10 * 60_000
/** One from the last days opens the chapter at once, while the site is asked whether anything has changed. An older one does so when pictures of it are here. */
const PAGES_KNOWN_MS = 14 * 24 * 60 * 60_000
/** How long ago that was. A time that lies ahead comes from a clock that was set back since: nobody knows, so it counts as long. */
const ageOf = ({ at }: { at: number }): number => (at > Date.now() ? Infinity : Date.now() - at)
const MAX_PAGE_LISTS = 20
/** Somebody who got a page of a site may want the next thing of it: chapters nobody has opened yet wait this much longer. */
const CALM_MS = 1500
/** A page that is missing from a list younger than this is really missing. */
const RENEW_AFTER_MS = 60_000
/** A server that cannot be reached is replaced sooner, on a site that gives out others. */
const REPLACE_AFTER_MS = 5000
const MOST_MOVED = 5000
/** The drive of a saved chapter is waited for this long before the site is asked as well: a computer on the network that is switched off takes twenty seconds to say so. */
const SLOW_DRIVE_MS = 1200

/** A chapter's page addresses as its site last gave them. */
interface PageList {
  at: number
  connector: SourceConnector
  value: SourceChapterPages
  /** Nobody has opened it yet (keep-ahead.ts). */
  ahead?: boolean
}

export interface SourceServiceOptions {
  connectors: SourceConnector[]
  numbers?: ChapterNumbers
  /** How long manga details stay cached (default 5 minutes). */
  cacheTtlMs?: number
  /** Upper bound on cached entries; the oldest are dropped first. */
  maxCacheEntries?: number
  /** Chapters on disk: their pages and pictures come from there, with or without a connection. */
  saved?: SavedPages
  slowDriveMs?: number
  /** Texts of novel chapters that were read or downloaded. */
  texts?: KeptTexts
  /** So long after somebody got a page of a site nothing is fetched ahead. */
  calmMs?: number
  /** Asks for the wide pictures AniList has of a work. They belong to no site, so no site is named with the request. Absent = none are shown. */
  fetchArt?: (url: string, init: { signal: AbortSignal; headers?: Record<string, string> }) => Promise<Response>
  /** What is read most on each site, from the last days (main/most-read.ts). Without it that is only known until the app closes. */
  mostRead?: { get(site: string): Promise<KeptMostRead | null>; keep(site: string, entry: KeptMostRead): Promise<void> }
}

/** Where AniList keeps its pictures. */
const ART_HOST = 's4.anilist.co'
const isArt = (url: string): boolean => { try { return new URL(url).hostname === ART_HOST } catch { return false } }

/** What the service needs of the saved chapters (main/saved-chapters.ts). */
export interface SavedPages {
  pages(chapterUrl: string): Promise<string[] | null>
  picture(url: string): Promise<{ bytes: Uint8Array; contentType: string } | null>
  /** Is this the address of a picture that lies here? */
  has(url: string): boolean
  size(url: string): Promise<{ width: number; height: number } | null>
}

/** What the service needs of the kept novel texts (main/novel/site-texts.ts). */
export interface KeptTexts {
  get(url: string): Promise<NovelText | null>
  keep(url: string, text: NovelText): Promise<void>
  /** Kept until the user removes it: a downloaded chapter. Fails when it cannot be written. */
  pin(url: string, text: NovelText): Promise<void>
  isSaved?(url: string): Promise<boolean>
  /** The pictures of downloaded chapters, by their addresses. */
  picture?(url: string): Promise<{ bytes: Uint8Array; contentType: string } | null>
  savePicture?(url: string, bytes: Uint8Array): Promise<void>
}

/** Pictures of a novel's chapter that are fetched together. */
const PICTURES_AT_ONCE = 3
/** A host that belongs to somebody else and is silent so often is not asked for the rest. */
const PATIENCE = 2

export class SourceService {
  private readonly connectors: Map<string, SourceConnector>
  private readonly cacheTtlMs: number
  private readonly maxCacheEntries: number
  private readonly cache = new Map<string, { at: number; value: SourceMangaDetails }>()
  private readonly numbers?: ChapterNumbers
  private readonly waitingFor = new Map<string, number>()
  private readonly told = new Told()
  private readonly popular = new Map<string, KeptMostRead>()
  private readonly askingPopular = new Map<string, Promise<LookupResult<SourceListing>>>()
  private readonly pageLists = new Map<string, PageList>()
  /** Page addresses that stopped working, and where the page is now. */
  private readonly moved = new Map<string, string>()
  /** Fetches and keeps the pictures (web-pictures.ts). Without it each one is fetched anew, as the unit tests do. */
  pictures: WebPictures | null = null
  /** Page lists from earlier days (page-lists.ts). */
  lists: PageLists | null = null
  /** Told when a chapter was opened with such a list, and its site has more or fewer pages by now. */
  onPagesChanged: ((pages: SourceChapterPages) => void) | null = null
  /** Told after every question to a site: null, or why it gave nothing. */
  onAnswer: ((trouble: LookupErrorCode | null) => void) | null = null
  /** Sites that have closed for good, as a list said and somebody agreed. Where one of them gives nothing, that is why. */
  closed: ReadonlySet<string> = new Set()
  /** Chapters being asked for: one request each, whoever wants to know. */
  private readonly asking = new Map<string, Promise<LookupResult<SourceChapterPages>>>()
  /** Image hosts seen in a site's own answers, so its pictures load through that site. */
  private readonly imageHosts = new Map<string, SourceConnector>()
  private readonly saved: SavedPages | undefined
  private readonly slowDriveMs: number
  private readonly texts: KeptTexts | undefined
  private readonly fetchArt: SourceServiceOptions['fetchArt']
  private readonly keptPopular: SourceServiceOptions['mostRead']
  /** Hosts of the pictures of saved chapters: their site may be gone, or not have been asked yet. */
  private readonly savedHosts = new Set<string>()
  private readonly calmMs: number
  /** Pages of sites that somebody waits for, and when the last one came. */
  private waiting = 0
  private cameAt = Number.NEGATIVE_INFINITY

  constructor(options: SourceServiceOptions) {
    this.numbers = options.numbers
    this.saved = options.saved
    this.slowDriveMs = options.slowDriveMs ?? SLOW_DRIVE_MS
    this.texts = options.texts
    this.fetchArt = options.fetchArt
    this.keptPopular = options.mostRead
    this.connectors = new Map(options.connectors.map((connector) => [connector.info.id, connector]))
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
    this.maxCacheEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES
    this.calmMs = options.calmMs ?? CALM_MS
  }

  /** Add a site, or replace the one with the same id: it stays in its place, and the hosts of its pictures are still its own. */
  setConnector(connector: SourceConnector): void {
    this.forget(connector.info.id, connector)
    this.connectors.set(connector.info.id, connector)
  }

  removeConnector(id: string): void {
    this.forget(id)
    this.connectors.delete(id)
  }

  private forget(id: string, next?: SourceConnector): void {
    const old = this.connectors.get(id)
    for (const [host, connector] of this.imageHosts) if (connector === old) { if (next) this.imageHosts.set(host, next); else this.imageHosts.delete(host) }
    for (const kept of [this.cache, this.pageLists]) for (const key of kept.keys()) if (key.startsWith(`${id}:`)) kept.delete(key)
  }

  /** Works of the library show their covers before anything else was asked of their site: a cover can lie on a host of its own. */
  noteWorks({ followed, series }: Pick<Library, 'followed' | 'series'>): void {
    for (const work of [...followed, ...series.flatMap((entry) => entry.web ?? [])]) {
      const connector = this.connector(work.sourceId)
      if (connector) this.noteImages(connector, [work.thumbnail])
    }
  }

  /** Works whose own page turned out to be explicit: gone from every later listing. */
  private readonly refused = new Set<string>()

  private clean(listing: SourceListing, fresh = true): SourceListing {
    const items = listing.items.filter((item) => !this.refused.has(item.url) && !isExplicitWork(item)).map((item) => this.told.add(item))
    this.numbers?.list(items, fresh)
    return { ...listing, items }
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
    return [...this.connectors.values()].map(({ info }) => (this.closed.has(info.id) ? { ...info, closed: true as const } : info))
  }

  /** The sites that a library can ask about its own works, in the same order. */
  libraries(): VolumeSite[] {
    return [...this.connectors.values()].flatMap(({ info, library }) => (library && !this.closed.has(info.id) ? [library] : []))
  }

  /** One page of a site's works; `only` leaves the novels of a site that has both. */
  async browse(sourceId: string, page: number, only?: 'novel'): Promise<LookupResult<SourceListing>> {
    const connector = this.connector(sourceId)
    if (!connector) return siteFailure('no-site')
    return this.run(sourceId, async () => {
      const found = await connector.browse(page, connector.info.alsoNovels ? only : undefined)
      // Every site begins with works. Later pages can lie behind its last one, and not every site with novels has some.
      if (page <= 1 && !only && !found.items.length) throw new LookupError('other-page')
      const listing = this.clean(found)
      this.noteImages(connector, listing.items.map((item) => item.thumbnail))
      return listing
    })
  }

  async search(sourceId: string, query: string, only?: 'novel', page = 1): Promise<LookupResult<SourceListing>> {
    const connector = this.connector(sourceId)
    if (!connector) return siteFailure('no-site')
    return this.run(sourceId, async () => {
      const listing = this.clean(await connector.search(query, connector.info.alsoNovels ? only : undefined, page >= 1 ? Math.floor(page) : 1))
      this.noteImages(connector, listing.items.map((item) => item.thumbnail))
      return listing
    })
  }

  /** Never start a background request at a foreign address, on a closed site or ahead of another request. */
  eligible(site: SourceId, url: string): boolean {
    const connector = this.connector(site)
    return !!connector?.firstPage && !this.closed.has(site) && !this.refused.has(url) &&
      url.startsWith(connector.info.baseUrl.replace(/\/$/, '') + '/') && URL.canParse(url)
  }

  mayAsk(site: SourceId, url: string): boolean {
    return this.eligible(site, url) && !this.waitingFor.get(site) &&
      !this.pictures?.waitingFor((address) => this.connectorForHost(address)?.info.id === site)
  }

  /** The address that `chapterNumber` asks: what a site closes to programs is said of that one. */
  workPlace(site: SourceId, url: string): string {
    try { return this.connector(site)?.workPlace?.(url) ?? url } catch { return url }
  }

  /** Nobody waits for the answer, so what is fetched ahead need not stop for it (see busy). */
  async chapterNumber(site: SourceId, url: string, signal: AbortSignal): Promise<number | null> {
    if (!this.mayAsk(site, url)) throw new LookupError('cancelled')
    this.waitingFor.set(site, (this.waitingFor.get(site) ?? 0) + 1)
    try {
      const work = await this.connector(site)!.firstPage!(url, signal)
      if (isNoWork(work)) return null
      if (isExplicitWork(work)) { this.refused.add(url); return null }
      return openNumber(work)
    } finally {
      this.waitingFor.set(site, this.waitingFor.get(site)! - 1)
    }
  }

  async details(sourceId: string, url: string): Promise<LookupResult<SourceMangaDetails>> {
    const connector = this.connector(sourceId)
    if (!connector) return siteFailure('no-site')
    const key = `${sourceId}:${url}`
    const cached = this.cache.get(key)
    if (cached && ageOf(cached) < this.cacheTtlMs) return { ok: true, value: cached.value }
    const result = await this.run(sourceId, async () => {
      const work = await connector.details(url)
      if (isNoWork(work)) throw new LookupError('other-page')
      if (!isExplicitWork(work)) return work
      this.refused.add(url)
      throw new LookupError('explicit')
    })
    if (result.ok) {
      this.numbers?.learn(url, openNumber(result.value))
      this.told.add(result.value)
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
    if (!connector) return siteFailure('no-site')
    return this.run(sourceId, async () => this.clean(await (connector.newest?.() ?? connector.browse(1))))
  }

  /** What is read most on a site, the first of them first: at most forty. Empty where the site does not say. It is asked once a day. */
  async mostRead(sourceId: string): Promise<LookupResult<SourceListing>> {
    const connector = this.connector(sourceId)
    if (!connector) return siteFailure('no-site')
    const listed = (items: SourceMangaSummary[], fresh = true): SourceListing => {
      this.noteImages(connector, items.map((item) => item.thumbnail))
      const { items: clean } = this.clean({ items, hasMore: false, page: 1 }, fresh)
      return { items: clean.slice(0, MOST_READ), hasMore: false, page: 1 }
    }
    if (!connector.mostRead) return { ok: true, value: listed([]) }
    const { baseUrl } = connector.info
    const kept = this.popular.get(sourceId) ?? await this.keptPopular?.get(sourceId)
    const age = kept?.baseUrl === baseUrl ? Date.now() - kept.at : Infinity
    if (kept && age >= 0 && age < MOST_READ_MS) return { ok: true, value: listed(kept.items, false) }
    const running = this.askingPopular.get(sourceId) ?? this.run(sourceId, async () => {
      const items = await connector.mostRead!().then((answer) => answer.items, (error: unknown) => {
        this.numbers?.trouble(connector.info.id, classifyError(error))
        if (NOT_THERE.has(classifyError(error))) throw error
        return []
      })
      const value = listed(items)
      const entry = { at: Date.now(), baseUrl, items: value.items }
      this.popular.set(sourceId, entry)
      void this.keptPopular?.keep(sourceId, entry)
      return value
    }).finally(() => { this.askingPopular.delete(sourceId) })
    this.askingPopular.set(sourceId, running)
    return running
  }

  /** Every chapter there is text. On a site with both, the chapter itself says so (SourceChapterPages.text). */
  isNovelSite(sourceId: string): boolean {
    return this.connector(sourceId)?.info.novels === true
  }

  /** The text of a novel's chapter: the copy on this PC first, then the site. */
  async novelChapter(sourceId: string, chapterUrl: string, options: { pin?: boolean } = {}): Promise<LookupResult<NovelText>> {
    const connector = this.connector(sourceId)
    const here = await this.texts?.get(chapterUrl)
    if (here) {
      if (connector) this.noteImages(connector, picturesIn(here))
      else for (const picture of picturesIn(here)) this.noteHost(picture)
      if (options.pin) {
        const refused = await this.savePictures(here, chapterUrl)
        if (refused) return siteFailure(refused)
        await this.texts?.pin(chapterUrl, here)
      } else if (await this.texts?.isSaved?.(chapterUrl)) void this.completeSaved(here, chapterUrl)
      return { ok: true, value: here }
    }
    if (!connector?.novelChapter) return siteFailure(connector ? 'not-found' : 'no-site')
    const answer = await this.run(sourceId, () => connector.novelChapter!(chapterUrl))
    if (answer.ok) {
      this.noteImages(connector, picturesIn(answer.value))
      const refused = options.pin ? await this.savePictures(answer.value, chapterUrl) : null
      // Not saved yet, but it need not be asked for a second time.
      if (refused) { await this.texts?.keep(chapterUrl, answer.value); return siteFailure(refused) }
      await (options.pin ? this.texts?.pin(chapterUrl, answer.value) : this.texts?.keep(chapterUrl, answer.value))
    }
    return answer
  }

  /**
   * Gets the pictures of a chapter that is being saved onto the disk, those that are not there yet. One that is gone, or
   * lies with somebody else who does not answer, is no reason to lose the text. When its own site keeps silent the answer
   * says why, and the chapter is not saved yet.
   */
  private async savePictures(text: NovelText, chapterUrl: string): Promise<LookupErrorCode | null> {
    const { texts } = this
    if (!texts?.savePicture) return null
    const wanted = [...new Set(picturesIn(text))]
    const silent = new Map<string, number>()
    let refused: LookupErrorCode | null = null
    const worker = async (): Promise<void> => {
      for (let url = wanted.shift(); url !== undefined && !refused; url = wanted.shift()) {
        const host = new URL(url).hostname
        if ((silent.get(host) ?? 0) >= PATIENCE || await texts.picture?.(url)) continue
        const picture = await this.fetchImageBytes(url, RANK.download).catch((error: unknown) => {
          const code = classifyError(error)
          if (code !== 'offline' && code !== 'timeout' && code !== 'rate-limited') return null
          if (hostMatches(chapterUrl, host)) refused ??= code
          else silent.set(host, (silent.get(host) ?? 0) + 1)
          return null
        })
        if (picture) await texts.savePicture!(url, picture.bytes)
      }
    }
    await Promise.all(Array.from({ length: PICTURES_AT_ONCE }, worker))
    return refused
  }

  /** Chapters whose pictures were looked for since the start. */
  private readonly completed = new Set<string>()
  /** Up to 1.9.5 a chapter was saved without its pictures: they are fetched when it is opened. */
  private async completeSaved(text: NovelText, chapterUrl: string): Promise<void> {
    if (this.completed.has(chapterUrl)) return
    this.completed.add(chapterUrl)
    await this.savePictures(text, chapterUrl).catch((error) => console.error('The pictures of a saved chapter could not be kept', error))
  }

  /**
   * A chapter's pages. A chapter on disk answers first, with or without a connection. `atOnce`: a list from earlier days
   * will do, for someone who wants to read now. `fresh`: the chapter is being downloaded, so the copy on disk does not count.
   * `ahead`: nobody has opened it yet.
   */
  async chapterPages(sourceId: string, chapterUrl: string, { atOnce = false, fresh = false, ahead = false }: { atOnce?: boolean; fresh?: boolean; ahead?: boolean } = {}): Promise<LookupResult<SourceChapterPages>> {
    if (fresh) return this.sitePages(sourceId, chapterUrl, atOnce, ahead)
    const onDisk = this.savedPages(chapterUrl).then((images): LookupResult<SourceChapterPages> | null => (images ? { ok: true, value: { chapterUrl, images } } : null))
    const soon = await inTime(onDisk, this.slowDriveMs)
    if (soon) return soon
    // From here on whoever has it first: a drive that sleeps needs some seconds, and a silent site a minute.
    const online = this.sitePages(sourceId, chapterUrl, atOnce, ahead)
    const first = await Promise.race([online, onDisk.then((found) => found ?? online)])
    return first.ok ? first : await onDisk ?? first
  }

  private async sitePages(sourceId: string, chapterUrl: string, atOnce: boolean, ahead: boolean): Promise<LookupResult<SourceChapterPages>> {
    const connector = this.connector(sourceId)
    if (!connector) return siteFailure('no-site')
    const key = `${sourceId}:${chapterUrl}`
    if (atOnce) await this.recall(key, connector, chapterUrl)
    const known = this.pageLists.get(key)
    if (known && !ahead) known.ahead = false
    const age = known ? ageOf(known) : Infinity
    if (known && age < PAGES_TTL_MS) return { ok: true, value: known.value }
    const asked = this.askPages(key, connector, chapterUrl, ahead)
    if (!known || !atOnce) return asked
    if (age >= PAGES_KNOWN_MS && !(await this.anyHere(known.value.images))) return asked
    void asked.then((fresh) => {
      if (fresh.ok && fresh.value.images.length && fresh.value.images.length !== known.value.images.length) this.onPagesChanged?.(fresh.value)
    })
    return { ok: true, value: known.value }
  }

  /** The list of a chapter from an earlier day, from the disk. */
  private async recall(key: string, connector: SourceConnector, chapterUrl: string, ahead = false): Promise<void> {
    if (this.pageLists.has(key)) return
    const kept = await this.lists?.read(chapterUrl)
    if (kept && !this.pageLists.has(key)) this.keepList(key, { ...kept, connector, ahead })
  }

  /** Where the pages of a chapter are, as far as that is known here; its site is not asked. For a novel's chapter whose text is here, the pictures in it. */
  async pagesHere(sourceId: string, chapterUrl: string, novel = false): Promise<string[] | null> {
    if (novel) {
      const text = await this.texts?.get(chapterUrl)
      return text ? picturesIn(text) : null
    }
    return (this.pageLists.get(`${sourceId}:${chapterUrl}`)?.value ?? (await this.lists?.read(chapterUrl))?.value)?.images ?? null
  }

  /** Get a picture of a chapter that nobody has opened yet onto the disk (keep-ahead.ts), when nobody waits for anything else. */
  async fetchAhead(sourceId: string, chapterUrl: string, url: string, signal: AbortSignal): Promise<void> {
    const connector = this.connector(sourceId)
    if (!connector) throw new LookupError('no-site')
    // Its list says which site the picture belongs to, and where to look when its address has stopped working.
    await this.recall(`${sourceId}:${chapterUrl}`, connector, chapterUrl, true)
    this.noteImages(connector, [url])
    await this.pictures?.ahead(url, signal)
  }

  private async anyHere(pictures: string[]): Promise<boolean> {
    return !!(await this.pictures?.sizes(pictures))?.some((size) => size)
  }

  private askPages(key: string, connector: SourceConnector, chapterUrl: string, ahead = false): Promise<LookupResult<SourceChapterPages>> {
    const running = this.asking.get(key) ?? this.run(connector.info.id, async () => {
      const value = await this.byKnownNames(key, await connector.chapterPages(chapterUrl))
      // A chapter without pages may be locked for now: it is asked for again.
      if (value.images.length) {
        this.keepList(key, { at: Date.now(), connector, value, ahead: this.pageLists.get(key)?.ahead ?? ahead })
        void this.lists?.write(value)
      }
      return value
    }).finally(() => { this.asking.delete(key) })
    this.asking.set(key, running)
    // Two may wait for the same answer.
    if (!ahead) void running.then(() => { const list = this.pageLists.get(key); if (list) list.ahead = false })
    return running
  }

  /**
   * Some sites hand out the same pictures under new addresses every time. The ones that are here go by the addresses they
   * came from: the chapter keeps those, or it could not be read without a connection any more, and what is still missing
   * of it is fetched from where it is now.
   */
  private async byKnownNames(key: string, value: SourceChapterPages): Promise<SourceChapterPages> {
    const { images } = value
    const old = images.length ? (this.pageLists.get(key)?.value ?? (await this.lists?.read(value.chapterUrl))?.value)?.images ?? [] : []
    if (old.length !== images.length || !old.every((url, index) => samePicture(url, images[index]))) return value
    if (old.every((url, index) => this.pictureName(url) === this.pictureName(images[index])) || !(await this.anyHere(old))) return value
    old.forEach((url, index) => { if (url !== images[index]) this.moved.set(url, images[index]) })
    return { ...value, images: old }
  }

  /** Remember a chapter's addresses. Pages that are still wanted under an older address are found at the new one. */
  private keepList(key: string, list: PageList): void {
    const old = this.pageLists.get(key)?.value.images ?? []
    const { images } = list.value
    this.noteImages(list.connector, images)
    this.pageLists.delete(key)
    // One that nobody has opened goes first: the reader may still need the others for their pictures.
    if (this.pageLists.size >= MAX_PAGE_LISTS) this.pageLists.delete(([...this.pageLists].find(([, entry]) => entry.ahead) ?? [...this.pageLists][0])[0])
    this.pageLists.set(key, list)
    // With another number of pages it is no longer clear which one is which.
    if (old.length !== images.length) return
    if (this.moved.size > MOST_MOVED) this.moved.clear()
    old.forEach((address, index) => {
      if (address === images[index]) return
      for (const [from, to] of this.moved) if (to === address) this.moved.set(from, images[index])
      this.moved.set(address, images[index])
    })
  }

  private async savedPages(chapterUrl: string): Promise<string[] | null> {
    const pages = await this.saved?.pages(chapterUrl)
    if (!pages?.length) return null
    for (const page of pages) this.noteHost(page)
    return pages
  }

  private noteHost(picture: string): void {
    try { this.savedHosts.add(new URL(picture).hostname) } catch { /* not an address */ }
  }

  /**
   * One request for an image, sent the way its site wants it. When the address of a page has stopped working (some sites
   * give out another server every quarter of an hour), the chapter is asked for again and the page taken from where it is now.
   */
  async openImage(url: string, request: { signal: AbortSignal; headers?: Record<string, string> }): Promise<Response> {
    if (this.fetchArt && isArt(url)) return this.fetchArt(url, request)
    const connector = this.connectorForHost(url)
    if (!connector?.openImage) throw new LookupError('not-found')
    const address = this.moved.get(url) ?? url
    const first = await connector.openImage(address, request).catch((error: unknown) => {
      if (request.signal.aborted) throw error
      return { error }
    })
    if (first instanceof Response && ![403, 404, 410].includes(first.status)) return first
    await this.renew([url, address], first instanceof Response ? RENEW_AFTER_MS : connector.pictureName ? REPLACE_AFTER_MS : Infinity)
    const now = this.moved.get(url) ?? address
    if (now !== address) return connector.openImage(now, request)
    if (first instanceof Response) return first
    throw first.error
  }

  /** Ask a chapter for its addresses again, when this picture belongs to a list that is not quite new. */
  private async renew(addresses: string[], after: number): Promise<void> {
    const entry = [...this.pageLists].find(([, list]) => addresses.some((address) => list.value.images.includes(address)))
    if (!entry || ageOf(entry[1]) < after) return
    const [key, list] = entry
    const fresh = await this.askPages(key, list.connector, list.value.chapterUrl, list.ahead)
    // Without an answer the chapter is not asked for again by every one of its pages.
    if (!fresh.ok || !fresh.value.images.length) list.at = Date.now()
  }

  /** Of these pictures, the ones that have to come from their site: the pages of a saved chapter are here. */
  notSaved(urls: string[]): string[] {
    return urls.filter((url) => !this.saved?.has(url))
  }

  /** What is known about the size of these images without asking a site: from the ones that are here, else from what their chapter's page says. */
  async pictureSizes(urls: string[]): Promise<KnownSize[]> {
    if (urls.some((url) => this.saved?.has(url))) return Promise.all(urls.map((url) => this.saved!.size(url)))
    const known = await this.pictures?.sizes(urls) ?? urls.map(() => null)
    const list = [...this.pageLists.values()].find(({ value }) => value.sizes && value.images[0] === urls[0])?.value
    const stated = new Map(list?.images.map((url, index) => [url, list.sizes![index]]))
    return urls.map((url, index) => {
      const size = stated.get(url)
      return known[index] ?? (size ? { ...size, stated: true } : null)
    })
  }

  /** What names an image, even when its site hands it out under another address each time. */
  pictureName(url: string): string {
    return this.connectorForHost(url)?.pictureName?.(url) ?? url
  }

  /**
   * One image (cover or chapter page): from a saved chapter, or fetched through the site's connector. `rank` = its place
   * in the line. A download never takes the page from the chapter it is about to replace.
   */
  async fetchImageBytes(url: string, rank?: number, options?: { signal?: AbortSignal; anew?: boolean }): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    if (!/^https?:\/\//i.test(url)) return null
    const here = rank === RANK.download ? null : await this.saved?.picture(url) ?? await this.texts?.picture?.(url)
    if (here) return here
    if (this.pictures) return this.pictures.bytes(url, rank, options)
    const connector = this.connectorForHost(url)
    if (!connector?.fetchImage) return null
    return connector.fetchImage(url)
  }

  /** One image (cover or chapter page) as a data: URL, fetched through the site's connector. */
  async imageData(url: string): Promise<LookupResult<string>> {
    if (!/^https?:\/\//i.test(url)) return siteFailure('not-found')
    return this.run(null, async () => {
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
    // The list the reader has open, or the one that is about to replace it: a page's number has to mean the same page there and here.
    for (const [key, { value }] of this.pageLists) if (value.chapterUrl === chapterUrl) {
      const asked = await this.asking.get(key)
      return asked?.ok && asked.value.images.length ? asked.value.images : value.images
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
    const hosts = new Set<string>([...this.imageHosts.keys(), ...this.savedHosts, ...(this.fetchArt ? [ART_HOST] : [])])
    for (const connector of this.connectors.values()) {
      for (const host of [...connector.imageHostSuffixes, ...connector.movedHosts ?? []]) hosts.add(host)
    }
    return [...hosts]
  }

  /**
   * One remote image as a Response, for the manga://web/ protocol host. `mayAsk` is false for a host no site has named
   * yet (after a restart): then only a picture that was fetched before is given, else null.
   */
  async webImageResponse(url: string, options: { width?: number; mayAsk?: boolean; ahead?: boolean } = {}): Promise<Response | null> {
    const here = await this.saved?.picture(url) ?? await this.texts?.picture?.(url)
    // A saved page may become a better one (upscaled), so the window asks for it again.
    if (here) return new Response(here.bytes, { status: 200, headers: { 'Content-Type': here.contentType, 'Content-Length': String(here.bytes.length), 'Cache-Control': 'no-cache' } })
    // Nobody waits for it: it is fetched after everything else, and lies on the disk then.
    if (options.ahead && options.mayAsk !== false) await this.pictures?.ahead(url, new AbortController().signal).catch((error) => { throw error instanceof NoPicture ? new LookupError('rate-limited') : error })
    if (this.pictures) return this.pictures.response(url, options)
    if (options.mayAsk === false) return null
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
      for (const connector of this.connectors.values()) {
        if ([...connector.imageHostSuffixes, ...connector.movedHosts ?? []].some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) return connector
      }
    } catch {
      /* fall through to the first connector */
    }
    return [...this.connectors.values()][0] ?? null
  }

  /** Somebody waits for a page of a site, or got one a moment ago. */
  busy = (): boolean => this.waiting > 0 || performance.now() - this.cameAt < this.calmMs

  /** `site`: which one is asked, null for a picture of any. */
  private async run<T>(site: string | null, work: () => Promise<T>): Promise<LookupResult<T>> {
    this.waiting++
    if (site) {
      this.waitingFor.set(site, (this.waitingFor.get(site) ?? 0) + 1)
      this.numbers?.makeWay(site as SourceId)
    }
    // Pictures of chapters that nobody has opened yet leave the line to it.
    this.pictures?.makeWay()
    try {
      const value = await work()
      if (site) this.onAnswer?.(null)
      return { ok: true, value }
    } catch (error) {
      const code = classifyError(error)
      if (site) this.numbers?.trouble(site as SourceId, code)
      if (site) this.onAnswer?.(code)
      if (site && this.closed.has(site) && !OWN_WORD.has(code)) return siteFailure('closed')
      return siteFailure(code, error instanceof LookupError ? error.movedTo : undefined)
    } finally {
      if (site) this.waitingFor.set(site, this.waitingFor.get(site)! - 1)
      this.waiting--
      this.cameAt = performance.now()
    }
  }
}

/** What it brings within this time, else null. */
const inTime = <T>(work: Promise<T | null>, ms: number): Promise<T | null> => {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([work, new Promise<null>((done) => { timer = setTimeout(() => done(null), ms) })]).finally(() => clearTimeout(timer))
}

/**
 * What answers at an address is not always the site any more: its domain ran out and is for sale, or it was rebuilt. Such a
 * page has a headline, and nothing of what the page of a work has, also when no chapter came out so far.
 */
const isNoWork = ({ chapters, thumbnail, author, artist, genres, status }: SourceMangaDetails): boolean =>
  !chapters.length && !thumbnail && !author && !artist && !genres.length && status === 'unknown'

/** True when `host` belongs to the site that serves `baseUrl` (or its subdomains). */
function hostMatches(baseUrl: string, host: string): boolean {
  try {
    const baseHost = new URL(baseUrl).hostname
    return host === baseHost || host.endsWith(`.${baseHost}`) || baseHost.endsWith(`.${host}`)
  } catch {
    return false
  }
}

/** The type of an image by its own bytes, when the server sends none. */
function sniffMime(bytes: Uint8Array): string {
  const kind = pictureKind(bytes)
  return kind ? PICTURE_TYPES[kind] : 'application/octet-stream'
}

/**
 * MangaDex in the main process: the fallback source of per-volume covers.
 *
 *  - MangaDexClient talks to https://api.mangadex.org through net.fetch (or a fake
 *    fetch in tests) with a generic User-Agent, a timeout on every request, at most
 *    ~3 requests per second, and backoff when MangaDex answers 429.
 *  - MangaDexService picks the manga (the AniList link first, then the title), chooses
 *    one cover per volume (Japanese, then English, then any), downloads the 512 px
 *    variant (falling back to the full image), and stores it through CoverStore.
 *    Search and cover responses are cached in userData.
 *
 * No Electron imports here, so the whole file can be unit-tested with a fake fetch.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  MANGADEX_API,
  MANGADEX_CACHE_MS,
  MANGADEX_COVERS_CACHE_MS,
  MANGADEX_MIN_INTERVAL_MS,
  MANGADEX_UPLOADS,
  chooseCoverPerVolume,
  chooseMangaDexVolumeSplit,
  mangaDexLanguage,
  mapMangaDexAggregate,
  mapMangaDexCovers,
  mapMangaDexSearch,
  pickMangaDexManga,
  type MangaDexAggregateVolume,
  type MangaDexCover,
  type MangaDexFillInput,
  type MangaDexFillResult,
  type MangaDexManga,
  type MangaDexSplitFound,
  type MangaDexSharpenInput,
  type MangaDexSharpenResult,
  type MangaDexSplitInput
} from '../shared/mangadex'
import { humanizeTitle, lookupFailure, normalizeTitle, type LookupErrorCode, type LookupResult } from '../shared/online'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'
import { imageExtension, type CoverStore } from './covers'
import { classifyError, LookupError } from './lookup'

export type MangaDexFetcher = (
  url: string,
  init: { signal: AbortSignal; method?: string; headers: Record<string, string> }
) => Promise<Response>

/** A generic product name; MangaDex asks clients not to send personal information. */
const USER_AGENT = 'MangaShelf/1.1'
const MAX_JSON = 8 * 1024 * 1024
const MAX_IMAGE = 15 * 1024 * 1024
const MAX_PAGES = 5
/** Width of the copies MangaDex serves for quick loading. */
const SMALL_COVER = 512

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

const wait = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new LookupError('cancelled'))
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  const onAbort = () => { clearTimeout(timer); reject(new LookupError('cancelled')) }
  signal?.addEventListener('abort', onAbort, { once: true })
})

export interface MangaDexClientOptions {
  fetch: MangaDexFetcher
  apiBase?: string
  uploadsBase?: string
  /** Per-request timeout. */
  timeoutMs?: number
  /** Minimum gap between request starts (default 350 ms ≈ 3 requests/second). */
  minIntervalMs?: number
  /** Retries after a 429 or a 5xx answer. */
  maxRetries?: number
  /** First backoff pause; doubles each retry. */
  backoffMs?: number
  /** Test seams. */
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

/** MangaDex API and image requests, throttled and retried. */
export class MangaDexClient {
  private readonly fetcher: MangaDexFetcher
  private readonly apiBase: string
  private readonly uploadsBase: string
  private readonly timeoutMs: number
  private readonly minIntervalMs: number
  private readonly maxRetries: number
  private readonly backoffMs: number
  private readonly now: () => number
  private readonly pause: (ms: number, signal?: AbortSignal) => Promise<void>
  private chain: Promise<unknown> = Promise.resolve()
  private lastStart = Number.NEGATIVE_INFINITY

  constructor(options: MangaDexClientOptions) {
    this.fetcher = options.fetch
    this.apiBase = (options.apiBase ?? MANGADEX_API).replace(/\/+$/, '')
    // A fake local server serves the API and the cover files from one origin.
    this.uploadsBase = (options.uploadsBase ?? (options.apiBase ? this.apiBase : MANGADEX_UPLOADS)).replace(/\/+$/, '')
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.minIntervalMs = options.minIntervalMs ?? MANGADEX_MIN_INTERVAL_MS
    this.maxRetries = options.maxRetries ?? 2
    this.backoffMs = options.backoffMs ?? 1500
    this.now = options.now ?? Date.now
    this.pause = options.sleep ?? wait
  }

  /** One request at a time, with `minIntervalMs` between starts (the MangaDex limit). */
  private withSlot<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const run = this.chain.then(async () => {
      // Never longer than the gap itself: a clock that was set back in between would hold every request for hours.
      const waitMs = Math.min(this.minIntervalMs, this.lastStart + this.minIntervalMs - this.now())
      if (waitMs > 0) await this.pause(waitMs, signal)
      if (signal?.aborted) throw new LookupError('cancelled')
      this.lastStart = this.now()
      return work()
    })
    this.chain = run.then(() => undefined, () => undefined)
    return run
  }

  private async request(
    url: string,
    maxBytes: number,
    accept: string,
    signal?: AbortSignal,
    timeoutMs = this.timeoutMs
  ): Promise<{ status: number; bytes: Uint8Array }> {
    for (let attempt = 0; ; attempt++) {
      const timeout = AbortSignal.timeout(timeoutMs)
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
      let response: Response
      let bytes: Uint8Array
      try {
        response = await this.withSlot(() => this.fetcher(url, {
          method: 'GET',
          headers: { 'User-Agent': USER_AGENT, Accept: accept },
          signal: combined
        }), signal)
        const length = Number(response.headers.get('content-length'))
        if (length > maxBytes) throw new LookupError('server')
        bytes = new Uint8Array(await response.arrayBuffer())
        if (bytes.length > maxBytes) throw new LookupError('server')
      } catch (error) {
        if (error instanceof LookupError) throw error
        if (signal?.aborted) throw new LookupError('cancelled')
        if (timeout.aborted) throw new LookupError('timeout')
        throw new LookupError(classifyError(error))
      }
      if (response.status === 429) {
        if (attempt < this.maxRetries) {
          const retryAfter = Number(response.headers.get('retry-after'))
          const pause = Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter, 120) * 1000
            : this.backoffMs * 2 ** attempt
          await this.pause(pause, signal)
          continue
        }
        throw new LookupError('rate-limited')
      }
      if (response.status >= 500 && attempt < this.maxRetries) {
        await this.pause(this.backoffMs * 2 ** attempt, signal)
        continue
      }
      return { status: response.status, bytes }
    }
  }

  private async json<T>(url: string, map: (body: unknown) => T, signal?: AbortSignal): Promise<T> {
    const { status, bytes } = await this.request(url, MAX_JSON, 'application/json', signal)
    if (status === 404) throw new LookupError('not-found')
    if (status === 401 || status === 403) throw new LookupError('not-found')
    if (status !== 200) throw new LookupError('server')
    let body: unknown = null
    try {
      body = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      throw new LookupError('server')
    }
    if (record(body)?.result === 'error') throw new LookupError('not-found')
    return map(body)
  }

  /** Manga search by title (MangaDex matches titles and alternative titles). */
  searchManga(term: string, signal?: AbortSignal): Promise<MangaDexManga[]> {
    const query = new URLSearchParams({
      title: term.slice(0, 200),
      limit: '10',
      'order[relevance]': 'desc'
    })
    return this.json(`${this.apiBase}/manga?${query}`, mapMangaDexSearch, signal)
  }

  /** Every cover of one manga, volume order, all locales. */
  async mangaCovers(mangaId: string, signal?: AbortSignal): Promise<MangaDexCover[]> {
    const covers: MangaDexCover[] = []
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({
        'manga[]': mangaId,
        limit: '100',
        offset: String(page * 100),
        'order[volume]': 'asc'
      })
      const body = await this.rawJson(`${this.apiBase}/cover?${query}`, signal)
      covers.push(...mapMangaDexCovers(body))
      const total = Math.max(0, Number(record(body)?.total) || 0)
      if (total <= (page + 1) * 100) break
    }
    return covers
  }

  /**
   * Volume → chapters of one manga. `language` null asks for every language at
   * once; a language code narrows the answer to that translation.
   */
  async mangaAggregate(mangaId: string, language: string | null, signal?: AbortSignal): Promise<MangaDexAggregateVolume[]> {
    const query = new URLSearchParams()
    if (language) query.set('translatedLanguage[]', language)
    const suffix = query.size ? `?${query}` : ''
    const body = await this.rawJson(`${this.apiBase}/manga/${encodeURIComponent(mangaId)}/aggregate${suffix}`, signal)
    return mapMangaDexAggregate(body)
  }

  private async rawJson(url: string, signal?: AbortSignal): Promise<unknown> {
    const { status, bytes } = await this.request(url, MAX_JSON, 'application/json', signal)
    if (status === 404) throw new LookupError('not-found')
    if (status === 401 || status === 403) throw new LookupError('not-found')
    if (status !== 200) throw new LookupError('server')
    try {
      const body: unknown = JSON.parse(new TextDecoder().decode(bytes))
      if (record(body)?.result === 'error') throw new LookupError('not-found')
      return body
    } catch (error) {
      if (error instanceof LookupError) throw error
      throw new LookupError('server')
    }
  }

  private coverUrl(mangaId: string, fileName: string, thumb: boolean): string {
    const suffix = thumb ? '.512.jpg' : ''
    return `${this.uploadsBase}/covers/${encodeURIComponent(mangaId)}/${encodeURIComponent(fileName)}${suffix}`
  }

  /** The 512 px cover image, or the full image when MangaDex has no thumbnail. */
  async coverBytes(mangaId: string, fileName: string, signal?: AbortSignal): Promise<Uint8Array | null> {
    const thumb = await this.request(this.coverUrl(mangaId, fileName, true), MAX_IMAGE, 'image/*', signal)
    if (thumb.status === 200 && imageExtension(thumb.bytes)) return thumb.bytes
    if (thumb.status !== 404 && thumb.status !== 403) return null
    const full = await this.request(this.coverUrl(mangaId, fileName, false), MAX_IMAGE, 'image/*', signal)
    return full.status === 200 && imageExtension(full.bytes) ? full.bytes : null
  }

  /** The cover as it was uploaded, often several megabytes. */
  async fullCover(mangaId: string, fileName: string, signal?: AbortSignal): Promise<Uint8Array | null> {
    const { status, bytes } = await this.request(this.coverUrl(mangaId, fileName, false), MAX_IMAGE * 2, 'image/*', signal, 60_000)
    return status === 200 && imageExtension(bytes) ? bytes : null
  }
}

/* ---------- userData cache ---------- */

interface SearchCacheEntry {
  fetchedAt: number
  mangas: MangaDexManga[]
}

interface CoversCacheEntry {
  fetchedAt: number
  covers: MangaDexCover[]
}

interface AggregateCacheEntry {
  fetchedAt: number
  volumes: MangaDexAggregateVolume[]
}

interface CacheFile {
  version: 1
  searches: Record<string, SearchCacheEntry>
  covers: Record<string, CoversCacheEntry>
  aggregates: Record<string, AggregateCacheEntry>
}

const emptyCache = (): CacheFile => ({ version: 1, searches: {}, covers: {}, aggregates: {} })
const MAX_CACHE_ENTRIES = 80

export interface MangaDexServiceOptions {
  directory: string
  client: MangaDexClient
  covers?: CoverStore
  /** Cuts a full-size cover to what the app keeps (Electron does the work). */
  prepareCover?: (bytes: Uint8Array, spineRight: boolean) => { bytes: Uint8Array; width: number } | null
  now?: () => number
  onError?: (error: unknown) => void
}

/** Cover lookup, cache and storage; one instance per app run. */
export class MangaDexService {
  private readonly directory: string
  private readonly client: MangaDexClient
  private readonly covers?: CoverStore
  private readonly prepareCover: MangaDexServiceOptions['prepareCover']
  private readonly now: () => number
  private readonly onError: (error: unknown) => void
  private cache: CacheFile = emptyCache()

  constructor(options: MangaDexServiceOptions) {
    this.directory = options.directory
    this.client = options.client
    this.covers = options.covers
    this.prepareCover = options.prepareCover
    this.now = options.now ?? Date.now
    this.onError = options.onError ?? ((error) => console.error('MangaDex lookup failed', error))
    this.cache = this.readCache()
  }

  readonly cacheFile = (): string => join(this.directory, 'mangadex-cache.json')

  private readCache(): CacheFile {
    const file = this.cacheFile()
    if (!existsSync(file)) return emptyCache()
    try {
      const value = record(JSON.parse(readTextWithRetry(file)))
      if (!value || value.version !== 1) return emptyCache()
      const cache = emptyCache()
      const searches = record(value.searches) ?? {}
      for (const [key, entry] of Object.entries(searches)) {
        const item = record(entry)
        const fetchedAt = Number(item?.fetchedAt)
        if (!item || !Array.isArray(item.mangas) || !Number.isFinite(fetchedAt) || fetchedAt < 0) continue
        const mangas: MangaDexManga[] = []
        for (const raw of item.mangas) {
          const manga = pickMangaDexMangaFromCache(raw)
          if (manga) mangas.push(manga)
        }
        if (mangas.length) cache.searches[key.slice(0, 160)] = { fetchedAt, mangas: mangas.slice(0, 10) }
      }
      const covers = record(value.covers) ?? {}
      for (const [key, entry] of Object.entries(covers)) {
        const item = record(entry)
        const fetchedAt = Number(item?.fetchedAt)
        if (!item || !Array.isArray(item.covers) || !Number.isFinite(fetchedAt) || fetchedAt < 0) continue
        const list: MangaDexCover[] = []
        for (const raw of item.covers) {
          const cover = normalizeCachedCover(raw)
          if (cover) list.push(cover)
        }
        cache.covers[key.slice(0, 64)] = { fetchedAt, covers: list.slice(0, 600) }
      }
      const aggregates = record(value.aggregates) ?? {}
      for (const [key, entry] of Object.entries(aggregates)) {
        const item = record(entry)
        const fetchedAt = Number(item?.fetchedAt)
        if (!item || !Array.isArray(item.volumes) || !Number.isFinite(fetchedAt) || fetchedAt < 0) continue
        const volumes: MangaDexAggregateVolume[] = []
        for (const raw of item.volumes) {
          const volume = normalizeCachedAggregateVolume(raw)
          if (volume) volumes.push(volume)
        }
        cache.aggregates[key.slice(0, 80)] = { fetchedAt, volumes: volumes.slice(0, 2000) }
      }
      return cache
    } catch (error) {
      if (!isMissingError(error)) console.error('The MangaDex cache could not be read; it will be rebuilt', error)
      return emptyCache()
    }
  }

  private persistCache(): void {
    try {
      const searches = Object.entries(this.cache.searches)
      if (searches.length > MAX_CACHE_ENTRIES) {
        searches.sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
        this.cache.searches = Object.fromEntries(searches.slice(0, MAX_CACHE_ENTRIES))
      }
      const covers = Object.entries(this.cache.covers)
      if (covers.length > MAX_CACHE_ENTRIES) {
        covers.sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
        this.cache.covers = Object.fromEntries(covers.slice(0, MAX_CACHE_ENTRIES))
      }
      const aggregates = Object.entries(this.cache.aggregates)
      if (aggregates.length > MAX_CACHE_ENTRIES) {
        aggregates.sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
        this.cache.aggregates = Object.fromEntries(aggregates.slice(0, MAX_CACHE_ENTRIES))
      }
      writeTextDurablySync(this.cacheFile(), JSON.stringify(this.cache), {
        backupGenerations: 2,
        validate: (textValue) => {
          try {
            const value = record(JSON.parse(textValue))
            return !!value && value.version === 1
          } catch {
            return false
          }
        }
      })
    } catch (error) {
      this.onError(error)
    }
  }

  private searchKey(title: string): string {
    return normalizeTitle(title).slice(0, 120)
  }

  private cachedSearch(title: string): MangaDexManga[] | null {
    const key = this.searchKey(title)
    const entry = key ? this.cache.searches[key] : undefined
    if (!entry || this.now() - entry.fetchedAt > MANGADEX_CACHE_MS) return null
    return entry.mangas
  }

  private storeSearch(title: string, mangas: MangaDexManga[]): void {
    const key = this.searchKey(title)
    if (!key) return
    this.cache.searches[key] = { fetchedAt: this.now(), mangas: mangas.slice(0, 10) }
    this.persistCache()
  }

  private cachedCovers(mangaId: string, wanted: readonly number[]): MangaDexCover[] | null {
    const entry = this.cache.covers[mangaId]
    if (!entry || this.now() - entry.fetchedAt > MANGADEX_COVERS_CACHE_MS) return null
    // A stale list that cannot answer the request is fetched again: the manga may
    // have gained the volume since the cache was written.
    const found = new Set(entry.covers.map((cover) => cover.volume))
    return wanted.every((volume) => found.has(volume)) ? entry.covers : null
  }

  private storeCovers(mangaId: string, covers: MangaDexCover[]): void {
    this.cache.covers[mangaId] = { fetchedAt: this.now(), covers: covers.slice(0, 600) }
    this.persistCache()
  }

  private aggregateKey(mangaId: string, language: string | null): string {
    return `${mangaId}:${language ?? 'all'}`
  }

  private cachedAggregate(mangaId: string, language: string | null): MangaDexAggregateVolume[] | null {
    const entry = this.cache.aggregates[this.aggregateKey(mangaId, language)]
    if (!entry || this.now() - entry.fetchedAt > MANGADEX_COVERS_CACHE_MS) return null
    return entry.volumes
  }

  private storeAggregate(mangaId: string, language: string | null, volumes: MangaDexAggregateVolume[]): void {
    this.cache.aggregates[this.aggregateKey(mangaId, language)] = {
      fetchedAt: this.now(),
      volumes: volumes.slice(0, 2000)
    }
    this.persistCache()
  }

  /**
   * Chapter-to-volume split from MangaDex's aggregate endpoint. The English
   * translation and the all-language answer are both read and the most complete
   * consistent one wins. Returns null when the data fails the sanity checks.
   */
  async findVolumeSplit(input: MangaDexSplitInput, signal?: AbortSignal): Promise<LookupResult<MangaDexSplitFound | null>> {
    const chapterNumbers = [...new Set(
      input.chapterNumbers.filter((number) => Number.isFinite(number) && number >= 0 && number <= 99999)
    )].slice(0, 5000)
    if (!chapterNumbers.length) return { ok: true, value: null }
    try {
      let mangas = this.cachedSearch(input.title)
      if (!mangas) {
        mangas = await this.client.searchManga(humanizeTitle(input.title).slice(0, 100), signal)
        if (!mangas.length && input.folderName && normalizeTitle(input.folderName) !== normalizeTitle(input.title)) {
          mangas = await this.client.searchManga(humanizeTitle(input.folderName).slice(0, 100), signal)
        }
        this.storeSearch(input.title, mangas)
      }
      const match = pickMangaDexManga(mangas, {
        title: input.title,
        folderName: input.folderName,
        aliases: input.aliases,
        anilistId: input.anilistId
      })
      if (!match) return { ok: true, value: null }

      const sources: MangaDexAggregateVolume[][] = []
      let lastError: LookupErrorCode | null = null
      for (const language of ['en', null] as const) {
        try {
          let volumes = this.cachedAggregate(match.manga.id, language)
          if (!volumes) {
            volumes = await this.client.mangaAggregate(match.manga.id, language, signal)
            this.storeAggregate(match.manga.id, language, volumes)
          }
          if (volumes.length) sources.push(volumes)
        } catch (error) {
          const code = classifyError(error, signal?.aborted)
          if (code === 'cancelled') throw error
          lastError = code
          // Offline, slow or throttled: asking the second variant only repeats the wait.
          if (code === 'offline' || code === 'timeout' || code === 'rate-limited') break
        }
      }
      if (!sources.length) return lastError ? lookupFailure(lastError) : { ok: true, value: null }
      const split = chooseMangaDexVolumeSplit(sources, chapterNumbers, input.numbered === true)
      if (!split) return { ok: true, value: null }
      return {
        ok: true,
        value: {
          volumeMap: split.volumeMap,
          volumes: split.volumes,
          chapters: split.chapters,
          mangaId: match.manga.id,
          mangaTitle: match.manga.title,
          ...mangaDexLanguage(match.manga.language)
        }
      }
    } catch (error) {
      return lookupFailure(classifyError(error, signal?.aborted))
    }
  }

  /**
   * Replace covers that are MangaDex's 512-pixel copies by the full pictures. Only a
   * JPEG exactly that wide is touched, so other covers stay as they are.
   */
  async sharpenCovers(input: MangaDexSharpenInput, signal?: AbortSignal): Promise<LookupResult<MangaDexSharpenResult>> {
    const store = this.covers
    const prepare = this.prepareCover
    if (!store || !prepare) return lookupFailure('server')
    const small: number[] = []
    for (const volume of input.volumes) if (await store.jpegWidth(input.files[String(volume)] ?? '') === SMALL_COVER) small.push(volume)
    const covers: Record<string, string> = {}
    if (!small.length) return { ok: true, value: { covers, small: 0 } }
    try {
      let mangas = this.cachedSearch(input.title)
      if (!mangas) {
        mangas = await this.client.searchManga(humanizeTitle(input.title).slice(0, 100), signal)
        this.storeSearch(input.title, mangas)
      }
      const match = pickMangaDexManga(mangas, input)
      if (!match) return { ok: true, value: { covers, small: 0 } }
      let listed = this.cachedCovers(match.manga.id, small)
      if (!listed) {
        listed = await this.client.mangaCovers(match.manga.id, signal)
        this.storeCovers(match.manga.id, listed)
      }
      const chosen = chooseCoverPerVolume(listed)
      await Promise.all(small.map(async (volume) => {
        const cover = chosen.get(volume)
        const bytes = cover && await this.client.fullCover(match.manga.id, cover.fileName, signal).catch((error) => {
          if (classifyError(error) === 'rate-limited' || classifyError(error) === 'offline') throw error
          return null
        })
        const ready = bytes && prepare(bytes, cover.locale === 'ja')
        if (ready && ready.width > SMALL_COVER) covers[String(volume)] = await store.importBytes(input.seriesId, volume, ready.bytes)
      }))
      return { ok: true, value: { covers, small: small.length } }
    } catch (error) {
      return Object.keys(covers).length ? { ok: true, value: { covers, small: small.length } } : lookupFailure(classifyError(error, signal?.aborted))
    }
  }

  /**
   * Fill the given (already cover-less) volumes from MangaDex. Never throws and
   * stores only images that are real pictures. Failures leave the series unchanged.
   */
  async fillMissingCovers(input: MangaDexFillInput, signal?: AbortSignal): Promise<LookupResult<MangaDexFillResult>> {
    const wanted = [...new Set(input.volumes.filter((volume) => Number.isInteger(volume) && volume >= 1 && volume <= 9999))]
      .sort((a, b) => a - b)
    if (!wanted.length) {
      return { ok: true, value: { mangaId: '', mangaTitle: '', covers: {}, failed: 0 } }
    }
    if (!this.covers) return lookupFailure('server')
    try {
      let mangas = this.cachedSearch(input.title)
      if (!mangas) {
        mangas = await this.client.searchManga(humanizeTitle(input.title).slice(0, 100), signal)
        if (!mangas.length && input.folderName && normalizeTitle(input.folderName) !== normalizeTitle(input.title)) {
          mangas = await this.client.searchManga(humanizeTitle(input.folderName).slice(0, 100), signal)
        }
        if (mangas.length) this.storeSearch(input.title, mangas)
        else this.storeSearch(input.title, [])
      }
      const match = pickMangaDexManga(mangas, {
        title: input.title,
        folderName: input.folderName,
        aliases: input.aliases,
        anilistId: input.anilistId
      })
      if (!match) return lookupFailure('not-found')

      let covers = this.cachedCovers(match.manga.id, wanted)
      if (!covers) {
        covers = await this.client.mangaCovers(match.manga.id, signal)
        this.storeCovers(match.manga.id, covers)
      }
      const chosen = chooseCoverPerVolume(covers)
      const stored: Record<string, string> = {}
      let failed = 0
      let lastError: LookupErrorCode | null = null
      for (const volume of wanted) {
        const cover = chosen.get(volume)
        if (!cover) {
          failed++
          continue
        }
        try {
          const bytes = await this.client.coverBytes(match.manga.id, cover.fileName, signal)
          if (!bytes) {
            failed++
            continue
          }
          stored[String(volume)] = await this.covers.importBytes(input.seriesId, volume, bytes)
        } catch (error) {
          const code = classifyError(error, signal?.aborted)
          if (code === 'cancelled') throw error
          lastError = code
          failed++
          // Offline or throttled: stop instead of waiting for every remaining cover.
          if (code === 'offline' || code === 'rate-limited') {
            failed += wanted.length - Object.keys(stored).length - failed
            break
          }
        }
      }
      if (!Object.keys(stored).length) return lookupFailure(lastError ?? 'not-found')
      return {
        ok: true,
        value: {
          mangaId: match.manga.id,
          mangaTitle: match.manga.title,
          covers: stored,
          failed,
          ...mangaDexLanguage(match.manga.language)
        }
      }
    } catch (error) {
      return lookupFailure(classifyError(error, signal?.aborted))
    }
  }
}

/* ---------- cache entry narrowing ---------- */

function pickMangaDexMangaFromCache(raw: unknown): MangaDexManga | null {
  const item = record(raw)
  if (!item) return null
  const id = typeof item.id === 'string' ? item.id : ''
  const title = typeof item.title === 'string' ? item.title : ''
  const altTitles = Array.isArray(item.altTitles) ? item.altTitles.filter((name): name is string => typeof name === 'string') : []
  const anilistId = Number(item.anilistId)
  const year = Number(item.year)
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id) || !title) return null
  return {
    id,
    title: title.slice(0, 200),
    altTitles: altTitles.map((name) => name.slice(0, 200)).slice(0, 20),
    anilistId: Number.isSafeInteger(anilistId) && anilistId > 0 ? anilistId : null,
    year: Number.isInteger(year) && year > 1800 && year < 3000 ? year : null,
    ...mangaDexLanguage(item.language)
  }
}

function normalizeCachedCover(raw: unknown): MangaDexCover | null {
  const item = record(raw)
  if (!item) return null
  const volume = Number(item.volume)
  const fileName = typeof item.fileName === 'string' ? item.fileName : ''
  const locale = typeof item.locale === 'string' ? item.locale : 'unknown'
  if (!Number.isFinite(volume) || volume <= 0 || volume > 9999) return null
  if (!/^[A-Za-z0-9_.-]{1,160}$/.test(fileName) || fileName.includes('..')) return null
  return { volume, locale: locale.slice(0, 20), fileName }
}

function normalizeCachedAggregateVolume(raw: unknown): MangaDexAggregateVolume | null {
  const item = record(raw)
  if (!item) return null
  const volume = Number(item.volume)
  if (!Number.isInteger(volume) || volume < 1 || volume > 9999) return null
  if (!Array.isArray(item.chapters)) return null
  const chapters = [...new Set(
    item.chapters.filter((chapter): chapter is number => typeof chapter === 'number' && Number.isFinite(chapter) && chapter >= 0 && chapter <= 99999)
  )].sort((a, b) => a - b)
  return { volume, chapters: chapters.slice(0, 5000) }
}

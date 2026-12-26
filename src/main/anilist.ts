/**
 * AniList integration in the main process.
 *
 *  - AniListClient: GraphQL requests through net.fetch, spaced to respect the API's
 *    ~30 requests/minute limit, with timeouts and 429 backoff.
 *  - AniListService: weekly metadata cache in userData, cover import through CoverStore,
 *    and the persisted "finished chapter → AniList progress" queue.
 *
 * No Electron imports here, so the whole thing can be unit-tested with a fake fetch.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  ANILIST_AUTO_MATCH,
  ANILIST_GRAPHQL,
  ANILIST_MIN_INTERVAL_MS,
  ANILIST_PROVIDER,
  anilistCacheFresh,
  anilistIdIn,
  anilistNames,
  anilistSearchTerm,
  anilistSyncTarget,
  mediaFromMetadata,
  normalizeAniListMetadata,
  parseAniListEntry,
  parseAniListMediaBody,
  parseAniListMoreBody,
  parseAniListSearchBody,
  parseAniListViewer,
  rankAniListMedia,
  scoreAniListCandidate,
  toAniListMetadata,
  type AniListCover,
  type AniListMedia,
  type AniListMetadata,
  type AniListMore,
  type AniListProgressInput,
  type AniListQuery,
  type AniListSearchResult,
  type AniListSyncState,
  type AniListAccount
} from '../shared/anilist'
import { decideAniListInfo } from '../shared/auto-lookup'
import { withoutBrackets } from '../shared/chapter-name'
import { isOnlyInOtherLetters } from '../shared/names-online'
import { bareTitle, lookupFailure, normalizeTitle, type LookupResult } from '../shared/online'
import { isMissingError, readTextWithRetry, writeTextDurablySync } from './fs-safe'
import { classifyError, LookupError } from './lookup'
import { imageExtension, isCoverMadeOf, type CoverStore } from './covers'

export type AniListFetcher = (
  url: string,
  init: { signal: AbortSignal; method?: string; headers: Record<string, string>; body?: string }
) => Promise<Response>

const USER_AGENT = 'MangaShelf/1.0'
const MAX_JSON = 8 * 1024 * 1024
const MAX_IMAGE = 15 * 1024 * 1024

/** What AniListMore holds. Of the recommendations a few are left out (shared/anilist.ts), and the others fill a row. */
const MORE_FIELDS = `
  countryOfOrigin
  bannerImage
  recommendations(perPage: 16, sort: RATING_DESC) {
    nodes { mediaRecommendation { id type format isAdult averageScore popularity genres countryOfOrigin title { romaji english } coverImage { large } } }
  }
`

const MEDIA_FIELDS = `
  id
  title { romaji english native }
  synonyms
  description
  format
  status
  startDate { year }
  chapters
  volumes
  averageScore
  popularity
  siteUrl
  coverImage { extraLarge large medium color }
  genres
  tags { name rank isMediaSpoiler }
  staff(perPage: 6, sort: RELEVANCE) { edges { role node { name { full } } } }
  ${MORE_FIELDS}
`

export const ANILIST_SEARCH_QUERY = `query ($search: String) {
  Page(page: 1, perPage: 10) {
    media(search: $search, type: MANGA, sort: SEARCH_MATCH) { ${MEDIA_FIELDS} }
  }
}`

export const ANILIST_MEDIA_QUERY = `query ($id: Int) {
  Media(id: $id, type: MANGA) { ${MEDIA_FIELDS} }
}`

/** Entries that are known already, ten at a time, for what an older version did not ask. */
export const ANILIST_MORE_QUERY = `query ($ids: [Int]) {
  Page(page: 1, perPage: 10) {
    media(id_in: $ids, type: MANGA) { id coverImage { color } tags { name rank } ${MORE_FIELDS} }
  }
}`
const MORE_AT_ONCE = 10

export const ANILIST_ENTRY_QUERY = `query ($id: Int) {
  Media(id: $id) { id mediaListEntry { progress status } }
}`

export const ANILIST_VIEWER_QUERY = `query { Viewer { id name } }`

export const ANILIST_SAVE_MUTATION = `mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus) {
  SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status) {
    id mediaId progress status
  }
}`

export interface AniListClientOptions {
  fetch: AniListFetcher
  endpoint?: string
  timeoutMs?: number
  /** Minimum gap between request starts (default 2 s ≈ 30/min). */
  minIntervalMs?: number
  /** Retries after a 429 (default 3). */
  maxRetries?: number
  /** First 429 pause; doubles each retry (default 3 s). */
  backoffMs?: number
  /** Test seams. */
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

const wait = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new LookupError('cancelled'))
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  const onAbort = () => { clearTimeout(timer); reject(new LookupError('cancelled')) }
  signal?.addEventListener('abort', onAbort, { once: true })
})

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

/** GraphQL errors that are really about the account or the connection. */
function graphQLErrorCode(errors: unknown): LookupErrorCodeGuess {
  const list = Array.isArray(errors) ? errors : []
  const message = list
    .map((item) => record(item)?.message)
    .filter((text): text is string => typeof text === 'string')
    .join(' ')
  if (/rate.?limit|too many requests/i.test(message)) return 'rate-limited'
  if (/invalid token|not authenticated|unauthori[sz]ed|access denied|login/i.test(message)) return 'unauthorized'
  return 'server'
}

type LookupErrorCodeGuess = 'rate-limited' | 'unauthorized' | 'server'

export class AniListClient {
  private readonly fetcher: AniListFetcher
  private readonly endpoint: string
  private readonly timeoutMs: number
  private readonly minIntervalMs: number
  private readonly maxRetries: number
  private readonly backoffMs: number
  private readonly now: () => number
  private readonly pause: (ms: number, signal?: AbortSignal) => Promise<void>
  private chain: Promise<unknown> = Promise.resolve()
  private lastStart = Number.NEGATIVE_INFINITY

  constructor(options: AniListClientOptions) {
    this.fetcher = options.fetch
    this.endpoint = options.endpoint ?? ANILIST_GRAPHQL
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.minIntervalMs = options.minIntervalMs ?? ANILIST_MIN_INTERVAL_MS
    this.maxRetries = options.maxRetries ?? 3
    this.backoffMs = options.backoffMs ?? 3000
    this.now = options.now ?? Date.now
    this.pause = options.sleep ?? wait
  }

  /** Serialize requests and keep `minIntervalMs` between starts (the AniList rate limit). */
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

  /** One nobody waits for goes when nothing was asked for that gap, and what somebody asks meanwhile does not wait for it. */
  private async standAside<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    for (;;) {
      await this.chain
      const since = this.now() - this.lastStart
      // It lies ahead when the clock was set back in between.
      if (since < 0 || since >= this.minIntervalMs) return work()
      await this.pause(this.minIntervalMs - since, signal)
    }
  }

  private async requestOnce(
    document: string,
    variables: Record<string, unknown>,
    token: string | null,
    signal?: AbortSignal
  ): Promise<{ status: number; body: unknown; retryAfter: number | null }> {
    const timeout = AbortSignal.timeout(this.timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      'Content-Type': 'application/json'
    }
    if (token) headers.Authorization = `Bearer ${token}`
    let response: Response
    try {
      response = await this.fetcher(this.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ query: document, variables }),
        signal: combined
      })
    } catch (error) {
      if (signal?.aborted) throw new LookupError('cancelled')
      if (timeout.aborted) throw new LookupError('timeout')
      throw new LookupError(classifyError(error))
    }
    let bytes: Uint8Array
    try {
      const length = Number(response.headers.get('content-length'))
      if (length > MAX_JSON) throw new LookupError('server')
      bytes = new Uint8Array(await response.arrayBuffer())
    } catch (error) {
      if (error instanceof LookupError) throw error
      if (timeout.aborted) throw new LookupError('timeout')
      throw new LookupError(classifyError(error))
    }
    if (bytes.length > MAX_JSON) throw new LookupError('server')
    let body: unknown = null
    try { body = JSON.parse(new TextDecoder().decode(bytes)) } catch { body = null }
    const retryAfter = Number(response.headers.get('retry-after'))
    return {
      status: response.status,
      body,
      retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 120) : null
    }
  }

  /** One GraphQL request with 429 retries; every failure becomes a LookupError. `aside`: nobody waits for the answer. */
  async query<T = unknown>(
    document: string,
    variables: Record<string, unknown> = {},
    token: string | null = null,
    signal?: AbortSignal,
    aside = false
  ): Promise<T> {
    const ask = () => this.requestOnce(document, variables, token, signal)
    for (let attempt = 0; ; attempt++) {
      const { status, body, retryAfter } = await (aside ? this.standAside(ask, signal) : this.withSlot(ask, signal))
      if (status === 429) {
        if (attempt < this.maxRetries) {
          const pause = retryAfter !== null ? retryAfter * 1000 : this.backoffMs * 2 ** attempt
          await this.pause(pause, signal)
          continue
        }
        throw new LookupError('rate-limited')
      }
      if (status === 401 || status === 403) throw new LookupError('unauthorized')
      if (status === 404) throw new LookupError('not-found')
      if (status >= 500) {
        if (attempt < 1) {
          await this.pause(retryAfter !== null ? retryAfter * 1000 : this.backoffMs, signal)
          continue
        }
        throw new LookupError('server')
      }
      const parsed = record(body)
      const errors = parsed?.errors
      if (Array.isArray(errors) && errors.length) {
        const code = graphQLErrorCode(errors)
        if (code === 'rate-limited' && attempt < this.maxRetries) {
          await this.pause(this.backoffMs * 2 ** attempt, signal)
          continue
        }
        throw new LookupError(code)
      }
      if (status !== 200) throw new LookupError('server')
      if (!parsed || !('data' in parsed)) throw new LookupError('server')
      return parsed.data as T
    }
  }

  private async image(url: string, signal?: AbortSignal): Promise<Uint8Array> {
    const timeout = AbortSignal.timeout(this.timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    try {
      const response = await this.withSlot(() => this.fetcher(url, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
        signal: combined
      }), signal)
      if (response.status !== 200) throw new LookupError('server')
      const length = Number(response.headers.get('content-length'))
      if (length > MAX_IMAGE) throw new LookupError('server')
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.length > MAX_IMAGE || !imageExtension(bytes)) throw new LookupError('server')
      return bytes
    } catch (error) {
      if (error instanceof LookupError) throw error
      if (signal?.aborted) throw new LookupError('cancelled')
      if (timeout.aborted) throw new LookupError('timeout')
      throw new LookupError(classifyError(error))
    }
  }

  /** Top manga results for a title (AniList already ranks them by search match). */
  async search(title: string, signal?: AbortSignal): Promise<AniListMedia[]> {
    const data = await this.query<{ Page?: { media?: unknown[] } }>(
      ANILIST_SEARCH_QUERY,
      { search: anilistSearchTerm(title) },
      null,
      signal
    )
    return parseAniListSearchBody({ data })
  }

  async media(id: number, signal?: AbortSignal): Promise<AniListMedia | null> {
    const data = await this.query<{ Media?: unknown }>(ANILIST_MEDIA_QUERY, { id }, null, signal)
    return parseAniListMediaBody({ data })
  }

  /** What is new about up to ten entries that are known by their id. */
  async more(ids: number[], signal?: AbortSignal): Promise<Map<number, AniListMore>> {
    return parseAniListMoreBody({ data: await this.query(ANILIST_MORE_QUERY, { ids: ids.slice(0, MORE_AT_ONCE) }, null, signal) })
  }

  async testToken(token: string, signal?: AbortSignal): Promise<AniListAccount> {
    const data = await this.query<{ Viewer?: unknown }>(ANILIST_VIEWER_QUERY, {}, token, signal)
    const account = parseAniListViewer({ data })
    if (!account) throw new LookupError('unauthorized')
    return account
  }

  async entry(mediaId: number, token: string, signal?: AbortSignal): Promise<{ progress: number; status: string | null } | null> {
    const data = await this.query<{ Media?: unknown }>(ANILIST_ENTRY_QUERY, { id: mediaId }, token, signal)
    return parseAniListEntry({ data })
  }

  async saveEntry(
    mediaId: number,
    progress: number,
    status: 'CURRENT' | 'COMPLETED',
    token: string,
    signal?: AbortSignal
  ): Promise<{ progress: number; status: string | null }> {
    const data = await this.query<{ SaveMediaListEntry?: unknown }>(
      ANILIST_SAVE_MUTATION,
      { mediaId, progress, status },
      token,
      signal
    )
    const entry = record(data.SaveMediaListEntry)
    const saved = Number(entry?.progress)
    return {
      progress: Number.isSafeInteger(saved) && saved >= 0 ? saved : progress,
      status: typeof entry?.status === 'string' ? entry.status : status
    }
  }

  /** Download a cover image (never trusted from the URL: bytes are checked). */
  coverBytes(url: string, signal?: AbortSignal): Promise<Uint8Array> {
    return this.image(url, signal)
  }
}

/* ---------- metadata cache ---------- */

interface CacheEntry {
  fetchedAt: number
  metadata: AniListMetadata
}

interface TitleEntry {
  fetchedAt: number
  ids: number[]
  bestId: number | null
}

interface CacheFile {
  version: 1
  byId: Record<string, CacheEntry>
  byTitle: Record<string, TitleEntry>
}

const emptyCache = (): CacheFile => ({ version: 1, byId: {}, byTitle: {} })

/* ---------- progress queue ---------- */

interface SyncEntry {
  seriesId: string
  mediaId: number
  progress: number
  status: 'CURRENT' | 'COMPLETED'
  accountId: number | null
  attempts: number
  nextAt: number
}

interface SyncedEntry {
  mediaId: number
  progress: number
  status: 'CURRENT' | 'COMPLETED'
  accountId: number
  at: number
}

interface SyncFile {
  version: 1
  accountId: number | null
  queue: SyncEntry[]
  synced: Record<string, SyncedEntry>
  lastError: string | null
  lastSyncedAt: number | null
}

const emptySync = (): SyncFile => ({ version: 1, accountId: null, queue: [], synced: {}, lastError: null, lastSyncedAt: null })

export interface AniListServiceOptions {
  directory: string
  client: AniListClient
  covers?: CoverStore
  /** The saved token, decrypted; null when AniList is not connected. */
  getToken?: () => string | null
  /** The connected account id (from Settings); null when not connected. */
  getAccountId?: () => number | null
  /** Somebody else who knows what a work with an Arabic name is called in Latin letters: AniList lists few names in other ones. */
  latinName?: (title: string) => Promise<{ title: string; anilistId: number | null } | null>
  now?: () => number
  /** Wait after a finished chapter before sending, so quick page turns batch. */
  debounceMs?: number
  /** First retry pause for a failed progress update (doubles, capped at 30 min). */
  retryBaseMs?: number
  onSync?: (state: AniListSyncState) => void
  onError?: (error: unknown) => void
}

/** The longest pause before an unsent update is tried again. */
const LONGEST_WAIT_MS = 30 * 60 * 1000

/** AniList lookups and the optional progress queue. */
export class AniListService {
  readonly provider = ANILIST_PROVIDER
  private readonly directory: string
  private readonly client: AniListClient
  private readonly covers?: CoverStore
  private readonly getToken: () => string | null
  private readonly getAccountId: () => number | null
  private readonly latinName: NonNullable<AniListServiceOptions['latinName']>
  private readonly now: () => number
  private readonly debounceMs: number
  private readonly retryBaseMs: number
  private readonly onSync?: (state: AniListSyncState) => void
  private readonly onError: (error: unknown) => void
  private cache: CacheFile = emptyCache()
  private sync: SyncFile = emptySync()
  private timer: NodeJS.Timeout | undefined
  private flushing = false

  constructor(options: AniListServiceOptions) {
    this.directory = options.directory
    this.client = options.client
    this.covers = options.covers
    this.getToken = options.getToken ?? (() => null)
    this.getAccountId = options.getAccountId ?? (() => null)
    this.latinName = options.latinName ?? (async () => null)
    this.now = options.now ?? Date.now
    this.debounceMs = options.debounceMs ?? 1500
    this.retryBaseMs = options.retryBaseMs ?? 30_000
    this.onSync = options.onSync
    this.onError = options.onError ?? ((error) => console.error('AniList sync failed', error))
    this.load()
  }

  readonly cacheFile = (): string => join(this.directory, 'anilist-cache.json')
  readonly syncFile = (): string => join(this.directory, 'anilist-sync.json')

  private load(): void {
    this.cache = this.readCache()
    this.sync = this.readSync()
  }

  private readCache(): CacheFile {
    const file = this.cacheFile()
    if (!existsSync(file)) return emptyCache()
    try {
      const raw = JSON.parse(readTextWithRetry(file))
      const value = record(raw)
      if (!value || value.version !== 1) return emptyCache()
      const cache = emptyCache()
      const byId = record(value.byId) ?? {}
      for (const [key, entry] of Object.entries(byId)) {
        const item = record(entry)
        const metadata = normalizeAniListMetadata(item?.metadata)
        const fetchedAt = Number(item?.fetchedAt)
        if (!metadata || !Number.isSafeInteger(fetchedAt) || fetchedAt < 0) continue
        cache.byId[key] = { fetchedAt, metadata }
      }
      const byTitle = record(value.byTitle) ?? {}
      for (const [key, entry] of Object.entries(byTitle)) {
        const item = record(entry)
        if (!item) continue
        const fetchedAt = Number(item.fetchedAt)
        const ids = Array.isArray(item.ids)
          ? item.ids.filter((id): id is number => Number.isSafeInteger(id) && id > 0)
          : []
        const bestId = Number(item.bestId)
        cache.byTitle[key.slice(0, 120)] = {
          fetchedAt: Number.isSafeInteger(fetchedAt) && fetchedAt >= 0 ? fetchedAt : 0,
          ids,
          bestId: Number.isSafeInteger(bestId) && bestId > 0 ? bestId : null
        }
      }
      return cache
    } catch (error) {
      if (!isMissingError(error)) {
        console.error('The AniList cache could not be read; it will be rebuilt', error)
      }
      return emptyCache()
    }
  }

  private readSync(): SyncFile {
    const file = this.syncFile()
    if (!existsSync(file)) return emptySync()
    try {
      const raw = JSON.parse(readTextWithRetry(file))
      const value = record(raw)
      if (!value || value.version !== 1) return emptySync()
      const sync = emptySync()
      sync.accountId = Number.isSafeInteger(Number(value.accountId)) && Number(value.accountId) > 0 ? Number(value.accountId) : null
      if (Array.isArray(value.queue)) {
        for (const item of value.queue) {
          const entry = record(item)
          const seriesId = entry?.seriesId
          const mediaId = Number(entry?.mediaId)
          const progress = Number(entry?.progress)
          const status = entry?.status === 'COMPLETED' ? 'COMPLETED' : 'CURRENT'
          if (typeof seriesId !== 'string' || !seriesId || !Number.isSafeInteger(mediaId) || mediaId <= 0) continue
          if (!Number.isSafeInteger(progress) || progress < 1) continue
          sync.queue.push({
            seriesId: seriesId.slice(0, 80),
            mediaId,
            progress,
            status,
            accountId: Number.isSafeInteger(Number(entry?.accountId)) ? Number(entry?.accountId) : null,
            attempts: Math.max(0, Math.min(20, Number(entry?.attempts) || 0)),
            nextAt: Math.max(0, Number(entry?.nextAt) || 0)
          })
        }
      }
      sync.lastError = typeof value.lastError === 'string' ? value.lastError.slice(0, 40) : null
      sync.lastSyncedAt = Number.isSafeInteger(Number(value.lastSyncedAt)) ? Number(value.lastSyncedAt) : null
      const synced = record(value.synced) ?? {}
      for (const [seriesId, item] of Object.entries(synced)) {
        const entry = record(item)
        const mediaId = Number(entry?.mediaId)
        const progress = Number(entry?.progress)
        const accountId = Number(entry?.accountId)
        if (!Number.isSafeInteger(mediaId) || mediaId <= 0 || !Number.isSafeInteger(progress) || progress < 0) continue
        if (!Number.isSafeInteger(accountId) || accountId <= 0) continue
        sync.synced[seriesId] = {
          mediaId,
          progress,
          status: entry?.status === 'COMPLETED' ? 'COMPLETED' : 'CURRENT',
          accountId,
          at: Math.max(0, Number(entry?.at) || 0)
        }
      }
      // Entries queued before the account was known still belong to the saved account.
      if (sync.accountId !== null) {
        for (const entry of sync.queue) if (entry.accountId === null) entry.accountId = sync.accountId
      }
      return sync
    } catch (error) {
      if (!isMissingError(error)) {
        console.error('The AniList progress queue could not be read', error)
      }
      return emptySync()
    }
  }

  private persistCache(): void {
    try {
      writeTextDurablySync(this.cacheFile(), JSON.stringify(this.cache), {
        backupGenerations: 2,
        validate: (text) => {
          try {
            const value = record(JSON.parse(text))
            return !!value && value.version === 1
          } catch { return false }
        }
      })
    } catch (error) {
      this.onError(error)
    }
  }

  private persistSync(): void {
    try {
      writeTextDurablySync(this.syncFile(), JSON.stringify(this.sync), {
        backupGenerations: 2,
        validate: (text) => {
          try {
            const value = record(JSON.parse(text))
            return !!value && value.version === 1
          } catch { return false }
        }
      })
    } catch (error) {
      this.onError(error)
    }
  }

  private state(): AniListSyncState {
    return {
      pending: this.sync.queue.length,
      lastError: this.sync.lastError,
      lastSyncedAt: this.sync.lastSyncedAt
    }
  }

  private emit(): void {
    this.onSync?.(this.state())
  }

  /** A connected account changed (or null on disconnect). Queue entries for another account are dropped. */
  setAccount(accountId: number | null): void {
    if (this.sync.accountId === accountId) {
      // Connected again with the same account: what was waiting for it can go.
      if (accountId !== null) void this.flush()
      return
    }
    this.sync.accountId = accountId
    if (accountId === null) {
      // Disconnect: never send the old queue to a later account. Synced progress is
      // re-checked against AniList before the next send anyway.
      this.sync.queue = []
      this.sync.synced = {}
      this.sync.lastError = null
      this.persistSync()
      this.emit()
      return
    }
    this.sync.queue = this.sync.queue.filter((entry) => entry.accountId === null || entry.accountId === accountId)
    for (const entry of this.sync.queue) entry.accountId = accountId
    this.persistSync()
    void this.flush()
  }

  private titleKey(title: string, folderName?: string): string {
    const name = title || folderName || ''
    return (normalizeTitle(name) || name.trim().toLowerCase() || 'untitled').slice(0, 120)
  }

  private cachedResult(
    bestId: number | null,
    ids: number[],
    input: AniListQuery,
    allowCover: boolean
  ): Promise<AniListSearchResult> {
    const candidates = ids
      .map((id) => this.cache.byId[String(id)]?.metadata)
      .filter((meta): meta is AniListMetadata => !!meta)
      .map(mediaFromMetadata)
    const metadata = bestId !== null ? this.cache.byId[String(bestId)]?.metadata ?? null : null
    if (!metadata || metadata.confidence < ANILIST_AUTO_MATCH) {
      return Promise.resolve({ match: null, candidates })
    }
    return this.withCover(input, metadata, allowCover, candidates)
  }

  private async withCover(
    input: AniListQuery,
    metadata: AniListMetadata,
    allowCover: boolean,
    candidates: AniListMedia[]
  ): Promise<AniListSearchResult> {
    let cover: AniListCover | null = null
    if (allowCover && input.seriesId && metadata.coverUrl && this.covers) {
      try {
        const instead = input.hasCustomCovers === false ? undefined : await this.coverOfBefore(input, metadata)
        if (input.hasCustomCovers === false || instead) {
          const name = await this.covers.importBytes(input.seriesId, 1, await this.client.coverBytes(metadata.coverUrl))
          cover = { volume: 1, name, ...(instead ? { instead } : {}) }
        }
      } catch (error) {
        // A cover is a bonus: metadata still applies when the image fails.
        this.onError(error)
      }
    }
    return { match: { ...metadata, cover }, candidates }
  }

  /** The cover the series has, when it is the one of the wrong entry it had. Nobody has written down where covers came from, but the picture says so. */
  private async coverOfBefore({ now }: AniListQuery, metadata: AniListMetadata): Promise<string | undefined> {
    if (!now || now.id === metadata.id) return undefined
    const url = this.cache.byId[String(now.id)]?.metadata.coverUrl ?? (await this.client.media(now.id))?.coverUrl
    return url && isCoverMadeOf(now.cover, await this.client.coverBytes(url)) ? now.cover : undefined
  }

  /**
   * Search AniList for a series (or reuse the weekly cache). Auto-applies only a
   * certain title match; anything else becomes candidates for the picker.
   */
  async lookup(input: AniListQuery): Promise<LookupResult<AniListSearchResult>> {
    const key = this.titleKey(input.title, input.folderName)
    const now = this.now()
    const cachedTitle = this.cache.byTitle[key]
    // That nothing was found is believed for a day, not for a week: AniList learns new names, and so does the search.
    const believed = cachedTitle && (cachedTitle.ids.length > 0 || now - cachedTitle.fetchedAt < 24 * 60 * 60_000)
    if (!input.force && cachedTitle && believed && anilistCacheFresh(cachedTitle.fetchedAt, now)) {
      const result = await this.cachedResult(cachedTitle.bestId, cachedTitle.ids, input, true)
      return { ok: true, value: result }
    }
    try {
      const found = await this.fetchMatch(input)
      return { ok: true, value: found }
    } catch (error) {
      // Offline or a server problem: keep whatever we already showed, silently.
      if (cachedTitle && (cachedTitle.bestId !== null || cachedTitle.ids.length)) {
        const result = await this.cachedResult(cachedTitle.bestId, cachedTitle.ids, input, false)
        return { ok: true, value: result }
      }
      return lookupFailure(classifyError(error))
    }
  }

  /** What AniList has under the name of the work, or under the name without what programs write around it. An address leads to one entry. */
  private async search({ title, folderName = '' }: AniListQuery): Promise<AniListMedia[]> {
    const id = anilistIdIn(title)
    if (id) { const media = await this.client.media(id); return media ? [media] : [] }
    const names = [title, folderName].flatMap((name) => [bareTitle(name), name, withoutBrackets(name)])
    for (const name of new Set(names.map(anilistSearchTerm).filter(Boolean))) {
      const found = await this.client.search(name)
      if (found.length) return found
    }
    return []
  }

  private async fetchMatch(input: AniListQuery): Promise<AniListSearchResult> {
    let info = {
      title: input.title,
      folderName: input.folderName,
      chapterNumbers: input.chapterNumbers ?? [],
      volumeCount: input.volumeCount
    }
    let candidates = rankAniListMedia(await this.search(input), info).map(({ media }) => media)
    let decision = decideAniListInfo(candidates, info)
    const known = !decision.confident && isOnlyInOtherLetters(input.title) ? await this.latinName(input.title).catch(() => null) : null
    if (known) {
      info = { ...info, title: known.title }
      const entry = known.anilistId ? await this.client.media(known.anilistId).catch(() => null) : null
      const others = entry ? [] : await this.client.search(known.title)
      candidates = [...(entry && entry.format !== 'NOVEL' ? [entry] : []), ...rankAniListMedia([...others, ...candidates], info).map(({ media }) => media)]
        .filter((media, index, all) => all.findIndex(({ id }) => id === media.id) === index)
      decision = candidates[0] && candidates[0] === entry ? { media: entry, confidence: 100, confident: true } : decideAniListInfo(candidates, info)
    }
    const picked = decision.confident && decision.media ? { media: decision.media, confidence: decision.confidence } : null
    const now = this.now()
    const key = this.titleKey(input.title, input.folderName)
    const ids = candidates.map((media) => media.id)
    if (input.keep === false) {
      return picked ? { match: { ...toAniListMetadata(picked.media, picked.confidence, now), cover: null }, candidates: [] } : { match: null, candidates }
    }
    // Keep every candidate, so the manual picker works from the cache later.
    for (const media of candidates) {
      this.cache.byId[String(media.id)] = {
        fetchedAt: now,
        metadata: toAniListMetadata(media, scoreAniListCandidate(media, info), now)
      }
    }
    if (picked) {
      const metadata = toAniListMetadata(picked.media, picked.confidence, now)
      this.cache.byId[String(metadata.id)] = { fetchedAt: now, metadata }
      this.cache.byTitle[key] = { fetchedAt: now, ids, bestId: metadata.id }
      this.persistCache()
      return this.withCover(input, metadata, true, candidates)
    }
    this.cache.byTitle[key] = { fetchedAt: now, ids, bestId: null }
    this.persistCache()
    return { match: null, candidates }
  }

  /** The reader picked an entry themselves: always use it (confidence 100). With `force` it is asked for anew. */
  async choose(input: AniListQuery, mediaId: number): Promise<LookupResult<AniListSearchResult>> {
    try {
      const cached = this.cache.byId[String(mediaId)]
      const known = !input.force && cached && anilistCacheFresh(cached.fetchedAt, this.now()) ? normalizeAniListMetadata({ ...cached.metadata, confidence: 100, manual: true }) : null
      const media = known ? null : await this.client.media(mediaId)
      if (!known && !media) return lookupFailure('not-found')
      const metadata: AniListMetadata = known ?? { ...toAniListMetadata(media!, 100, this.now()), manual: true }
      this.rememberChoice(input, metadata)
      const written = this.leaveOther(input.seriesId, metadata.id)
      return { ok: true, value: { ...await this.withCover(input, metadata, true, []), ...(written ? { written } : {}) } }
    } catch (error) {
      return lookupFailure(classifyError(error))
    }
  }

  /** What waits to be sent for another entry of this series is not sent. What was sent already stays in the reader's list: only they know whether it was there before. */
  private leaveOther(seriesId: string | undefined, mediaId: number): AniListSearchResult['written'] {
    if (!seriesId) return undefined
    if (this.sync.queue.some((entry) => entry.seriesId === seriesId && entry.mediaId !== mediaId)) this.cancelProgress(seriesId)
    const sent = this.sync.synced[seriesId]
    return sent && sent.mediaId !== mediaId ? { mediaId: sent.mediaId, progress: sent.progress } : undefined
  }

  /**
   * Where works come from that were looked up before the app asked for it, and what else
   * AniListMore holds. Ten in a request; what an entry does not say comes back empty, so
   * it is asked once. What arrived before a failure is kept.
   */
  async more(ids: number[]): Promise<LookupResult<Record<string, AniListMore>>> {
    const found: Record<string, AniListMore> = {}
    try {
      for (let at = 0; at < ids.length; at += MORE_AT_ONCE) {
        const asked = ids.slice(at, at + MORE_AT_ONCE)
        const answers = await this.client.more(asked)
        for (const id of asked) {
          const more = answers.get(id) ?? { country: null, bannerUrl: null, color: null, strip: false, alike: [] }
          found[String(id)] = more
          const kept = this.cache.byId[String(id)]
          if (kept) kept.metadata = { ...kept.metadata, more }
        }
      }
    } catch (error) {
      if (!Object.keys(found).length) return lookupFailure(classifyError(error))
    }
    if (Object.keys(found).length) this.persistCache()
    return { ok: true, value: found }
  }

  private rememberChoice(input: AniListQuery, metadata: AniListMetadata): void {
    const now = this.now()
    this.cache.byId[String(metadata.id)] = { fetchedAt: now, metadata }
    const key = this.titleKey(input.title, input.folderName)
    // The others stay in the list: the choice can be the wrong one as well.
    this.cache.byTitle[key] = { fetchedAt: now, ids: [...new Set([metadata.id, ...(this.cache.byTitle[key]?.ids ?? [])])], bestId: metadata.id }
    this.persistCache()
  }

  /* ---------- progress sync ---------- */

  /** Queue a finished chapter. Never lowers what AniList already has. */
  queueProgress(input: AniListProgressInput): void {
    const target = anilistSyncTarget(input)
    if (!target) return
    const accountId = this.getAccountId()
    if (accountId === null) return
    if (this.sync.accountId !== accountId) this.sync.accountId = accountId
    const synced = this.sync.synced[input.seriesId]
    if (
      synced && synced.accountId === accountId && synced.mediaId === input.mediaId
      && synced.progress >= target.progress
      && (target.status !== 'COMPLETED' || synced.status === 'COMPLETED')
    ) {
      return
    }
    const existing = this.sync.queue.find((entry) => entry.seriesId === input.seriesId)
    if (existing) {
      existing.mediaId = input.mediaId
      existing.progress = Math.max(existing.progress, target.progress)
      if (target.status === 'COMPLETED' || existing.status === 'COMPLETED') existing.status = 'COMPLETED'
      existing.accountId = accountId
      existing.attempts = 0
      existing.nextAt = this.now()
    } else {
      this.sync.queue.push({
        seriesId: input.seriesId,
        mediaId: input.mediaId,
        progress: target.progress,
        status: target.status,
        accountId,
        attempts: 0,
        nextAt: this.now()
      })
    }
    this.persistSync()
    this.emit()
    this.schedule(this.debounceMs)
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer)
    // A timer of more than 24 days fires at once, and would do so again and again.
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.flush()
    }, Math.min(LONGEST_WAIT_MS, Math.max(0, ms)))
    this.timer.unref?.()
  }

  /** Drop an unsent update (series removed or its per-series sync switch turned off). */
  cancelProgress(seriesId: string): void {
    const before = this.sync.queue.length
    this.sync.queue = this.sync.queue.filter((entry) => entry.seriesId !== seriesId)
    if (this.sync.queue.length !== before) {
      this.persistSync()
      this.emit()
    }
  }

  private backoff(attempts: number): number {
    return Math.min(LONGEST_WAIT_MS, this.retryBaseMs * 2 ** Math.max(0, attempts - 1))
  }

  /** Send every due queue entry. Safe to call often; only one run happens at a time. */
  async flush(): Promise<void> {
    if (this.flushing) return
    this.flushing = true
    let nextWait: number | null = null
    try {
      for (;;) {
        const now = this.now()
        // No pause is ever longer than the longest one: a time beyond it was written while the clock was wrong.
        const due = this.sync.queue
          .filter((entry) => entry.nextAt <= now || entry.nextAt > now + LONGEST_WAIT_MS)
          .sort((a, b) => a.nextAt - b.nextAt)[0]
        if (!due) {
          const waiting = [...this.sync.queue].sort((a, b) => a.nextAt - b.nextAt)[0]
          if (waiting) nextWait = Math.max(1000, waiting.nextAt - now)
          break
        }
        const token = this.getToken()
        if (!token) {
          // Not connected (or disconnected mid-run): keep the queue for later.
          this.sync.lastError = 'unauthorized'
          this.persistSync()
          this.emit()
          // Nothing changes until the person connects again: without this it was tried, and written down, every second.
          nextWait = LONGEST_WAIT_MS
          break
        }
        const accountId = this.getAccountId()
        if (accountId === null || due.accountId !== accountId) {
          this.sync.queue = this.sync.queue.filter((entry) => entry !== due)
          this.persistSync()
          continue
        }
        try {
          const remote = await this.client.entry(due.mediaId, token)
          const progress = Math.max(due.progress, remote?.progress ?? 0)
          const status: 'CURRENT' | 'COMPLETED' =
            due.status === 'COMPLETED' || remote?.status === 'COMPLETED' ? 'COMPLETED' : 'CURRENT'
          let saved = progress
          if (progress > (remote?.progress ?? 0) || (status === 'COMPLETED' && remote?.status !== 'COMPLETED')) {
            const result = await this.client.saveEntry(due.mediaId, progress, status, token)
            saved = Math.max(progress, result.progress)
          }
          this.sync.synced[due.seriesId] = {
            mediaId: due.mediaId,
            progress: saved,
            status,
            accountId,
            at: this.now()
          }
          this.sync.queue = this.sync.queue.filter((entry) => entry !== due)
          this.sync.lastError = null
          this.sync.lastSyncedAt = this.now()
          this.persistSync()
          this.emit()
        } catch (error) {
          const code = classifyError(error)
          due.attempts += 1
          due.nextAt = this.now() + this.backoff(due.attempts)
          this.sync.lastError = code
          this.persistSync()
          this.emit()
          if (code === 'offline' || code === 'timeout' || code === 'rate-limited' || code === 'unauthorized') break
          // A server problem: stop this run and try again at the scheduled time.
          break
        }
      }
    } finally {
      this.flushing = false
      if (nextWait === null && this.sync.queue.length) {
        const soonest = [...this.sync.queue].sort((a, b) => a.nextAt - b.nextAt)[0]
        nextWait = Math.max(1000, soonest.nextAt - this.now())
      }
      if (nextWait !== null) this.schedule(nextWait)
    }
  }

  getSyncState(): AniListSyncState {
    return this.state()
  }

  /** Stop timers (app quit). The queue is already on disk. */
  quit(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
  }
}

/** Names of a stored entry, for diagnostics and matching after a refresh. */
export const storedAniListNames = (metadata: AniListMetadata): string[] => anilistNames(mediaFromMetadata(metadata))

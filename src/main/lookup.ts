/**
 * Online lookup for "smart add": ComicVine (covers, needs a free key) and English
 * Wikipedia (chapter-to-volume split, no key). Main process only; no Electron imports
 * so it can be unit-tested with a fake fetch.
 *
 * Every request has a timeout, failures become a LookupErrorCode with a friendly
 * message, and nothing personal is sent (generic User-Agent, title and key only).
 */
import { COMICVINE_API, comicVineStatus, mapIssueCovers, mapVolumeSearch, totalResults } from '../shared/comicvine'
import {
  humanizeTitle, lookupFailure, type IssueCover, type LookupErrorCode, type LookupResult,
  type OnlineCandidate, type VolumeSplitFound
} from '../shared/online'
import { chapterListParts, rankChapterPages, readVolumeList } from '../shared/wiki-volumes'
import { imageExtension, type CoverStore } from './covers'

export type Fetcher = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>

export class LookupError extends Error {
  /** `movedTo`: where a site leads that has 'moved'. */
  constructor(readonly code: LookupErrorCode, readonly movedTo?: string) {
    super(code)
  }
}

export interface LookupOptions {
  fetch: Fetcher
  /** Per-request timeout. */
  timeoutMs?: number
  /** Pause between ComicVine API requests (they rate-limit fast clients). */
  apiDelayMs?: number
  /** Pause between cover image downloads. */
  imageDelayMs?: number
}

const USER_AGENT = 'MangaShelf/1.0'
const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php'
const MAX_JSON = 8 * 1024 * 1024
const MAX_IMAGE = 15 * 1024 * 1024
const MAX_THUMB = 2 * 1024 * 1024

const OFFLINE = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ENETDOWN|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_CONNECTION_|ERR_ADDRESS_UNREACHABLE|ERR_PROXY|ERR_TUNNEL|ERR_EMPTY_RESPONSE|ERR_CONTENT_LENGTH_MISMATCH|fetch failed/i

/** Turn anything thrown during a request into a LookupErrorCode. */
export function classifyError(error: unknown, cancelled = false): LookupErrorCode {
  if (error instanceof LookupError) return error.code
  if (cancelled) return 'cancelled'
  const err = error as { name?: string; message?: string; cause?: { code?: string; message?: string } } | null
  const text = `${err?.name ?? ''} ${err?.message ?? ''} ${err?.cause?.code ?? ''} ${err?.cause?.message ?? ''}`
  if (/TimeoutError|ETIMEDOUT|ERR_TIMED_OUT|timed out/i.test(text)) return 'timeout'
  if (OFFLINE.test(text)) return 'offline'
  if (/AbortError/.test(text)) return 'timeout'
  if (/ERR_CERT_/.test(text)) return 'certificate'
  return 'server'
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(new LookupError('cancelled'))
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  const onAbort = () => { clearTimeout(timer); reject(new LookupError('cancelled')) }
  signal?.addEventListener('abort', onAbort, { once: true })
})

/** Runs tasks one after another with at least `delayMs` between their starts. */
class Throttle {
  private chain: Promise<unknown> = Promise.resolve()
  private last = 0
  constructor(private readonly delayMs: number) {}

  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const next = this.chain.then(async () => {
      const wait = Math.min(this.delayMs, this.last + this.delayMs - Date.now())
      if (wait > 0) await sleep(wait, signal)
      if (signal?.aborted) throw new LookupError('cancelled')
      try {
        return await task()
      } finally {
        this.last = Date.now()
      }
    })
    this.chain = next.catch(() => undefined)
    return next
  }
}

const dataUrl = (bytes: Uint8Array): string | null => {
  const ext = imageExtension(bytes)
  if (!ext) return null
  const mime = ext === '.jpg' ? 'image/jpeg' : `image/${ext.slice(1)}`
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
}

export class OnlineLookup {
  private readonly fetcher: Fetcher
  private readonly timeoutMs: number
  private readonly imageDelayMs: number
  private readonly comicVine: Throttle
  private readonly issueCache = new Map<number, IssueCover[]>()

  constructor(options: LookupOptions, private readonly covers?: CoverStore) {
    this.fetcher = options.fetch
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.imageDelayMs = options.imageDelayMs ?? 250
    this.comicVine = new Throttle(options.apiDelayMs ?? 1100)
  }

  /** One HTTP request with a timeout; returns the body bytes or throws LookupError. */
  private async request(url: string, maxBytes: number, signal?: AbortSignal, accept = 'application/json'): Promise<{ status: number; bytes: Uint8Array }> {
    const timeout = AbortSignal.timeout(this.timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    try {
      const response = await this.fetcher(url, { signal: combined, headers: { 'User-Agent': USER_AGENT, Accept: accept } })
      const length = Number(response.headers.get('content-length'))
      if (length > maxBytes) throw new LookupError('server')
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.length > maxBytes) throw new LookupError('server')
      return { status: response.status, bytes }
    } catch (error) {
      if (signal?.aborted) throw new LookupError('cancelled')
      if (timeout.aborted) throw new LookupError('timeout')
      throw new LookupError(classifyError(error))
    }
  }

  private async json(url: string, signal?: AbortSignal): Promise<{ status: number; body: unknown }> {
    const { status, bytes } = await this.request(url, MAX_JSON, signal)
    let body: unknown = null
    try {
      body = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      body = null
    }
    return { status, body }
  }

  private comicVineJson(path: string, key: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const query = new URLSearchParams({ api_key: key, format: 'json', ...params })
    return this.comicVine.run(async () => {
      const { status, body } = await this.json(`${COMICVINE_API}/${path}/?${query}`, signal)
      if (body && typeof body === 'object' && 'status_code' in body) {
        const error = comicVineStatus(body)
        if (error) throw new LookupError(error)
        return body
      }
      if (status === 401 || status === 403) throw new LookupError('bad-key')
      if (status === 420 || status === 429) throw new LookupError('rate-limited')
      if (status === 404) throw new LookupError('not-found')
      throw new LookupError('server')
    }, signal)
  }

  /** Check a ComicVine key with one cheap request. */
  async testKey(key: string): Promise<LookupResult<true>> {
    try {
      await this.comicVineJson('types', key, { field_list: 'id' })
      return { ok: true, value: true }
    } catch (error) {
      return lookupFailure(classifyError(error))
    }
  }

  /** Top five ComicVine volumes for a title, with small thumbnails as data: URLs. */
  async searchComicVine(key: string, title: string, signal?: AbortSignal): Promise<LookupResult<OnlineCandidate[]>> {
    try {
      const body = await this.comicVineJson('search', key, {
        resources: 'volume',
        query: humanizeTitle(title).slice(0, 100),
        field_list: 'id,name,start_year,publisher,count_of_issues,image,resource_type',
        limit: '10'
      }, signal)
      const raw = mapVolumeSearch(body, 5)
      if (!raw.length) return lookupFailure('not-found')
      // Thumbnails come from ComicVine's image CDN (not the rate-limited API): fetch them together.
      const thumbnails = await Promise.all(raw.map(async (candidate) => {
        if (!candidate.thumbnailUrl) return null
        try {
          const { status, bytes } = await this.request(candidate.thumbnailUrl, MAX_THUMB, signal, 'image/*')
          return status === 200 ? dataUrl(bytes) : null
        } catch {
          return null
        }
      }))
      return {
        ok: true,
        value: raw.map(({ thumbnailUrl: _url, ...candidate }, i) => ({ ...candidate, thumbnail: thumbnails[i] }))
      }
    } catch (error) {
      return lookupFailure(classifyError(error, signal?.aborted))
    }
  }

  /** Issue covers of a ComicVine volume, issue N → volume N (cached for the download step). */
  async issueCovers(key: string, volumeId: number, signal?: AbortSignal): Promise<LookupResult<IssueCover[]>> {
    if (!Number.isSafeInteger(volumeId) || volumeId <= 0) return lookupFailure('not-found')
    const cached = this.issueCache.get(volumeId)
    if (cached) return { ok: true, value: cached }
    try {
      const pages: unknown[] = []
      for (let offset = 0, page = 0; page < 5; page++) {
        const body = await this.comicVineJson('issues', key, {
          filter: `volume:${volumeId}`,
          field_list: 'id,issue_number,image',
          sort: 'issue_number:asc',
          limit: '100',
          offset: String(offset)
        }, signal)
        pages.push(...(((body as { results?: unknown[] }).results) ?? []))
        offset += 100
        if (offset >= totalResults(body)) break
      }
      const covers = mapIssueCovers({ results: pages })
      if (!covers.length) return lookupFailure('not-found')
      if (this.issueCache.size > 20) this.issueCache.clear()
      this.issueCache.set(volumeId, covers)
      return { ok: true, value: covers }
    } catch (error) {
      return lookupFailure(classifyError(error, signal?.aborted))
    }
  }

  /**
   * Download the covers of `volumes` from a volume listed by issueCovers() into the
   * cover store. Sequential, with progress; on cancel the files already stored are removed.
   */
  async downloadCovers(
    volumeId: number,
    seriesPrefix: string,
    volumes: number[],
    onProgress: (done: number, total: number) => void,
    signal?: AbortSignal
  ): Promise<LookupResult<{ covers: Record<string, string>; failed: number }>> {
    const issues = this.issueCache.get(volumeId)
    if (!issues || !this.covers) return lookupFailure('not-found')
    const wanted = new Set(volumes)
    const todo = issues.filter((issue) => wanted.has(issue.volume))
    const covers: Record<string, string> = {}
    let lastError: LookupErrorCode | null = null
    onProgress(0, todo.length)
    try {
      for (let i = 0; i < todo.length; i++) {
        if (i > 0 && this.imageDelayMs) await sleep(this.imageDelayMs, signal)
        if (signal?.aborted) throw new LookupError('cancelled')
        try {
          const { status, bytes } = await this.request(todo[i].imageUrl, MAX_IMAGE, signal, 'image/*')
          if (status !== 200) throw new LookupError(status === 404 ? 'not-found' : 'server')
          covers[String(todo[i].volume)] = await this.covers.importBytes(seriesPrefix, todo[i].volume, bytes)
        } catch (error) {
          const code = classifyError(error, signal?.aborted)
          if (code === 'cancelled') throw error
          lastError = code
          // Offline: stop instead of waiting for every remaining cover to time out.
          if (code === 'offline') break
        }
        onProgress(i + 1, todo.length)
      }
    } catch {
      // One of them can be the very file the work has already.
      await Promise.all(Object.values(covers).map((name) => this.covers!.letGo(name)))
      return lookupFailure('cancelled')
    }
    if (!Object.keys(covers).length && lastError) return lookupFailure(lastError)
    return { ok: true, value: { covers, failed: todo.length - Object.keys(covers).length } }
  }

  /** One Wikipedia page's source, or null when there is no such page. */
  private async wikitext(page: string, signal?: AbortSignal): Promise<string | null> {
    const query = new URLSearchParams({ action: 'parse', page, prop: 'wikitext', redirects: '1', format: 'json', formatversion: '2' })
    const { body } = await this.json(`${WIKIPEDIA_API}?${query}`, signal)
    const wikitext = (body as { parse?: { wikitext?: unknown } } | null)?.parse?.wikitext
    return typeof wikitext === 'string' ? wikitext : null
  }

  /** Chapters per volume from English Wikipedia, or null when nothing reliable is found. */
  async findVolumeSplit(title: string, signal?: AbortSignal): Promise<LookupResult<VolumeSplitFound | null>> {
    try {
      const words = humanizeTitle(title).slice(0, 100)
      const search = new URLSearchParams({
        action: 'query', list: 'search', srsearch: `List of ${words} chapters`, srnamespace: '0', srlimit: '10',
        format: 'json', formatversion: '2'
      })
      const { status, body } = await this.json(`${WIKIPEDIA_API}?${search}`, signal)
      if (status === 429) throw new LookupError('rate-limited')
      if (status !== 200) throw new LookupError('server')
      const hits = (body as { query?: { search?: { title?: unknown }[] } } | null)?.query?.search ?? []
      const pages = rankChapterPages(hits.map((hit) => (typeof hit.title === 'string' ? hit.title : '')).filter(Boolean), title)
      // A long list is spread over parts, and a search may find only those: start at the page above them.
      const whole = pages.map((page) => (/^list of .+ chapters \(/i.test(page) ? page.replace(/\s*\([^)]*\)$/, '') : page))
      for (const page of [...new Set([...whole, ...pages])].slice(0, 3)) {
        const wikitext = await this.wikitext(page, signal)
        if (wikitext === null) continue
        const parts: string[] = []
        for (const part of chapterListParts(wikitext, page)) {
          // Politely: Wikipedia turns quick clients away.
          if (this.imageDelayMs) await new Promise((resolve) => setTimeout(resolve, 600))
          parts.push(await this.wikitext(part, signal) ?? '')
        }
        const list = readVolumeList(parts.length ? parts.join('\n') : wikitext, title, page)
        if (list) return { ok: true, value: { ...list, source: page } }
      }
      return { ok: true, value: null }
    } catch (error) {
      return lookupFailure(classifyError(error, signal?.aborted))
    }
  }
}

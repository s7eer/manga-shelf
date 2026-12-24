/**
 * Shared plumbing for web source connectors (the "browse from sites" feature).
 *
 * Mirrors the rules the MangaDex client already follows: a per-request timeout,
 * and backoff when the site answers 429 or 5xx. HTML pages run one at a time
 * with a minimum gap between starts; image downloads (covers, chapter pages)
 * run a small parallel pool so a grid of covers never queues serially. Sites
 * that rotate domains (3asq.online/.org/.com) take a mirror list: a
 * network-level failure moves on to the next mirror and rewrites the origin.
 *
 * Node has no DOM here, so parsing is regex-based: small helpers, kept in this
 * file so every connector shares them. No Electron imports, so the whole file
 * is unit-testable with a fake fetch.
 */
import type { NovelText } from '../../shared/novel'
import { classifyError, LookupError } from '../lookup'
import type {
  SourceChapter,
  SourceChapterPages,
  SourceInfo,
  SourceListing,
  SourceMangaDetails,
  SourceMangaSummary
} from '../../shared/sources'

export type SourceFetcher = (
  url: string,
  init: { signal: AbortSignal; method?: string; headers?: Record<string, string>; body?: string }
) => Promise<Response>

export interface SourceConnectorOptions {
  fetch: SourceFetcher
  /** Mirror list; the first entry is the default base. Defaults to [info.baseUrl]. */
  mirrors?: string[]
  /** Override the browser-like default User-Agent (some APIs answer Cloudflare challenges to it). */
  userAgent?: string
  /** Per-request timeout. */
  timeoutMs?: number
  /** Minimum gap between HTML request starts (default 350 ms ≈ 3 requests/second). */
  minIntervalMs?: number
  /** Concurrent image downloads (default 4). Images skip the minimum gap. */
  imageConcurrency?: number
  /** Retries after a 429 or a 5xx answer. */
  maxRetries?: number
  /** First backoff pause; doubles each retry. */
  backoffMs?: number
  /** Long chapter lists as they were last seen, for sites that give them a few rows at a time. */
  lists?: KeptLists
  /** Test seams. */
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

/** Chapter lists kept on disk (main/novel/site-texts.ts). */
export interface KeptLists {
  list(workUrl: string): Promise<KeptList | null>
  keepList(workUrl: string, list: KeptList): Promise<void>
}

export interface KeptList {
  chapters: SourceChapter[]
  /** How many chapters the site said there are when the whole list was read. */
  total: number
}

/**
 * The first rows of a list joined to the list from last time, or null when that is
 * not enough. A site may count a chapter it does not show, so what has to match is
 * the difference between its count and the rows, not the count itself.
 */
export function joinKept(first: SourceChapter[], kept: KeptList | null | undefined, total: number): SourceChapter[] | null {
  if (!kept || total <= 0) return null
  const seen = new Set<string>()
  const chapters = [...first, ...kept.chapters].filter((chapter) => !seen.has(chapter.url) && seen.add(chapter.url))
  return total - chapters.length === kept.total - kept.chapters.length ? chapters : null
}

/** What every web source connector implements. */
export interface SourceConnector {
  readonly info: SourceInfo
  /**
   * Hostname suffixes whose images may be proxied through manga://web/
   * (the site itself plus any image/CDN hosts it uses).
   */
  readonly imageHostSuffixes: string[]
  browse(page: number): Promise<SourceListing>
  search(query: string): Promise<SourceListing>
  details(mangaUrl: string): Promise<SourceMangaDetails>
  chapterPages(chapterUrl: string): Promise<SourceChapterPages>
  /** Sites of novels: the text of one chapter. */
  novelChapter?(chapterUrl: string): Promise<NovelText>
  /** The works that changed last with the time of their newest chapter, when the first page of the catalog is not that. */
  newest?(): Promise<SourceListing>
  /** Optional: download one image through this connector's plumbing. */
  fetchImage?(url: string): Promise<{ bytes: Uint8Array; contentType: string }>
}

const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_MIN_INTERVAL_MS = 350
const DEFAULT_IMAGE_CONCURRENCY = 4
const DEFAULT_MAX_RETRIES = 2
const DEFAULT_BACKOFF_MS = 1500
const MAX_HTML = 12 * 1024 * 1024
const MAX_IMAGE = 15 * 1024 * 1024
/** Browser-like UA: Madara sites behind Cloudflare answer better than a bot name. */
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new LookupError('cancelled'))
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new LookupError('cancelled'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

export abstract class BaseConnector implements SourceConnector {
  abstract readonly info: SourceInfo
  /** Hostname suffixes whose images may be proxied through manga://web/. */
  abstract readonly imageHostSuffixes: string[]
  protected readonly fetcher: SourceFetcher
  protected readonly bases: string[]
  protected readonly timeoutMs: number
  protected readonly minIntervalMs: number
  private readonly imageConcurrency: number
  private imageRunning = 0
  private readonly imageWaiters: Array<() => void> = []
  protected readonly maxRetries: number
  protected readonly backoffMs: number
  protected readonly userAgent: string
  protected readonly now: () => number
  protected readonly pause: (ms: number, signal?: AbortSignal) => Promise<void>
  private baseIndex = 0
  private chain: Promise<unknown> = Promise.resolve()
  private lastStart = Number.NEGATIVE_INFINITY

  constructor(options: SourceConnectorOptions) {
    this.fetcher = options.fetch
    this.bases = (options.mirrors ?? []).map((base) => base.replace(/\/+$/, ''))
    if (this.bases.length === 0) this.bases = ['']
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS
    this.imageConcurrency = Math.max(1, options.imageConcurrency ?? DEFAULT_IMAGE_CONCURRENCY)
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS
    this.userAgent = options.userAgent ?? USER_AGENT
    this.now = options.now ?? Date.now
    this.pause = options.sleep ?? wait
  }

  /** The mirror currently in use (origin, no trailing slash). '' when unset. */
  protected get base(): string {
    return this.bases[this.baseIndex] ?? ''
  }

  abstract browse(page: number): Promise<SourceListing>
  abstract search(query: string): Promise<SourceListing>
  abstract details(mangaUrl: string): Promise<SourceMangaDetails>
  abstract chapterPages(chapterUrl: string): Promise<SourceChapterPages>

  /** GET a page and return its text body (capped). */
  protected get(url: string): Promise<string> {
    return this.run(url, {}, async (response) => {
      const text = await response.text()
      return text.length > MAX_HTML ? text.slice(0, MAX_HTML) : text
    })
  }

  /** The pages of one long list, a few at a time and in their order: such a list can have fifty. */
  protected async getTogether(urls: string[], atOnce = 3): Promise<string[]> {
    const answers = new Array<string>(urls.length)
    let next = 0
    const worker = async (): Promise<void> => {
      for (let index = next++; index < urls.length; index = next++) {
        answers[index] = await this.attempt(urls[index], {}, async (response) => (await response.text()).slice(0, MAX_HTML))
      }
    }
    await Promise.all(Array.from({ length: Math.min(atOnce, urls.length) }, worker))
    return answers
  }

  /** POST a form-encoded body (empty by default) and return the response text body (capped). */
  protected post(url: string, form: Record<string, string> = {}): Promise<string> {
    return this.run(
      url,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() },
      async (response) => {
        const text = await response.text()
        return text.length > MAX_HTML ? text.slice(0, MAX_HTML) : text
      }
    )
  }

  /**
   * Public: download one image (cover or chapter page). Images run through a
   * small parallel pool instead of the serial HTML chain, so a grid of covers
   * loads together instead of queueing one-by-one behind the minimum gap.
   */
  async fetchImage(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    await this.acquireImageSlot()
    try {
      return await this.attempt(url, {}, async (response) => {
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (bytes.length > MAX_IMAGE) throw new LookupError('server')
        return { bytes, contentType: response.headers.get('content-type') ?? '' }
      })
    } finally {
      this.releaseImageSlot()
    }
  }

  /** One HTML request at a time, with `minIntervalMs` between starts. */
  private withSlot<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(async () => {
      const waitMs = this.lastStart + this.minIntervalMs - this.now()
      if (waitMs > 0) await this.pause(waitMs)
      this.lastStart = this.now()
      return work()
    })
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  /** Queue one HTML request behind the serial chain. */
  private run<T>(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string },
    handle: (response: Response) => Promise<T>
  ): Promise<T> {
    return this.withSlot(() => this.attempt(url, init, handle))
  }

  /** Take one of the parallel image slots, waiting when the pool is full. */
  private acquireImageSlot(): Promise<void> {
    if (this.imageRunning < this.imageConcurrency) {
      this.imageRunning++
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
      this.imageWaiters.push(resolve)
    })
  }

  /** Hand the image slot to the next waiter, or free it when none waits. */
  private releaseImageSlot(): void {
    const next = this.imageWaiters.shift()
    if (next) next()
    else this.imageRunning--
  }

  /**
   * The request itself: retries with backoff on 429/5xx and mirror rotation on
   * network failures. Callers decide the slotting (serial chain for HTML, the
   * image pool for fetchImage).
   */
  private async attempt<T>(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string },
    handle: (response: Response) => Promise<T>
  ): Promise<T> {
    let target = url
    let lastError: unknown
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) await this.pause(this.backoffMs * 2 ** (attempt - 1))
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), this.timeoutMs)
        try {
          const response = await this.fetcher(target, {
            signal: controller.signal,
            ...init,
            headers: { 'User-Agent': this.userAgent, 'Accept-Language': 'ar,en;q=0.8', ...init.headers }
          })
          if (response.status === 404) throw new LookupError('not-found')
          if (response.status === 429 || response.status >= 500) throw new LookupError('rate-limited')
          if (!response.ok) throw new LookupError('server')
          return await handle(response)
        } finally {
          clearTimeout(timer)
        }
      } catch (error) {
        lastError = error
        if (error instanceof LookupError) {
          if (error.code === 'cancelled' || error.code === 'not-found' || error.code === 'human-check') throw error
          // Mirror rotation only helps when the host itself is unreachable.
          if ((error.code === 'offline' || error.code === 'timeout') && this.advanceMirror()) {
            target = this.rebase(target)
            continue
          }
          continue
        }
        const code = classifyError(error)
        if ((code === 'offline' || code === 'timeout') && this.advanceMirror()) {
          target = this.rebase(target)
          continue
        }
      }
    }
    throw lastError instanceof LookupError ? lastError : new LookupError(classifyError(lastError))
  }

  private advanceMirror(): boolean {
    if (this.baseIndex >= this.bases.length - 1) return false
    this.baseIndex += 1
    return true
  }

  private rebase(url: string): string {
    try {
      const current = new URL(url)
      const next = new URL(this.bases[this.baseIndex])
      return url.replace(current.origin, next.origin)
    } catch {
      return url
    }
  }
}

/** Decode the named/numeric HTML entities that appear in titles and text. */
export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeCodePoint(Number(dec)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
}

const safeCodePoint = (value: number): string =>
  Number.isFinite(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : ''

/** Remove tags and collapse whitespace; entities are decoded first. */
export function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/**
 * First capture group of `pattern`, entity-decoded and trimmed; null when the
 * pattern does not match. `pattern` should have exactly one group.
 */
export function firstText(html: string, pattern: RegExp): string | null {
  const match = pattern.exec(html)
  const value = match?.[1]?.trim()
  return value ? decodeHtmlEntities(value) : null
}

/** All first capture groups of a global `pattern`, entity-decoded, empties dropped. */
export function allText(html: string, pattern: RegExp): string[] {
  const out: string[] = []
  for (const match of html.matchAll(pattern)) {
    const value = match[1]?.trim()
    if (value) out.push(decodeHtmlEntities(value))
  }
  return out
}

/** One attribute value from a tag string, or null. Anchored so `src` does not match inside `data-src`. */
export function attr(tag: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(tag)
  return match?.[1] ?? null
}

/** "354" from "354 - مشروع الطريق"; null when the title does not start with a number. */
export function chapterNumberFromTitle(title: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)/.exec(title)
  if (!match) return null
  const value = Number(match[1].replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

/** A usable absolute image URL (not a lazy placeholder or a data: URI). */
export function isRealImageUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) && !/dflazy\.jpg|placeholder|data:/i.test(url)
}

/** The largest candidate of an srcset list ("url 525w" entries), or null. */
export function largestSrcsetUrl(srcset: string): string | null {
  let best: { url: string; width: number } | null = null
  for (const part of srcset.split(',')) {
    const [url, descriptor] = part.trim().split(/\s+/)
    if (!url || !isRealImageUrl(url)) continue
    const width = Number(/(\d+)w/.exec(descriptor ?? '')?.[1] ?? 0)
    if (!best || width > best.width) best = { url, width }
  }
  return best?.url ?? null
}

/** Chapter type guard for callers that receive unknown data. */
export const isSourceChapter = (value: unknown): value is SourceChapter =>
  !!value && typeof value === 'object' && 'url' in value && typeof (value as SourceChapter).url === 'string'

/** Re-exported so connectors can build summaries without importing shared types twice. */
export type { SourceChapter, SourceChapterPages, SourceInfo, SourceListing, SourceMangaDetails, SourceMangaSummary }
/**
 * Shared plumbing for web source connectors (the "browse from sites" feature).
 *
 * and backoff when the site answers 429 or 5xx. HTML pages run one at a time
 * with a minimum gap between starts, but one that hangs does not hold up the
 * others; image downloads (covers, chapter pages)
 * run a small parallel pool so a grid of covers never queues serially. A site
 * with several addresses takes a list of them: while the first cannot be
 * reached, another one that answers stands in for it, and never for good.
 *
 * Node has no DOM here, so parsing is regex-based: small helpers, kept in this
 * file so every connector shares them. No Electron imports, so the whole file
 * is unit-testable with a fake fetch.
 */
import type { NovelText } from '../../shared/novel'
import type { LookupErrorCode } from '../../shared/online'
import { movedUrl } from '../../shared/site-moves'
import { classifyError, LookupError } from '../lookup'
import { decodeEntities } from '../novel/xhtml'
import { textUpTo } from '../read-up-to'
import { hasNamed, wordings } from './search-words'
import { withoutUnclosedTags } from './unclosed-tags'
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
  /** The site's addresses, its own first. Only ones that are the site's today: a name it gave up may belong to somebody else. */
  mirrors?: string[]
  /** Addresses it had before. What was kept from there is asked for at the one it has now, and nobody is asked there any more. */
  former?: string[]
  /** More hosts its pictures lie on. */
  pictures?: string[]
  /** Override the browser-like default User-Agent (some APIs answer Cloudflare challenges to it). */
  userAgent?: string
  /** A request that hears nothing for this long is given up. */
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
  /** When the whole of it was read (ms), on a site that does not say how many there are. */
  readAt?: number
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

/**
 * The same for a site that gives no count: below the first rows stands what stood there last time. Null when the
 * oldest of these rows is not known, and with it nothing of what comes after them.
 */
export function joinBelow(first: SourceChapter[], kept: KeptList | null | undefined): SourceChapter[] | null {
  const last = first[first.length - 1]?.url
  const at = kept ? kept.chapters.findIndex((chapter) => chapter.url === last) : -1
  if (at < 0) return null
  const here = new Set(first.map((chapter) => chapter.url))
  return [...first, ...kept!.chapters.slice(at + 1).filter((chapter) => !here.has(chapter.url))]
}

/** What every web source connector implements. */
export interface SourceConnector {
  readonly info: SourceInfo
  /**
   * Hostname suffixes whose images may be proxied through manga://web/
   * (the site itself plus any image/CDN hosts it uses).
   */
  readonly imageHostSuffixes: string[]
  /** More of them: the hosts of the site's addresses, now and before, and the ones that were named with its address. */
  readonly movedHosts?: string[]
  /** `only` is asked of a site that has comics and novels (`info.alsoNovels`): its novels alone. */
  browse(page: number, only?: 'novel'): Promise<SourceListing>
  /** `page`: further ones are asked for one after the other, as long as the last had `hasMore`. */
  search(query: string, only?: 'novel', page?: number): Promise<SourceListing>
  /** Only what a single GET of the work itself says, without retries or further pages. */
  firstPage?(url: string, signal?: AbortSignal): Promise<SourceMangaDetails>
  details(mangaUrl: string): Promise<SourceMangaDetails>
  chapterPages(chapterUrl: string): Promise<SourceChapterPages>
  /** Sites with novels: the text of one chapter. */
  novelChapter?(chapterUrl: string): Promise<NovelText>
  /** The works that changed last with the time of their newest chapter, when the first page of the catalog is not that. */
  newest?(): Promise<SourceListing>
  /** The works that are read most there, the first of them first, on a site that says so. */
  mostRead?(): Promise<SourceListing>
  /** Optional: download one image through this connector's plumbing. */
  fetchImage?(url: string): Promise<{ bytes: Uint8Array; contentType: string }>
  /** Optional: one request for an image, answered as it arrives. web-pictures.ts decides which goes first and when to ask again. */
  openImage?(url: string, request: { signal: AbortSignal; headers?: Record<string, string> }): Promise<Response>
  /** Optional: what names an image whose address changes from visit to visit. */
  pictureName?(url: string): string
}

/** Nothing for this long is a timeout; as long as something arrives, a request may take its time. */
const DEFAULT_TIMEOUT_MS = 20_000
/** After this long without the list that says more, the one that was always there is asked for beside it. */
const BESIDE_MS = 8000
/** The list that says more is left alone this long when it was no help, and this long when its site was only busy. */
const PLAIN_MS = 60 * 60_000
const BUSY_MS = 10 * 60_000
/** Fewer works than this on the first page of a list: that is not the list. */
const FEW_WORKS = 5
/** A page that has not begun to answer after this long is asked for a second time beside the first. Slow sites need two or three seconds. */
const ASK_AGAIN_MS = 6000
/** And after this long the next page may go: nobody may be waiting for this one any more. */
const SILENT_MS = 3000
const DEFAULT_MIN_INTERVAL_MS = 350
const DEFAULT_IMAGE_CONCURRENCY = 4
const DEFAULT_MAX_RETRIES = 2
const DEFAULT_BACKOFF_MS = 1500
/** Searches whose words are kept for their further pages. */
const MOST_WORDED = 200
/** Another address stands in for the first one this long, then the first is looked for again. */
const STAND_IN_MS = 5 * 60_000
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
  private readonly former: string[]
  readonly movedHosts: string[]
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
  /** The address in use while the first cannot be reached, and until when. */
  private standIn = { index: 0, until: Number.NEGATIVE_INFINITY }
  private chain: Promise<unknown> = Promise.resolve()
  private lastStart = Number.NEGATIVE_INFINITY

  constructor(options: SourceConnectorOptions) {
    this.fetcher = options.fetch
    this.bases = (options.mirrors ?? []).map((base) => base.replace(/\/+$/, ''))
    if (this.bases.length === 0) this.bases = ['']
    this.former = options.former ?? []
    this.movedHosts = [...[...this.bases, ...this.former].filter(Boolean).map((base) => new URL(base).hostname), ...options.pictures ?? []].map((host) => host.replace(/^www\./, ''))
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS
    this.imageConcurrency = Math.max(1, options.imageConcurrency ?? DEFAULT_IMAGE_CONCURRENCY)
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES
    this.backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS
    this.userAgent = options.userAgent ?? USER_AGENT
    this.now = options.now ?? Date.now
    this.pause = options.sleep ?? wait
  }

  /** The site's address in use (origin, no trailing slash). '' when unset. */
  protected get base(): string {
    return this.bases[this.now() < this.standIn.until ? this.standIn.index : 0] ?? ''
  }

  /** The address the site is known by, whichever is in use. */
  protected get home(): string {
    return this.bases[0]
  }


  /** The words a site had an answer for, by what was typed. */
  private readonly worded = new Map<string, string>()

  abstract browse(page: number, only?: 'novel'): Promise<SourceListing>
  abstract search(query: string, only?: 'novel', page?: number): Promise<SourceListing>
  abstract details(mangaUrl: string): Promise<SourceMangaDetails>
  abstract chapterPages(chapterUrl: string): Promise<SourceChapterPages>

  /**
   * A search for sites that compare letters: a name with signs in it that they do not find is written in another way
   * (search-words.ts), at most three in all. Where none finds the name itself, the first answer with anything in it stands.
   * Its further pages are asked for in the same words, and a page the site does not have is the end.
   */
  protected async byWording(query: string, page: number, ask: (words: string) => Promise<SourceListing>): Promise<SourceListing> {
    const ways = wordings(query)
    const end = { items: [], hasMore: false, page }
    if (page > 1) {
      const words = this.worded.get(query) ?? ways[0]
      return !words ? end : ask(words).catch((error) => { if (error instanceof LookupError && error.code === 'not-found') return end; throw error })
    }
    let best: { words: string; listing: SourceListing } | null = null
    for (const words of ways) {
      const listing = await ask(words)
      if (hasNamed(listing, query)) { best = { words, listing }; break }
      if (!best?.listing.items.length) best = { words, listing }
    }
    if (this.worded.size > MOST_WORDED) this.worded.clear()
    if (best) this.worded.set(query, best.words)
    return best?.listing ?? end
  }

  /** This connector reads its pages by patterns, which must not search for ends that never come (unclosed-tags.ts). */
  protected readonly byPattern: boolean = false
  /** The text of an answer (capped). */
  private readonly textOf = async (response: Response): Promise<string> => {
    const text = await textUpTo(response, MAX_HTML)
    return this.byPattern ? withoutUnclosedTags(text) : text
  }

  /** GET a page and return its text body (capped). `once`: one that is good to have and not needed. It is asked for a single time, and given up after so many ms. */
  protected get(url: string, once?: number): Promise<string> {
    return this.run(url, {}, this.textOf, once)
  }

  protected async singlePage(url: string, signal: AbortSignal): Promise<string> {
    try {
      return await this.withSlot((answered) => {
        if (signal.aborted) throw new LookupError('cancelled')
        return this.attempt(url, {}, this.textOf, answered, this.timeoutMs, signal)
      })
    } catch (error) {
      if (signal.aborted) throw new LookupError('cancelled')
      throw error
    }
  }

  /** The list that says more was no help: until then nobody asks for it. */
  private plainUntil = Number.NEGATIVE_INFINITY

  /**
   * One page of a site's works, out of the list that says more about them, or out of the one it always had: a site that changes a page
   * must not lose its works. A site that is busy is asked for the other one too after a while, and what comes first is taken.
   */
  protected async fuller(page: number, full: () => Promise<SourceListing>, plain: () => Promise<SourceListing>): Promise<SourceListing> {
    if (this.now() < this.plainUntil) return plain()
    const came: { few?: SourceListing; old?: SourceListing } = {}
    const good = full().then((listing) => {
      if (listing.items.length >= (page === 1 ? FEW_WORKS : 1)) return listing
      came.few = listing
      return null
    }, () => null)
    let timer: NodeJS.Timeout | undefined
    const first = await Promise.race([good, new Promise<'busy'>((done) => { timer = setTimeout(() => done('busy'), BESIDE_MS) })])
    clearTimeout(timer)
    if (first && first !== 'busy') return first
    const old = plain().then((listing) => (came.old = listing))
    const listing = first ? await Promise.any([good.then((answer) => answer ?? Promise.reject(new LookupError('not-found'))), old]).catch(() => old) : await old
    if (listing !== came.old) return listing
    if (!listing.items.length) return came.few ?? listing
    this.plainUntil = this.now() + (first ? BUSY_MS : PLAIN_MS)
    return listing
  }

  /** The pages of one long list, a few at a time and in their order: such a list can have fifty. `form`: they are asked for with POST. */
  protected async getTogether(urls: string[], atOnce = 3, form?: Record<string, string>): Promise<string[]> {
    const answers = new Array<string>(urls.length)
    let next = 0
    const worker = async (): Promise<void> => {
      for (let index = next++; index < urls.length; index = next++) {
        answers[index] = await this.attempt(urls[index], form ? formInit(form) : {}, this.textOf)
      }
    }
    await Promise.all(Array.from({ length: Math.min(atOnce, urls.length) }, worker))
    return answers
  }

  /** POST a form-encoded body (empty by default) and return the response text body (capped). */
  protected post(url: string, form: Record<string, string> = {}): Promise<string> {
    return this.run(url, formInit(form), this.textOf)
  }

  /**
   * Public: download one image (cover or chapter page). Images run through a
   * small parallel pool instead of the serial HTML chain, so a grid of covers
   * loads together instead of queueing one-by-one behind the minimum gap.
   */
  async fetchImage(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    await this.acquireImageSlot()
    try {
      return await this.attempt(url, {}, async (response, heard) => ({
        bytes: await readBytes(response, MAX_IMAGE, heard),
        contentType: response.headers.get('content-type') ?? ''
      }))
    } finally {
      this.releaseImageSlot()
    }
  }

  openImage(url: string, { signal, headers }: { signal: AbortSignal; headers?: Record<string, string> }): Promise<Response> {
    // A site that answers at another of its addresses has its pictures there too.
    return this.fetcher(this.here(url), { signal, headers: { ...this.greeting(), ...headers } })
  }

  private greeting(): Record<string, string> {
    return { 'User-Agent': this.userAgent, 'Accept-Language': 'ar,en;q=0.8' }
  }

  /** One HTML request at a time, with `minIntervalMs` between starts. The next one goes when this one is through, or when its site has not `answered` for a while. */
  private withSlot<T>(work: (answered: () => void) => Promise<T>): Promise<T> {
    let next = (): void => {}
    let silence: NodeJS.Timeout | undefined
    const answered = (): void => clearTimeout(silence)
    const run = this.chain.then(async () => {
      // Never longer than the gap itself: a clock that was set back in between would stop the site for hours.
      const waitMs = Math.min(this.minIntervalMs, this.lastStart + this.minIntervalMs - this.now())
      if (waitMs > 0) await this.pause(waitMs)
      this.lastStart = this.now()
      silence = setTimeout(next, SILENT_MS)
      return work(answered)
    }).finally(() => { answered(); next() })
    this.chain = new Promise<void>((resolve) => { next = resolve })
    return run
  }

  /** Queue one HTML request behind the serial chain. */
  private run<T>(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string },
    handle: (response: Response) => Promise<T>,
    once?: number
  ): Promise<T> {
    return this.withSlot((answered) => this.attempt(url, init, handle, answered, once))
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
   * The request itself: retries with backoff on 429/5xx, and the site's next
   * address when one cannot be reached. Callers decide the slotting (serial
   * chain for HTML, the image pool for fetchImage).
   */
  private async attempt<T>(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string },
    handle: (response: Response, heard: () => void) => Promise<T>,
    answered = (): void => {},
    once?: number,
    signal?: AbortSignal
  ): Promise<T> {
    let target = this.here(url)
    let lastError: unknown
    const patience = Math.min(once ?? Infinity, this.timeoutMs)
    for (let attempt = 0; attempt <= (once ? 0 : this.maxRetries); attempt++) {
      if (attempt > 0) await this.pause(this.backoffMs * 2 ** (attempt - 1))
      try {
        const controller = new AbortController()
        let timer = setTimeout(() => controller.abort(), patience)
        const heard = (): void => {
          clearTimeout(timer)
          timer = setTimeout(() => controller.abort(), patience)
        }
        try {
          const request = { signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal, ...init, headers: { ...this.greeting(), ...init.headers } }
          const response = await (once ? this.fetcher(target, request) : this.firstAnswer(target, request))
          answered()
          if (!response.ok) throw new LookupError(refusalOf(response.status))
          const answer = await handle(response, heard)
          this.answeredAt(target)
          return answer
        } finally {
          clearTimeout(timer)
        }
      } catch (error) {
        lastError = error
        const code = classifyError(error)
        if (FINAL.has(code)) throw error
        // Another address only helps when this one cannot be reached at all.
        if (code === 'offline' || code === 'timeout') target = this.elsewhere(target)
      }
    }
    throw lastError instanceof LookupError ? lastError : new LookupError(classifyError(lastError))
  }

  /**
   * Some requests simply get lost. One without an answer is sent a second time beside the first, and whichever answers
   * first is taken: a page of the site is never held up for the whole timeout, nor the ones that wait behind it.
   */
  private firstAnswer(url: string, init: Parameters<SourceFetcher>[1]): Promise<Response> {
    if (init.method === 'POST') return this.fetcher(url, init)
    return new Promise((resolve, reject) => {
      const asked: AbortController[] = []
      let failed = 0
      const ask = (): void => {
        const mine = new AbortController()
        asked.push(mine)
        this.fetcher(url, { ...init, signal: AbortSignal.any([init.signal, mine.signal]) }).then((response) => {
          clearTimeout(second)
          for (const other of asked) if (other !== mine) other.abort()
          resolve(response)
        }, (error: unknown) => {
          if (++failed < asked.length) return
          clearTimeout(second)
          reject(error)
        })
      }
      const second = setTimeout(ask, ASK_AGAIN_MS)
      ask()
    })
  }

  /** Which of the site's addresses this page or picture lies at; -1 = at none of them, and there it stays. */
  private addressOf(url: string): number {
    return this.bases.findIndex((base) => base !== '' && url.startsWith(`${base}/`))
  }

  /** The same page at the address in use, also one that was kept from an address the site had before. */
  protected here(url: string): string {
    const at = this.addressOf(url)
    return at < 0 ? movedUrl(url, this.base, this.former) : this.base + url.slice(this.bases[at].length)
  }

  /** The same page at the next address, after the last one at the first again. */
  private elsewhere(url: string): string {
    const at = this.addressOf(url)
    return at < 0 ? url : this.bases[(at + 1) % this.bases.length] + url.slice(this.bases[at].length)
  }

  /** Only an answer changes the address in use. A lost connection is no move: every address is silent then. */
  private answeredAt(url: string): void {
    const at = this.addressOf(url)
    if (at >= 0 && this.bases[at] !== this.base) this.standIn = { index: at, until: this.now() + STAND_IN_MS }
  }
}

/** What a site means by an answer that is no page. */
const refusalOf = (status: number): LookupErrorCode =>
  status === 404 || status === 410 || status === 451 ? 'not-found' : status === 429 ? 'rate-limited' : status >= 500 ? 'down' : status === 401 || status === 403 ? 'refused' : 'server'
/** Asking once more would only bring the same answer, and a site that says no is not asked twice. */
const FINAL: ReadonlySet<LookupErrorCode> = new Set(['cancelled', 'not-found', 'human-check', 'refused'])

const formInit = (form: Record<string, string>): { method: string; headers: Record<string, string>; body: string } =>
  ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() })

/** An answer's bytes, counted while they arrive: one that is far too large (or unpacks to that) is stopped, not stored. */
async function readBytes(response: Response, most: number, heard: () => void): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body?.getReader()
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    heard()
    chunks.push(part.value)
    size += part.value.length
    if (size > most) {
      void reader?.cancel().catch(() => {})
      throw new LookupError('server')
    }
  }
  return new Uint8Array(Buffer.concat(chunks))
}

/** The characters behind the codes in titles and text ("&hellip;", "&#8217;"); a space that must not break is a space. */
export const decodeHtmlEntities = (text: string): string => decodeEntities(text).replace(/\u00a0/g, ' ')

/** Remove tags and collapse whitespace; entities are decoded first. A tag never holds a "<": that keeps broken pages quick. */
export function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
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

/**
 * The candidates of an srcset list ("url 525w" entries), narrowest first. An address may hold commas itself
 * ("width=300,quality=80/cover.jpg"): an entry ends at the comma behind its width, or at the one the address ends with.
 */
function srcsetCandidates(srcset: string, page?: string): { url: string; width: number }[] {
  return [...srcset.matchAll(/([^\s,]\S*[^\s,]|[^\s,])(?:\s+([^,]*)|,|$)/g)].flatMap(([, address, size]) => {
    const url = page && URL.canParse(address, page) ? new URL(address, page).href : address
    return isRealImageUrl(url) ? [{ url, width: Number(/(\d+)w/.exec(size ?? '')?.[1] ?? 0) }] : []
  }).sort((a, b) => a.width - b.width)
}

/** The largest candidate of an srcset list, or null. For the pages of a chapter. */
export const largestSrcsetUrl = (srcset: string): string | null => srcsetCandidates(srcset).pop()?.url ?? null

/** Twice the widest ordinary card, and still sharp on the large first one. */
const COVER_WIDTH = 480
/** An untouched original: megabytes for a picture as large as a hand. A small one looks better than the wait. */
const HUGE_COVER = 1600
const SMALL_COVER = 300

/** The candidate for a cover: the smallest that is wide enough, or the largest there is. `page` is where the list stands, for addresses without their site. */
export function coverSrcsetUrl(srcset: string, page?: string): string | null {
  const all = srcsetCandidates(srcset, page)
  const largest = all[all.length - 1]
  const fits = all.find((entry) => entry.width >= COVER_WIDTH) ?? largest
  const below = all.filter((entry) => entry.width >= SMALL_COVER && entry.width < COVER_WIDTH).pop()
  return (fits && fits.width > HUGE_COVER && below ? below : fits)?.url ?? null
}

/** The size an <img> states for itself; null when it does not. */
export function statedSize(width: string | null | undefined, height: string | null | undefined): { width: number; height: number } | null {
  const size = { width: Number(width), height: Number(height) }
  // Placeholders are tiny.
  return size.width >= 50 && size.height >= 50 && size.width < 30_000 && size.height < 100_000 ? size : null
}

/** Only when the site says something about its pages at all. */
export const pageSizes = (sizes: SourceChapterPages['sizes']): Pick<SourceChapterPages, 'sizes'> => (sizes?.some((size) => size) ? { sizes } : {})

/** Chapter type guard for callers that receive unknown data. */
export const isSourceChapter = (value: unknown): value is SourceChapter =>
  !!value && typeof value === 'object' && 'url' in value && typeof (value as SourceChapter).url === 'string'

/** Re-exported so connectors can build summaries without importing shared types twice. */
export type { SourceChapter, SourceChapterPages, SourceInfo, SourceListing, SourceMangaDetails, SourceMangaSummary }
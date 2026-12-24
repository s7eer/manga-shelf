/**
 * Pictures from sites: which one comes first, how one that does not come is asked for again, and that none is
 * fetched twice.
 *
 *  - The pages on screen come first and have the line to themselves, then the pages after them, then covers, then
 *    chapters being downloaded. What nobody looks at any more is not fetched any further.
 *  - A picture is handed over while it arrives, so the top of a page shows long before its foot.
 *  - A site that says nothing for a few seconds is asked a second time beside the first request, and the one that
 *    answers first is taken. A picture that stops half way goes on from there. A slow one may take its time.
 *  - Whoever wants a picture that is on its way joins in: the page, the enlarger, the translator, a download.
 *  - Whole pictures are kept on disk (picture-store.ts), so the next visit asks the site for nothing.
 *
 * No Electron imports: the tests drive it with a made-up site.
 */
import { imageSize } from '../shared/image-size'
import type { PictureSize } from '../shared/sources'
import { classifyError, LookupError } from './lookup'
import { KIND_BYTES, PICTURE_TYPES, pictureKind, type PictureKind } from './picture-kind'
import type { PictureStore, StoredPicture } from './picture-store'

/** Places in the line. The reader's own pages are 0 (on screen) and 1, 2, 3 and so on (after it). */
export const RANK = { cover: 500, enhance: 600, download: 900 } as const

/**
 * Pictures of one host on their way together. Pages follow each other: the fewer share the line, the sooner the nearest
 * is whole. Covers are small and wanted all at once, and a browser asks today's sites for more than this.
 */
const TOGETHER = { pages: 3, covers: 8, downloads: 4 } as const
/** To a site of the older kind (HTTP/1.1) Chromium lets only so many requests out at once; the others wait inside it and look silent. */
const CONNECTIONS = 6
/** While a page on screen is on its way, one more picture may join it each time this long has passed. */
const JOIN_MS = 2000
/** A picture that sent nothing for this long is not using the line, so the next one may go. */
const SILENT_MS = 1500
/** Nothing for this long: ask a second time beside the first. Sites answer within half a second. */
const ASK_AGAIN_MS = 3000
/** Nothing for this long: both are given up, and the picture is asked for anew. */
const GIVE_UP_MS = 10_000
/** Requests that brought nothing at all before a picture is given up. */
const MOST_REQUESTS = 4
/** Longest time for one picture, however slow the line is. */
const LONGEST_MS = 5 * 60_000
/** Longest wait a site can ask for. */
const MOST_PAUSE_MS = 20_000
/** A site that said "too many requests" is asked for one picture at a time for this long. */
const GENTLE_MS = 5 * 60_000
const WATCH_MS = 250
/** When only this little is left of a picture nobody wants any more, it is let in and kept. */
const NEARLY = 150_000
const MOST_BYTES = 30 * 1024 * 1024
/** Dots a picture may have; opening more would fill the memory. The library reader has the same limit. */
const MOST_DOTS = 150_000_000
/** How large a picture is stands in its first bytes, but behind everything a camera or a program wrote about it. */
const SIZE_WITHIN = 512 * 1024

export interface WebPicturesOptions {
  store: Pick<PictureStore, 'read' | 'head' | 'write'>
  /** One request for a picture, sent the way its site wants it. */
  open(url: string, request: { signal: AbortSignal; headers: Record<string, string> }): Promise<Response>
  /** The part of an address that names the picture, for sites that hand out the same one under new addresses. */
  nameOf?(url: string): string
  /** The pictures on the reader's list say how large they are as soon as that is known. */
  onSize?(size: PictureSize): void
  /** A smaller copy of a JPEG or PNG; null when it cannot be opened. */
  shrink?(bytes: Uint8Array, width: number): Uint8Array | null
  /** First pause after an error of the site; it doubles each time. */
  backoffMs?: number
  /** False when this computer has no network at all: then nothing is tried again and again. */
  online?(): boolean
}

/** Someone a picture is handed to while it arrives. */
interface Reader {
  controller: ReadableStreamDefaultController<Uint8Array>
  /** How wide it will be shown at most; 0 = as it is. */
  width: number
  /** Bytes handed over so far. */
  given: number
}

interface Job {
  name: string
  url: string
  host: string
  rank: number
  order: number
  /** On the reader's list, even while no window shows it. */
  listed: boolean
  readers: Set<Reader>
  /** How many wait for the whole picture. */
  takers: number
  /** Kept on disk once it is whole. */
  keep: boolean
  /** Whole, and only here until it is on disk. */
  done: boolean
  chunks: Uint8Array[]
  size: number
  total: number | null
  /** The site's mark for exactly this file: with it, the rest of it can be asked for. */
  tag: string | null
  kind: PictureKind | null
  /** Its own width, once `sized`. */
  width: number
  sized: boolean
  requests: Set<AbortController>
  /** Requests since the last byte. */
  tries: number
  begun: number
  /** When it was last heard of: its request went out, or a byte came. */
  heard: number
  notBefore: number
  whole: Promise<StoredPicture>
  settle(picture: StoredPicture | null, error?: unknown): void
}

/** Milliseconds that only go forward: the clock of a PC can be set back. */
const clock = (): number => performance.now()

/** Asking again would bring the same: it is gone, it is no picture, or one too large to open. */
class Refused extends LookupError {}

/** The site sent something else, mostly a page of words ("too many requests"). */
export class NoPicture extends Refused {
  constructor() {
    super('server')
  }
}

export class WebPictures {
  private readonly jobs = new Map<string, Job>()
  /** The reader's list by name: what is on screen (0), then what comes after it (1, 2, 3 ...). */
  private wanted = new Map<string, number>()
  /** Pictures of the list that did not come although they may be there: they are tried again with the next list. */
  private readonly missed = new Set<string>()
  /** Hosts that asked for patience: nothing before `until`, and one picture at a time before `gentle`. */
  private readonly patience = new Map<string, { until: number; gentle: number }>()
  private order = 0
  private timer: NodeJS.Timeout | undefined
  private readonly nameOf: (url: string) => string
  private readonly backoffMs: number

  constructor(private readonly options: WebPicturesOptions) {
    this.nameOf = options.nameOf ?? ((url) => url)
    this.backoffMs = options.backoffMs ?? 1500
  }

  /* ---------- asking for a picture ---------- */

  /**
   * For the window: answered at once, and the picture follows as it arrives. With `width`, one that is much wider comes
   * as a smaller copy, which is made once. Without `mayAsk` only a picture that is here already is given, else null.
   */
  async response(url: string, { width = 0, mayAsk = true }: { width?: number; mayAsk?: boolean } = {}): Promise<Response | null> {
    const name = this.nameOf(url)
    // The disk answers in any order; the line goes by who asked first.
    const order = ++this.order
    // One that is on its way is joined; between the disk and the line it would be missed.
    const kept = this.jobs.has(name) ? null : (width ? await this.options.store.read(smallName(name, width)) : null) ?? await this.options.store.read(name)
    if (kept) {
      const { bytes, contentType } = this.fitting(name, kept, width)
      return new Response(bytes as Uint8Array<ArrayBuffer>, { status: 200, headers: { 'Content-Type': contentType, 'Content-Length': String(bytes.length) } })
    }
    if (!mayAsk) return null
    const job = this.job(url, name, RANK.cover, order)
    job.keep = true
    let reader: Reader
    // That a window has left is only told through its stream, so it gets one before the first byte is here.
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        reader = { controller, width, given: 0 }
        job.readers.add(reader)
        if (job.done) this.complete(job, reader)
        else this.feed(job, reader)
      },
      cancel: () => {
        job.readers.delete(reader)
        this.leave(job)
      }
    })
    return new Response(body, { status: 200, headers: { 'Content-Type': job.kind ? PICTURE_TYPES[job.kind] : typeByAddress(url) } })
  }

  /** For the enlarger and for downloads: the whole picture. A downloaded one gets a file of its own and is not kept here. */
  async bytes(url: string, rank: number = RANK.enhance): Promise<StoredPicture> {
    const name = this.nameOf(url)
    const kept = this.jobs.has(name) ? null : await this.options.store.read(name)
    if (kept) return kept
    const job = this.job(url, name, rank)
    if (rank < RANK.download) job.keep = true
    job.takers++
    return job.whole.finally(() => { job.takers-- })
  }

  /**
   * What the reader shows, and what comes after it in this order. These pictures go before all others, and come in even
   * when no window shows them yet. The ones that were on the last list and are not on this one are let go.
   */
  want(now: string[], next: string[]): void {
    const before = this.wanted
    const urls = new Map([...now, ...next].map((url) => [this.nameOf(url), url]))
    const shown = new Set(now.map(this.nameOf))
    this.wanted = new Map([...urls.keys()].map((name, index) => [name, shown.has(name) ? 0 : index + 1]))
    for (const job of [...this.jobs.values()]) {
      const place = this.wanted.get(job.name)
      if (place !== undefined) this.list(job, place)
      else if (job.listed) {
        job.listed = false
        job.rank = RANK.cover
        this.leave(job)
      }
    }
    for (const [name, url] of urls) if ((!before.has(name) || this.missed.has(name)) && !this.jobs.has(name)) void this.bring(name, url)
    this.missed.clear()
    this.pump()
  }

  private list(job: Job, place: number): void {
    const news = !job.listed
    job.rank = place
    job.listed = true
    job.keep = true
    if (news) this.tellSize(job)
  }

  /** Get a picture of the list onto the disk, unless it is there. */
  private async bring(name: string, url: string): Promise<void> {
    if (await this.sizeOnDisk(name)) return
    const place = this.wanted.get(name)
    if (place !== undefined) this.list(this.job(url, name, place), place)
  }

  /** A smaller copy the window made of a kind that cannot be opened here. Only of a picture that is kept, and only if it is one itself. */
  async keepSmaller(url: string, width: number, bytes: Uint8Array): Promise<void> {
    const name = this.nameOf(url)
    const size = dots(bytes)
    if (size && size.width <= width * 2 && await this.sizeOnDisk(name)) await this.options.store.write(smallName(name, width), bytes)
  }

  /** The sizes of those that are here or on their way; null for the others. */
  sizes(urls: string[]): Promise<Size[]> {
    return Promise.all(urls.map(async (url) => {
      const name = this.nameOf(url)
      return this.sizeOf(this.jobs.get(name)) ?? this.sizeOnDisk(name)
    }))
  }

  private async sizeOnDisk(name: string): Promise<Size> {
    const { store } = this.options
    const head = await store.head(name, 4096)
    if (!head || !pictureKind(head)) return null
    return dots(head) ?? dots(await store.head(name, SIZE_WITHIN) ?? head)
  }

  private sizeOf = (job: Job | undefined): Size => (job?.sized && job.chunks.length ? dots(job.chunks[0]) : null)

  private job(url: string, name: string, rank: number, order = ++this.order): Job {
    const place = this.wanted.get(name) ?? rank
    const known = this.jobs.get(name)
    if (known) {
      known.rank = Math.min(known.rank, place)
      return known
    }
    let settle!: Job['settle']
    const whole = new Promise<StoredPicture>((resolve, reject) => { settle = (picture, error) => (picture ? resolve(picture) : reject(error)) })
    whole.catch(() => {})
    const job: Job = {
      name, url, host: hostOf(url), rank: place, order, listed: false, readers: new Set(), takers: 0, keep: false, done: false,
      chunks: [], size: 0, total: null, tag: null, kind: null, width: 0, sized: false,
      requests: new Set(), tries: 0, begun: 0, heard: 0, notBefore: 0, whole, settle
    }
    this.jobs.set(name, job)
    // Whoever asked says first what it is for.
    queueMicrotask(() => this.pump())
    return job
  }

  /** Someone has gone. When nobody else wants the picture, it is not fetched any further. */
  private leave(job: Job): void {
    if (job.done || job.listed || job.takers || job.readers.size) return
    if (job.keep && job.size && job.total !== null && job.total - job.size < NEARLY) return
    this.fail(job, new LookupError('cancelled'))
  }

  /* ---------- the line ---------- */

  private pump(): void {
    const hosts = new Map<string, Job[]>()
    for (const job of this.jobs.values()) hosts.set(job.host, [...(hosts.get(job.host) ?? []), job])
    for (const [host, jobs] of hosts) this.pumpHost(host, jobs)
    if (this.jobs.size && !this.timer) this.timer = setInterval(() => this.watch(), WATCH_MS)
    if (!this.jobs.size && this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  private pumpHost(host: string, jobs: Job[]): void {
    const now = clock()
    const { until, gentle } = this.patience.get(host) ?? { until: 0, gentle: 0 }
    if (until > now) return
    const moving = jobs.filter((job) => job.requests.size && now - job.heard < SILENT_MS)
    const shown = moving.filter((job) => job.rank === 0)
    let others = moving.length - shown.length
    const silent = jobs.some((job) => job.requests.size && now - job.heard >= SILENT_MS)
    const waiting = jobs.filter((job) => !job.done && !job.requests.size && job.notBefore <= now).sort((a, b) => a.rank - b.rank || a.order - b.order)
    for (const job of waiting) {
      if (gentle > now && shown.length + others > 0) return
      if (job.rank === 0) {
        this.ask(job)
        shown.push(job)
        continue
      }
      const together = job.rank < RANK.cover ? TOGETHER.pages : job.rank < RANK.download ? TOGETHER.covers : TOGETHER.downloads
      const joining = shown.length ? Math.floor((now - Math.min(...shown.map((page) => page.begun))) / JOIN_MS) : Infinity
      if (others >= Math.min(together, joining) || (silent && shown.length + others >= CONNECTIONS)) return
      this.ask(job)
      others++
    }
  }

  /** Four times a second while something is on its way: who has gone quiet? */
  private watch(): void {
    const now = clock()
    const moving = new Map<string, number>()
    for (const { host, requests, heard } of this.jobs.values()) if (requests.size && now - heard < SILENT_MS) moving.set(host, (moving.get(host) ?? 0) + 1)
    for (const job of [...this.jobs.values()]) {
      if (!job.requests.size) continue
      // The line is full: a silent one may only be waiting for its turn, so its time does not run.
      if (job.rank > 0 && (moving.get(job.host) ?? 0) >= CONNECTIONS) job.heard = Math.max(job.heard, now - SILENT_MS)
      const quiet = now - job.heard
      if (now - job.begun > LONGEST_MS) this.fail(job, new LookupError('timeout'))
      else if (quiet > GIVE_UP_MS) this.again(job, new LookupError('timeout'))
      else if (quiet > ASK_AGAIN_MS && job.requests.size === 1 && job.tries < MOST_REQUESTS) this.ask(job)
    }
    this.pump()
  }

  /** Send a request for a picture, or for the rest of it. */
  private ask(job: Job): void {
    const control = new AbortController()
    if (!job.requests.size) job.heard = clock()
    job.begun ||= clock()
    job.requests.add(control)
    job.tries++
    this.receive(job, control).then(
      (read) => { if (read) void this.arrived(job) },
      (error) => {
        control.abort()
        // When one of two requests fails, the other may still bring the picture.
        if (job.requests.delete(control) && !job.requests.size) this.again(job, error)
      }
    )
  }

  /** Read one answer to its end. False: another request was faster, or nobody wants the picture any more. */
  private async receive(job: Job, control: AbortController): Promise<boolean> {
    const from = job.size
    const response = await this.options.open(job.url, {
      signal: control.signal,
      headers: from && job.tag ? { Range: `bytes=${from}-`, 'If-Range': job.tag } : {}
    })
    if (!job.requests.has(control)) return false
    // Nothing comes after what is here, or the site counts differently: from the beginning, then.
    if (response.status === 416) {
      job.tag = null
      throw new TypeError('fetch failed')
    }
    this.judge(job, response)
    /** Where in the picture the next byte of this answer belongs. */
    let at = response.status === 206 ? Number(/^bytes (\d+)-/.exec(response.headers.get('content-range') ?? '')?.[1] ?? NaN) : 0
    if (at !== 0 && at !== from) throw new Refused('server')
    const length = Number(response.headers.get('content-length'))
    if (length > MOST_BYTES) throw new Refused('server')
    if (length > 0 && !response.headers.get('content-encoding')) job.total = at + length
    if (!from) job.tag = /^"/.test(response.headers.get('etag') ?? '') ? response.headers.get('etag') : null
    const body = response.body!.getReader()
    for (;;) {
      const { done, value } = await body.read()
      if (!job.requests.has(control)) return false
      if (done) break
      // The first request that brings something is the one that is read.
      for (const other of job.requests) if (other !== control) {
        job.requests.delete(other)
        other.abort()
      }
      job.heard = clock()
      // A site that begins anew sends what is already here once more, and it has to be the same.
      const twice = value.subarray(0, Math.max(0, job.size - at))
      if (!sameBytes(job.chunks, at, twice)) throw new Refused('server')
      at += value.length
      if (twice.length < value.length) this.add(job, value.subarray(twice.length))
    }
    if (job.total !== null && at < job.total) throw new TypeError('fetch failed')
    return true
  }

  /** What an answer means, before anything of it is read. */
  private judge(job: Job, response: Response): void {
    const { status } = response
    if (status === 429 || (status === 503 && response.headers.has('retry-after'))) {
      const asked = Number(response.headers.get('retry-after')) * 1000
      const pause = Math.min(MOST_PAUSE_MS, asked > 0 ? asked : this.pauseAfter(job))
      this.patience.set(job.host, { until: clock() + pause, gentle: clock() + GENTLE_MS })
    }
    if (status === 429 || status >= 500) throw new LookupError('rate-limited')
    if (status === 404 || status === 410) throw new Refused('not-found')
    if (!response.ok || !response.body) throw new Refused('server')
  }

  private pauseAfter = (job: Job): number => this.backoffMs * 2 ** Math.max(0, job.tries - 1)

  private add(job: Job, fresh: Uint8Array): void {
    job.chunks.push(fresh)
    job.size += fresh.length
    job.tries = 0
    if (job.size > MOST_BYTES) throw new Refused('server')
    if (!job.sized) this.look(job)
    for (const reader of job.readers) this.feed(job, reader)
  }

  /** The first bytes say what it is and how large it is. */
  private look(job: Job): void {
    if (job.size < KIND_BYTES) return
    if (job.chunks.length > 1) job.chunks = [joined(job.chunks, job.size)]
    job.kind ??= pictureKind(job.chunks[0])
    if (!job.kind) throw new NoPicture()
    const size = imageSize(job.chunks[0])
    job.sized = !!size || job.size > SIZE_WITHIN
    if (!size) return
    if (size.width * size.height > MOST_DOTS) throw new Refused('server')
    job.width = size.width
    if (job.listed) this.tellSize(job)
  }

  private tellSize(job: Job): void {
    const size = this.sizeOf(job)
    if (size) this.options.onSize?.({ url: job.url, ...size })
  }

  /* ---------- handing over ---------- */

  /** Give someone what arrived since the last time. One who will get a smaller copy waits for the whole picture. */
  private feed(job: Job, reader: Reader): void {
    if (!job.kind || (reader.width && (!job.sized || this.shrinks(job.kind, job.width, reader.width)))) return
    let start = 0
    for (const chunk of job.chunks) {
      if (start + chunk.length > reader.given) reader.controller.enqueue(chunk.subarray(Math.max(0, reader.given - start)))
      start += chunk.length
    }
    reader.given = job.size
  }

  private complete(job: Job, reader: Reader): void {
    job.readers.delete(reader)
    const { bytes } = this.fitting(job.name, { bytes: job.chunks[0], contentType: '' }, reader.given ? 0 : reader.width)
    if (reader.given < bytes.length) reader.controller.enqueue(bytes.subarray(reader.given))
    reader.controller.close()
  }

  /** Every byte is here. */
  private async arrived(job: Job): Promise<void> {
    job.requests.clear()
    // An answer without a picture in it.
    if (!job.kind) return this.again(job, new TypeError('fetch failed'))
    const bytes = joined(job.chunks, job.size)
    job.chunks = [bytes]
    job.done = true
    for (const reader of [...job.readers]) this.complete(job, reader)
    job.settle({ bytes, contentType: PICTURE_TYPES[job.kind] })
    this.pump()
    // Until it is on disk, whoever asks is given these bytes. The store refuses one whose end is missing.
    if (job.keep) await this.options.store.write(job.name, bytes)
    this.jobs.delete(job.name)
    this.pump()
  }

  /** It did not come: ask once more after a pause, or give it up. */
  private again(job: Job, error: unknown): void {
    for (const control of job.requests) control.abort()
    job.requests.clear()
    const code = classifyError(error)
    const final = error instanceof Refused || code === 'human-check'
    if (final || job.tries >= MOST_REQUESTS || (code === 'offline' && this.options.online?.() === false)) {
      if (!final && job.listed) this.missed.add(job.name)
      this.fail(job, error)
      return
    }
    job.notBefore = code === 'timeout' ? 0 : clock() + this.pauseAfter(job)
    this.pump()
  }

  private fail(job: Job, error: unknown): void {
    this.jobs.delete(job.name)
    for (const control of job.requests) control.abort()
    job.requests.clear()
    for (const reader of job.readers) reader.controller.error(error)
    job.readers.clear()
    job.settle(null, error)
    this.pump()
  }

  /* ---------- smaller copies ---------- */

  private shrinks = (kind: PictureKind | null, own: number, width: number): boolean =>
    !!this.options.shrink && (kind === 'jpeg' || kind === 'png') && own > width * 2

  /** The picture as it is, or the smaller copy of one that is much wider than it will be shown. */
  private fitting(name: string, picture: StoredPicture, width: number): StoredPicture {
    const own = width ? imageSize(picture.bytes)?.width ?? 0 : 0
    if (!width || !this.shrinks(pictureKind(picture.bytes), own, width)) return picture
    const bytes = this.options.shrink!(picture.bytes, width)
    if (!bytes) return picture
    void this.options.store.write(smallName(name, width), bytes)
    return { bytes, contentType: PICTURE_TYPES[pictureKind(bytes) ?? 'jpeg'] }
  }
}

type Size = { width: number; height: number } | null
function dots(bytes: Uint8Array): Size {
  const size = imageSize(bytes)
  return size && { width: size.width, height: size.height }
}

const smallName = (name: string, width: number): string => `${name} ${width}`

function hostOf(url: string): string {
  try { return new URL(url).host } catch { return '' }
}

/** Good enough until the first bytes are here: a picture is shown by what is in it, not by this. */
function typeByAddress(url: string): string {
  const ending = /\.(png|webp|gif|avif)(?:[?#]|$)/i.exec(url)?.[1].toLowerCase()
  return ending ? `image/${ending}` : 'image/jpeg'
}

function joined(chunks: Uint8Array[], size: number): Uint8Array {
  if (chunks.length === 1) return chunks[0]
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.length
  }
  return bytes
}

/** `bytes` are what the chunks hold from `at` on. */
function sameBytes(chunks: Uint8Array[], at: number, bytes: Uint8Array): boolean {
  let start = 0
  for (const chunk of bytes.length ? chunks : []) {
    const first = Math.max(at, start), last = Math.min(at + bytes.length, start + chunk.length)
    for (let i = first; i < last; i++) if (chunk[i - start] !== bytes[i - at]) return false
    start += chunk.length
  }
  return true
}

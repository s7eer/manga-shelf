/**
 * Pictures from sites: which one comes first, how one that does not come is asked for again, and that none is
 * fetched twice.
 *
 *  - The pages on screen come first and have the line to themselves, then the pages after them, then covers, then
 *    chapters being downloaded. What nobody looks at any more is not fetched any further.
 *  - Behind all of these come pages of chapters that nobody has opened yet (keep-ahead.ts), one at a time. They step
 *    back while somebody waits for anything, on whatever site.
 *  - A picture is handed over while it arrives, so the top of a page shows long before its foot.
 *  - A site that says nothing for a few seconds is asked a second time beside the first request, and the one that
 *    answers first is taken. A picture that stops half way goes on from there. A slow one may take its time.
 *  - A site that has more to do than it can is not asked for more and more, and the first request for a picture stays
 *    for as long as the site may still come to it.
 *  - Whoever wants a picture that is on its way joins in: the page, the enlarger, the translator, a download.
 *  - Whole pictures are kept on disk (picture-store.ts), so the next visit asks the site for nothing.
 *
 * No Electron imports: the tests drive it with a made-up site.
 */
import { imageSize, MOST_PICTURE_DOTS } from '../shared/image-size'
import type { PictureSize } from '../shared/sources'
import { classifyError, LookupError } from './lookup'
import { KIND_BYTES, PICTURE_TYPES, pictureKind, type PictureKind } from './picture-kind'
import type { PictureStore, StoredPicture } from './picture-store'

/** Places in the line. The reader's own pages are 0 (on screen) and 1, 2, 3 and so on (after it). */
export const RANK = { cover: 500, enhance: 600, download: 900, ahead: 1000 } as const

/**
 * Pictures of one host on their way together. Pages follow each other, a spread at a time: the fewer share the line, the
 * sooner the nearest is whole. Covers are small and wanted all at once, and a browser asks today's sites for more than this.
 */
const TOGETHER = { pages: 2, covers: 8, downloads: 4, ahead: 1 } as const
/**
 * Requests one host has not come to yet. A site that is up but overloaded has a queue of its own, and more of them would
 * only make it longer. Pages on screen always go. A second request may be one more than this: when it gets through, the
 * ones that went out before it are known to be stuck, and only the other limit counts them.
 */
const MOST_QUEUED = 12
/** Requests to one host in all, however many are stuck. */
const MOST_OPEN = 24
/** To a site of the older kind (HTTP/1.1) Chromium lets only so many requests out at once; the others wait inside it and look silent. */
const CONNECTIONS = 6
/** A picture that sent nothing for this long is not using the line, so the next one may go. */
const SILENT_MS = 1500
/** Nothing for this long: ask a second time beside the first. Sites answer within half a second. */
const ASK_AGAIN_MS = 3000
/** And each time this long has passed, once more in place of the second. The first stays: a slow site comes to it before the others. */
const ONCE_MORE_MS = 10_000
/** Nothing for this long is the end of a page somebody is looking at. */
const ON_SCREEN_MS = 20_000
/** A picture nobody sees may wait for as long as its site answers at all: only when nothing came from there for this long, it is given up. */
const UNSEEN_MS = 60_000
/** Requests for a picture that bring nothing, no more than this. */
const MOST_REQUESTS = 4
/** Longest time for one picture, however slow the line is. */
const LONGEST_MS = 5 * 60_000
/** Longest wait a site can ask for. */
const MOST_PAUSE_MS = 20_000
/** A site that said "too many requests" is asked for one picture at a time for this long. */
const GENTLE_MS = 5 * 60_000
const WATCH_MS = 250
/** When only this little is left of a picture nobody wants any more, or that has to step back, it is let in and kept. */
const NEARLY = 150_000
/** What is only kept ahead begins once nobody has waited for this long: between two chapters of a download the line is free for a moment only. */
const CALM_MS = 500
const MOST_BYTES = 30 * 1024 * 1024
/** Copies of this width and wider are made here, narrower ones by the window, which opens every cover once (strips/look-at.ts). */
const MADE_HERE = 480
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
  /** Somebody waits for a page of a site: pictures that are only kept ahead leave the line to it. */
  busy?(): boolean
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
  /** How many wait for the whole picture, and how many of them only keep it for later. */
  takers: number
  forLater: number
  /** Kept on disk once it is whole. */
  keep: boolean
  /** Done once it was written there. */
  kept?: Promise<void>
  /** Whole, and only here until it is on disk. */
  done: boolean
  chunks: Uint8Array[]
  size: number
  total: number | null
  /** The site's mark for exactly this file: with it, the rest of it can be asked for. */
  tag: string | null
  /** The site says that it sends parts of a file. */
  parts: boolean
  kind: PictureKind | null
  /** Its own width, once `sized`. */
  width: number
  sized: boolean
  requests: Set<AbortController>
  /** Requests since the last byte. */
  tries: number
  /** How often it was asked for again beside its first request. */
  beside: number
  /** Which one its first request was, of all that ever went out. */
  turn: number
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
  /**
   * The latest of all requests that each host has answered, when it answered last, and how long it took. A silent request
   * that went out before that one is stuck; one that went out after it may only be waiting for its turn, and that since the
   * last answer.
   */
  private readonly answers = new Map<string, { turn: number; at: number; took: number }>()
  private order = 0
  private turns = 0
  private timer: NodeJS.Timeout | undefined
  /** Nothing that is only kept ahead goes out before this. */
  private calmAt = 0
  private readonly nameOf: (url: string) => string
  /** Smaller copies on their way to the disk. */
  private readonly made = new Map<string, StoredPicture>()
  private readonly backoffMs: number

  constructor(private readonly options: WebPicturesOptions) {
    this.nameOf = options.nameOf ?? ((url) => url)
    this.backoffMs = options.backoffMs ?? 1500
  }

  /* ---------- asking for a picture ---------- */

  waitingFor(matches: (url: string) => boolean): boolean {
    for (const job of this.jobs.values()) if (!job.done && matches(job.url)) return true
    return false
  }

  /**
   * For the window: answered at once, and the picture follows as it arrives. With `width`, one that is much wider comes
   * as a smaller copy, which is made once. Without `mayAsk` only a picture that is here already is given, else null.
   */
  async response(url: string, { width = 0, mayAsk = true }: { width?: number; mayAsk?: boolean } = {}): Promise<Response | null> {
    const name = this.nameOf(url)
    // The disk answers in any order; the line goes by who asked first.
    const order = ++this.order
    // A copy the window has just made is here before the picture itself is on the disk, and it can still be here when that has left. One that is on its way is
    // joined; between the disk and the line it would be missed.
    const kept = this.made.get(smallName(name, width)) ?? (this.jobs.has(name) ? null : (width ? await this.smaller(name, width) : null) ?? await this.options.store.read(name) ?? (width ? null : await this.smaller(name, MADE_HERE)))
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

  /**
   * For the enlarger and for downloads: the whole picture. A downloaded one gets a file of its own and is not kept here.
   * Whoever does not want it any longer says so with the `signal`. `anew`: from its site, also when it is kept.
   */
  async bytes(url: string, rank: number = RANK.enhance, { signal, anew = false }: { signal?: AbortSignal; anew?: boolean } = {}): Promise<StoredPicture> {
    const name = this.nameOf(url)
    const kept = anew || this.jobs.has(name) ? null : await this.options.store.read(name)
    if (signal?.aborted) throw new LookupError('cancelled')
    if (kept) return kept
    const job = this.job(url, name, rank)
    if (rank < RANK.download) job.keep = true
    job.takers++
    let leave = (): void => {}
    const left = new Promise<never>((_, reject) => { leave = () => reject(new LookupError('cancelled')) })
    signal?.addEventListener('abort', leave)
    try {
      return await Promise.race([job.whole, left])
    } finally {
      signal?.removeEventListener('abort', leave)
      job.takers--
      if (signal?.aborted) this.leave(job)
    }
  }

  /** Get a picture that nobody has asked for yet onto the disk. Everything else goes before it, also while it is on its way. */
  async ahead(url: string, signal: AbortSignal): Promise<void> {
    const name = this.nameOf(url)
    const here = !this.jobs.has(name) && await this.sizeOnDisk(name)
    if (signal.aborted) throw new LookupError('cancelled')
    if (here) return
    const job = this.job(url, name, RANK.ahead)
    job.keep = true
    job.takers++
    job.forLater++
    let leave = (): void => {}
    const left = new Promise<never>((_, reject) => { leave = () => reject(new LookupError('cancelled')) })
    signal.addEventListener('abort', leave)
    try {
      await Promise.race([job.whole, left])
    } finally {
      signal.removeEventListener('abort', leave)
      job.takers--
      job.forLater--
      if (signal.aborted) this.leave(job)
    }
    await job.kept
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
    // Somebody looks at it now: it is asked for once more, and has its time from here.
    if (place === 0 && job.rank > 0) Object.assign(job, { tries: 0, beside: 0, heard: Math.max(job.heard, clock() - ASK_AGAIN_MS) })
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

  /** A smaller copy the window made. Only of a picture that is kept, and only if it is one itself. */
  async keepSmaller(url: string, width: number, bytes: Uint8Array): Promise<void> {
    const name = this.nameOf(url), small = smallName(name, width), size = dots(bytes), kind = pictureKind(bytes)
    if (!size || !kind || size.width > width * 2) return
    // The window shows it at once, and the disk may still be busy with the picture itself.
    this.made.set(small, { bytes, contentType: PICTURE_TYPES[kind] })
    try {
      await this.jobs.get(name)?.kept
      if (await this.sizeOnDisk(name)) await this.options.store.write(small, bytes)
    } finally {
      this.made.delete(small)
    }
  }

  /** The copy of this width. The window makes those for strips: until it has, one for a card does as well. */
  private async smaller(name: string, width: number): Promise<StoredPicture | null> {
    const { store } = this.options, small = smallName(name, width)
    return await store.read(small) ?? (width < MADE_HERE ? store.read(smallName(name, MADE_HERE)) : null)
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
      name, url, host: hostOf(url), rank: place, order, listed: false, readers: new Set(), takers: 0, forLater: 0, keep: false, done: false,
      chunks: [], size: 0, total: null, tag: null, parts: false, kind: null, width: 0, sized: false,
      requests: new Set(), tries: 0, beside: 0, turn: 0, begun: 0, heard: 0, notBefore: 0, whole, settle
    }
    this.jobs.set(name, job)
    // Whoever asked says first what it is for.
    queueMicrotask(() => this.pump())
    return job
  }

  /** Someone has gone. When nobody else wants the picture, it is not fetched any further. */
  private leave(job: Job): void {
    if (job.done || job.listed || job.readers.size) return
    // Nobody looks at it any more: from now on it goes behind everything else.
    if (job.takers && job.takers === job.forLater) job.rank = RANK.ahead
    if (job.takers) return
    if (job.keep && job.size && job.total !== null && job.total - job.size < NEARLY) return
    this.fail(job, new LookupError('cancelled'))
  }

  /* ---------- the line ---------- */

  private pump(): void {
    const hosts = new Map<string, Job[]>()
    for (const job of this.jobs.values()) hosts.set(job.host, [...(hosts.get(job.host) ?? []), job])
    const awaited = !!this.options.busy?.() || [...this.jobs.values()].some((job) => job.rank < RANK.ahead && !job.done)
    if (awaited) {
      this.makeWay()
      this.calmAt = clock() + CALM_MS
    }
    const calm = clock() >= this.calmAt
    for (const [host, jobs] of hosts) this.pumpHost(host, calm ? jobs : jobs.filter((job) => job.rank < RANK.ahead || job.requests.size))
    if (this.jobs.size && !this.timer) this.timer = setInterval(() => this.watch(), WATCH_MS)
    if (!this.jobs.size && this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  /**
   * What is only kept ahead steps back, on every site: it is the person's own line that is slow. What has arrived of it
   * stays, and it goes on from there. Said by whoever asks a site for a page; pictures see to it themselves.
   */
  makeWay(): void {
    for (const job of this.jobs.values()) {
      if (job.rank < RANK.ahead || !job.requests.size || (job.total !== null && job.total - job.size < NEARLY)) continue
      for (const control of job.requests) control.abort()
      job.requests.clear()
      // Its time does not run while it stands back.
      Object.assign(job, { tries: 0, beside: 0, begun: 0 })
    }
  }

  /** A host has enough to do; `more` = 1 for a second request. */
  private full(host: string, more = 0): boolean {
    const answered = this.answers.get(host)?.turn ?? 0
    let queued = 0, open = 0
    for (const job of this.jobs.values()) if (job.host === host) {
      open += job.requests.size
      if (job.turn > answered) queued += job.requests.size
    }
    return queued >= MOST_QUEUED + more || open >= MOST_OPEN + more
  }

  private pumpHost(host: string, jobs: Job[]): void {
    const now = clock()
    const { until, gentle } = this.patience.get(host) ?? { until: 0, gentle: 0 }
    if (until > now) return
    const out = jobs.filter((job) => job.requests.size)
    const moving = out.filter((job) => now - job.heard < SILENT_MS)
    const silent = moving.length < out.length
    let shown = moving.filter((job) => job.rank === 0).length
    let others = moving.length - shown
    const waiting = jobs.filter((job) => !job.done && !job.requests.size && job.notBefore <= now).sort((a, b) => a.rank - b.rank || a.order - b.order)
    for (const job of waiting) {
      if (gentle > now && shown + others > 0) return
      if (job.rank === 0) shown++
      else {
        // While a page on screen arrives nothing else uses its line; while it is silent, one other picture at a time may.
        const together = out.some((page) => page.rank === 0) ? 1 : job.rank < RANK.cover ? TOGETHER.pages
          : job.rank < RANK.download ? TOGETHER.covers : job.rank < RANK.ahead ? TOGETHER.downloads : TOGETHER.ahead
        if (shown || others >= together || (silent && others >= CONNECTIONS) || this.full(host)) return
        others++
      }
      this.ask(job)
    }
  }

  /** Four times a second while something is on its way: who has gone quiet? */
  private watch(): void {
    const now = clock()
    const moving = new Map<string, number>()
    const newest = new Map<string, number>()
    for (const { host, requests, heard, turn } of this.jobs.values()) if (requests.size) {
      if (now - heard < SILENT_MS) moving.set(host, (moving.get(host) ?? 0) + 1)
      newest.set(host, Math.max(newest.get(host) ?? 0, turn))
    }
    for (const job of [...this.jobs.values()]) {
      if (!job.requests.size) continue
      // The line is full: a silent one may only be waiting for its turn, so its time does not run.
      if (job.rank > 0 && (moving.get(job.host) ?? 0) >= CONNECTIONS) job.heard = Math.max(job.heard, now - SILENT_MS)
      const answer = this.answers.get(job.host) ?? { turn: 0, at: 0, took: Infinity }
      const lately = Math.max(job.heard, answer.at)
      const quiet = now - (job.turn > answer.turn ? lately : job.heard)
      const over = job.rank === 0 ? quiet > ON_SCREEN_MS : now - lately > UNSEEN_MS
      if (over || now - job.begun > LONGEST_MS) this.again(job, new LookupError('timeout'), true)
      // A quick site has fallen silent altogether. These may hold all connections to it (HTTP/1.1) while others wait for one: they step back.
      else if (job.rank > 0 && answer.took < ASK_AGAIN_MS && now - lately > ONCE_MORE_MS && job.turn < newest.get(job.host)!) this.again(job, new LookupError('timeout'))
      // For one that is only kept ahead there is no hurry.
      else if (job.tries < MOST_REQUESTS && quiet > (job.rank < RANK.ahead ? Math.max(ASK_AGAIN_MS, job.beside * ONCE_MORE_MS) : (job.beside + 1) * ONCE_MORE_MS)
        && (job.rank === 0 || job.requests.size > 1 || !this.full(job.host, 1))) this.askBeside(job)
    }
    this.pump()
  }

  /** Once more beside the first request, in place of the last one that was. */
  private askBeside(job: Job): void {
    const [, last] = job.requests
    if (last) {
      job.requests.delete(last)
      last.abort()
    }
    job.beside++
    this.ask(job)
  }

  /** Send a request for a picture, or for the rest of it. */
  private ask(job: Job): void {
    const control = new AbortController()
    const turn = ++this.turns
    if (!job.requests.size) Object.assign(job, { heard: clock(), turn, beside: 0 })
    job.begun ||= clock()
    job.requests.add(control)
    job.tries++
    this.receive(job, control, turn).then(
      (read) => { if (read) void this.arrived(job) },
      (error) => {
        control.abort()
        // When one of two requests fails, the other may still bring the picture.
        if (job.requests.delete(control) && !job.requests.size) this.again(job, error)
      }
    )
  }

  /** Read one answer to its end. False: another request was faster, or nobody wants the picture any more. */
  private async receive(job: Job, control: AbortController, turn: number): Promise<boolean> {
    const from = job.size
    const asked = clock()
    const response = await this.options.open(job.url, { signal: control.signal, headers: restOf(job) })
    if (!job.requests.has(control)) return false
    this.answers.set(job.host, { turn: Math.max(turn, this.answers.get(job.host)?.turn ?? 0), at: clock(), took: clock() - asked })
    // Nothing comes after what is here, or the site counts differently: from the beginning, then.
    if (response.status === 416) {
      job.tag = null
      throw new TypeError('fetch failed')
    }
    this.judge(job, response)
    if (response.status === 206 && !isRestOf(job, response)) {
      job.tag = null
      throw new TypeError('fetch failed')
    }
    /** Where in the picture the next byte of this answer belongs. */
    let at = response.status === 206 ? Number(/^bytes (\d+)-/.exec(response.headers.get('content-range') ?? '')?.[1] ?? NaN) : 0
    if (at !== 0 && at !== from) throw new Refused('server')
    const length = Number(response.headers.get('content-length'))
    if (length > MOST_BYTES) throw new Refused('server')
    if (length > 0 && !response.headers.get('content-encoding')) job.total = at + length
    if (!from) Object.assign(job, { tag: markOf(response), parts: response.headers.get('accept-ranges') === 'bytes' })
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
    if (status === 429) throw new LookupError('rate-limited')
    if (status >= 500) throw new LookupError('down')
    if (status === 404 || status === 410) throw new Refused('not-found')
    if (!response.ok || !response.body) throw new Refused('server')
  }

  private pauseAfter = (job: Job): number => this.backoffMs * 2 ** Math.max(0, job.tries - 1)

  private add(job: Job, fresh: Uint8Array): void {
    job.chunks.push(fresh)
    job.size += fresh.length
    job.tries = job.beside = 0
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
    if (size.width * size.height > MOST_PICTURE_DOTS) throw new Refused('server')
    job.width = size.width
    if (job.listed) this.tellSize(job)
  }

  private tellSize(job: Job): void {
    const size = this.sizeOf(job)
    if (size) this.options.onSize?.({ url: job.url, ...size })
  }

  /* ---------- handing over ---------- */

  /**
   * Give someone what arrived since the last time. One who shows a far too large picture small waits for all of it: there
   * may be a smaller copy, and the window would open the whole of it again with every part.
   */
  private feed(job: Job, reader: Reader): void {
    if (!job.kind || (reader.width && (!job.sized || job.width > reader.width * 2))) return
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
    // Until it is on disk, whoever asks is given these bytes. The store refuses one whose end is missing.
    if (job.keep) job.kept = this.options.store.write(job.name, bytes)
    job.settle({ bytes, contentType: PICTURE_TYPES[job.kind] })
    this.pump()
    await job.kept
    this.jobs.delete(job.name)
    this.pump()
  }

  /** It did not come: ask once more after a pause, or give it up. */
  private again(job: Job, error: unknown, over = false): void {
    for (const control of job.requests) control.abort()
    job.requests.clear()
    const code = classifyError(error)
    // For a picture that is only kept for later no site is pressed: it is asked for again only when the line broke.
    const final = error instanceof Refused || code === 'human-check' || (job.rank >= RANK.ahead && code !== 'offline' && code !== 'timeout')
    if (final || over || job.tries >= MOST_REQUESTS || (code === 'offline' && this.options.online?.() === false)) {
      if (!final && job.listed) this.missed.add(job.name)
      this.fail(job, error)
      return
    }
    job.notBefore = clock() + this.pauseAfter(job)
    this.pump()
  }

  private fail(job: Job, error: unknown): void {
    if (this.jobs.get(job.name) === job) this.jobs.delete(job.name)
    for (const control of job.requests) control.abort()
    job.requests.clear()
    for (const reader of job.readers) reader.controller.error(error)
    job.readers.clear()
    job.settle(null, error)
    this.pump()
  }

  /* ---------- smaller copies ---------- */

  private shrinks = (kind: PictureKind | null, own: number, width: number): boolean =>
    !!this.options.shrink && width >= MADE_HERE && (kind === 'jpeg' || kind === 'png') && own > width * 2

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

/** What a site says to tell one state of a file from another. Only a proper ETag, in quotes, can be sent back to it. */
const markOf = ({ headers }: Response): string | null => headers.get('etag') ?? headers.get('last-modified')
const isProper = (tag: string): boolean => tag.startsWith('"')

/** Asks for what is still missing of a picture, from a site that can say whether it is still the same file. */
const restOf = ({ size, tag, parts }: Job): Record<string, string> =>
  (size && tag && (isProper(tag) || parts) ? { Range: `bytes=${size}-`, ...(isProper(tag) ? { 'If-Range': tag } : {}) } : {})

/** Is this the rest of the same file? A site that was given its proper mark has looked itself. */
const isRestOf = ({ tag, total }: Job, response: Response): boolean => !tag || isProper(tag)
  || (markOf(response) === tag && (total === null || response.headers.get('content-range')?.endsWith(`/${total}`) === true))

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

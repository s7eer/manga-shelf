/**
 * The next chapters of what is being read on sites are here before anybody asks for them: for a line that is slow, and for
 * one that breaks. Which ones follows from the library (shared/keep-ahead.ts); this gets them, while nobody waits for anything.
 *
 *  - They lie where everything lies that was seen on a site (picture-store.ts, page-lists.ts, novel/site-texts.ts), so a
 *    chapter that is here opens like one that was read before, with or without a connection. They only leave later than the rest,
 *    and once a chapter was read it is one of the rest.
 *  - One request at a time over all sites, a breath after each. A picture steps back while anything else is on its way
 *    (web-pictures.ts), and a site is asked for the next chapter only when nobody waits for an answer.
 *  - A silent site is left in peace (site-rests.ts), and what cannot be had is not asked for again and again (left-alone.ts).
 *
 * Everything around it is given in `AheadParts`: the tests play the sites, the drive and Windows.
 */
import { join } from 'node:path'
import { aheadPlan, type AheadChapter, type AheadState } from '../shared/keep-ahead'
import type { LookupErrorCode } from '../shared/online'
import type { SourceId } from '../shared/sources'
import type { Library } from '../shared/types'
import { LeftAlone } from './left-alone'
import { classifyError } from './lookup'
import { DEFAULT_PICTURE_BYTES } from './picture-store'
import { SiteRests, waitsFor } from './site-rests'
import { NoPicture } from './web-pictures'

const MINUTE = 60_000
/** After a chapter was opened: whoever leafs through chapters is not reading yet. */
const QUIET_MS = 5000
/** After a start the window comes first, also with what it reads from the disk. */
const FIRST_LOOK_MS = 3000
const GAP_MS = 250
const BUSY_MS = 1000
/** Whatever there is to wait for. After a clock was set back it can be months, and a timer that is too long goes off at once. */
const LONGEST_MS = 60 * MINUTE
/** How soon it is looked again whether there is a connection (a silent site may be a broken line), whether it is still a metered one, and whether there is room by now. */
const LOOK_AGAIN = { offline: 10_000, site: 10_000, metered: MINUTE, room: 10 * MINUTE } as const
/** Of all the room for pictures of sites. The rest is for what somebody looks at. */
const SHARE = 0.5
/** What a chapter takes, until one of them is here: the middle of twelve real ones. */
const USUAL_BYTES = 20_000_000
/** Pages of a chapter that its site does not have; with more of them it is no chapter any more. */
const MOST_LOST = 3
/** So many pictures in a row came and were not here afterwards: they are damaged at their site, or the drive takes nothing. */
const MOST_UNKEPT = 3

/** One chapter to have ready. */
export interface WantedChapter extends AheadChapter {
  sourceId: SourceId
}

/** The pictures of a chapter, as its site names them; those in its text for a novel (`text`). */
export type AheadAnswer = { ok: true; images: string[]; text?: true } | { ok: false; error: LookupErrorCode }

export interface AheadParts {
  /** How many chapters somebody wants: 0 = none. */
  count(): number
  /** The pictures of a chapter as far as that is known here; null when its site has to be asked. */
  known(chapter: WantedChapter): Promise<string[] | null>
  ask(chapter: WantedChapter): Promise<AheadAnswer>
  /** Somebody saved it on purpose. */
  isSaved(chapter: WantedChapter): Promise<boolean>
  /** Bytes of each picture that is here, null for the others. */
  sizes(images: string[]): Promise<(number | null)[]>
  /** Get a picture of a chapter onto the disk, after everything else and while nobody waits for a site. */
  fetch(chapter: WantedChapter, image: string, signal: AbortSignal): Promise<void>
  /** From now on these leave last, the most important first. */
  hold(images: string[], chapters: string[]): Promise<void>
  /** Bytes that may be kept of all pictures of sites. */
  room(): Promise<number>
  /** Somebody waits for an answer of a site. */
  busy(): boolean
  online(): boolean
  isMetered(): Promise<boolean>
  changed(state: AheadState): void
}

export interface KeepAheadOptions {
  /** userData. */
  directory: string
  quietMs?: number
  /** After a start nothing is asked for before this. */
  firstMs?: number
  gapMs?: number
  /** The first rest of a silent site. */
  restMs?: number
}

interface Kept extends WantedChapter {
  /** Compared with the disk since the plan was made. */
  looked: boolean
  saved: boolean
  images: string[] | null
  sizes: (number | null)[]
  /** Pictures its site does not have. */
  lost: Set<string>
}

type Reading = Pick<Library, 'series' | 'progress' | 'read' | 'followed'>

/** Milliseconds that only go forward: the clock of a PC can be set back. */
const clock = (): number => performance.now()

const bytesOf = ({ sizes }: Kept): number => sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0)
/** What is still to be fetched of a chapter. What comes before the page that is open was seen. */
const missingOf = ({ images, sizes, from = 1, lost }: Kept): string[] => (images ?? []).filter((url, index) => index >= from - 1 && (sizes[index] ?? null) === null && !lost.has(url))
/** Everything of it is here. */
const isWhole = ({ images, sizes, text }: Kept): boolean => !!images && (images.length > 0 || !!text) && images.every((_, index) => (sizes[index] ?? null) !== null)
/** It can be read from beginning to end without its site: a novel is its text, though a picture in it may be missing. */
const isReady = (kept: Kept): boolean => (kept.text ? kept.images !== null : isWhole(kept))

export class KeepAhead {
  private readonly quietMs: number
  private readonly firstMs: number
  private readonly gapMs: number
  private readonly rests: SiteRests
  /** Chapters and sites that are not to be asked for now. */
  private readonly left: LeftAlone
  private library: Reading | null = null
  private plan: Kept[] = []
  /** The chapters of the plan, to see that it is another one; null before the first. */
  private planned: string | null = null
  /** Those there is room for. */
  private fits: Kept[] = []
  /** Some have no room because the drive is nearly full. That many works use up what may be kept is no trouble. */
  private full = false
  private quietUntil: number
  private timer: NodeJS.Timeout | undefined
  private turning = false
  private again = false
  private stopped = false
  private fetching: { chapter: Kept; control: AbortController } | null = null
  private looking: Promise<void> | null = null
  private limit = 0
  private limitAt = Number.NEGATIVE_INFINITY
  private unkept = 0
  private waits: AheadState['waits']
  private held: string | null = null
  private said: string | null = null

  constructor(private readonly parts: AheadParts, options: KeepAheadOptions) {
    this.left = new LeftAlone(join(options.directory, 'keep-ahead.json'))
    this.quietMs = options.quietMs ?? QUIET_MS
    this.firstMs = options.firstMs ?? this.quietMs
    this.gapMs = options.gapMs ?? GAP_MS
    this.rests = new SiteRests(() => this.soon(0), options.restMs)
    this.quietUntil = clock() + this.firstMs
  }

  restsFor(site: SourceId): boolean {
    return !!this.rests.why(site) || this.left.has(site) || this.fetching?.chapter.sourceId === site
  }

  /* ---------- what the app says ---------- */

  /** The library was opened or changed. */
  follow({ series, progress, read, followed }: Reading): void {
    // Works in folders can be most of a large library, and nothing is fetched for them.
    const library = this.library = { series: series.filter(({ web }) => web), progress, read, followed }
    if (this.stopped) return
    const wanted = aheadPlan(library, { count: this.parts.count(), since: this.left.since, now: Date.now() })
      .flatMap(({ sourceId, chapters }) => chapters.map((chapter): WantedChapter => ({ ...chapter, sourceId })))
    const planned = wanted.map(({ url }) => url).join('\n')
    const known = new Map(this.plan.map((kept) => [kept.url, kept]))
    if (planned === this.planned) {
      // A page was turned.
      for (const { url, from } of wanted) { const kept = known.get(url); if (kept) kept.from = from }
      return
    }
    const first = this.planned === null
    this.planned = planned
    this.plan = wanted.map((chapter) => Object.assign(known.get(chapter.url) ?? { saved: false, images: null, sizes: [], lost: new Set<string>() }, { from: undefined, ...chapter, looked: false }))
    this.unkept = 0
    if (this.fetching && !this.plan.includes(this.fetching.chapter)) this.fetching.control.abort()
    if (!first) this.quietUntil = Math.max(this.quietUntil, clock() + this.quietMs)
    this.soon(first ? Math.min(FIRST_LOOK_MS, this.firstMs) : 0)
  }

  /** Somebody chose how many chapters are to be ready. */
  chosen(): void {
    if (this.library) this.follow(this.library)
  }

  /** All pictures of sites were cleared: nothing comes back before somebody reads on. */
  forget(): void {
    this.fetching?.control.abort()
    this.plan = this.fits = []
    this.soon(0)
  }

  /** What is here now. The disk is looked at anew (a chapter may have been saved, or deleted), no site is asked. */
  async state(): Promise<AheadState> {
    for (const kept of this.plan) kept.looked = false
    await this.look()
    return this.current()
  }

  quit(): void {
    this.stopped = true
    clearTimeout(this.timer)
    this.rests.stop()
    this.fetching?.control.abort()
  }

  /* ---------- one step after the other ---------- */

  private soon(ms: number): void {
    if (this.stopped) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.turn(), Math.min(ms, LONGEST_MS))
    this.timer.unref?.()
  }

  private async turn(): Promise<void> {
    if (this.turning) { this.again = true; return }
    this.turning = true
    let next: number | null = MINUTE
    try {
      next = await this.step()
    } catch (error) {
      console.error('The next chapters could not be looked after', error)
    } finally {
      this.turning = false
    }
    if (this.again) next = 0
    this.again = false
    if (next !== null) this.soon(next)
  }

  /** See what is here, and get one thing that is not. Answers when to go on; null when there is nothing to do until somebody reads on. */
  private async step(): Promise<number | null> {
    await this.look()
    const wanting = this.fits.filter((kept) => !kept.saved && (kept.images === null || missingOf(kept).length > 0))
    const lacking = wanting.filter(({ url, sourceId }) => !this.left.has(url, sourceId))
    const quiet = this.quietUntil - clock()
    if (lacking.length && quiet > 0) return this.wait(undefined, quiet)
    if (lacking.length && !this.parts.online()) return this.wait('offline', LOOK_AGAIN.offline)
    // The line was the trouble: the sites need not be waited for any longer.
    if (this.waits === 'offline') for (const { sourceId } of lacking) if (this.rests.why(sourceId) === 'answer') this.rests.end(sourceId)
    const next = this.rests.next(lacking)
    if (!next && lacking.length) return this.wait('site', LOOK_AGAIN.site)
    if (!next) return this.full ? this.wait('room', LOOK_AGAIN.room) : this.wait(undefined, this.left.wait(wanting.flatMap(({ url, sourceId }) => [url, sourceId])))
    // Downloaded since the last look: it lies in its folder now.
    if ((next.saved = await this.parts.isSaved(next))) return 0
    if (await this.parts.isMetered()) return this.wait('metered', LOOK_AGAIN.metered)
    // Pictures see to it themselves (web-pictures.ts).
    if (next.images === null && this.parts.busy()) return BUSY_MS
    this.wait(undefined, null)
    await (next.images === null ? this.askFor(next) : this.fetchOne(next))
    if (isReady(next)) this.tell()
    return this.gapMs
  }

  private wait(waits: AheadState['waits'], ms: number | null): number | null {
    this.waits = waits
    this.tell()
    return ms
  }

  private async askFor(kept: Kept): Promise<void> {
    const answer = await this.parts.ask(kept)
    if (!answer.ok) return this.trouble(kept, answer.error)
    if (!answer.images.length && !answer.text) return this.left.leave(kept.url, 'server')
    this.rests.answered(kept.sourceId)
    this.left.forget(kept.url)
    if (answer.text) kept.text = true
    kept.images = answer.images
    kept.sizes = await this.parts.sizes(answer.images)
  }

  private async fetchOne(kept: Kept): Promise<void> {
    const [url] = missingOf(kept)
    const control = new AbortController()
    this.fetching = { chapter: kept, control }
    try {
      await this.parts.fetch(kept, url, control.signal)
      this.rests.answered(kept.sourceId)
      const [size] = await this.parts.sizes([url])
      kept.sizes[kept.images!.indexOf(url)] = size
      this.unkept = size === null ? this.unkept + 1 : 0
      if (size === null) kept.lost.add(url)
      if (this.unkept < MOST_UNKEPT) return
      // Nothing is fetched for ever that does not stay.
      this.unkept = 0
      this.left.leave(kept.sourceId, 'server')
    } catch (error) {
      if (!(await this.hasNewList(kept))) this.trouble(kept, error instanceof NoPicture ? 'rate-limited' : classifyError(error), url)
    } finally {
      this.fetching = null
    }
  }

  /** Its site was asked anew because an address had stopped working, and the chapter has other pages now. */
  private async hasNewList(kept: Kept): Promise<boolean> {
    const images = await this.parts.known(kept)
    if (!images || images.join() === kept.images!.join()) return false
    Object.assign(kept, { images, sizes: await this.parts.sizes(images) })
    return true
  }

  /** It did not come. The site is left in peace, or the picture, or the chapter. */
  private trouble(kept: Kept, code: LookupErrorCode, picture?: string): void {
    if (code === 'cancelled') return
    const why = waitsFor(code)
    if (why && this.rests.mayWait(kept, why)) this.rests.begin(kept.sourceId, why)
    else if (code === 'human-check') this.left.leave(kept.sourceId, code)
    else if (picture && !why && kept.lost.size < MOST_LOST) kept.lost.add(picture)
    else this.left.leave(kept.url, code)
  }

  /* ---------- what is here, and what may stay ---------- */

  /** Compare the plan with the disk, and say what stays there. No site is asked. */
  private async look(): Promise<void> {
    // It may have become another plan meanwhile.
    do await (this.looking ??= this.lookAtAll().finally(() => { this.looking = null }))
    while (this.plan.some((kept) => !kept.looked))
  }

  private async lookAtAll(): Promise<void> {
    // Before the library is open nobody can say what may leave.
    if (this.planned === null) return
    for (const kept of this.plan) {
      if (kept.looked && (!kept.images || isWhole(kept))) continue
      if (!kept.looked) {
        kept.saved = await this.parts.isSaved(kept)
        if (!kept.saved) kept.images ??= await this.parts.known(kept)
        kept.looked = true
      }
      if (kept.images) kept.sizes = await this.parts.sizes(kept.images)
    }
    if (this.plan.length && clock() - this.limitAt > MINUTE) {
      this.limit = await this.parts.room() * SHARE
      this.limitAt = clock()
    }
    // Without knowing what is here of all of them, nobody can say what may leave.
    if (this.plan.some((kept) => !kept.looked)) return
    this.fit()
    await this.hold()
  }

  /** Which chapters there is room for: the nearest ones of the work that was read last come first. */
  private fit(): void {
    const whole = this.plan.filter((kept) => !kept.saved && !kept.text && isWhole(kept))
    const usual = whole.length ? whole.reduce((sum, kept) => sum + bytesOf(kept), 0) / whole.length : USUAL_BYTES
    const weightOf = (kept: Kept): number => {
      const here = kept.sizes.filter((size) => size !== null).length
      if (isWhole(kept)) return bytesOf(kept)
      return here ? (bytesOf(kept) / here) * kept.images!.length : kept.text ? 0 : usual
    }
    let left = this.limit
    const past = this.plan.findIndex((kept) => (left -= kept.saved ? 0 : weightOf(kept)) <= 0)
    this.full = past >= 0 && this.limit < DEFAULT_PICTURE_BYTES * SHARE
    this.fits = past >= 0 ? this.plan.slice(0, past) : this.plan
  }

  private async hold(): Promise<void> {
    const own = this.fits.filter((kept) => !kept.saved)
    const chapters = own.map(({ url }) => url), pictures = own.flatMap(({ images }) => images ?? [])
    const held = [...chapters, ...pictures].join('\n')
    if (held === this.held) return
    this.held = held
    await this.parts.hold(pictures, chapters)
  }

  private current(): AheadState {
    const ready = this.fits.filter((kept) => !kept.saved && isReady(kept))
    return { ready: ready.map(({ url }) => url), bytes: ready.reduce((sum, kept) => sum + bytesOf(kept), 0), ...(this.waits ? { waits: this.waits } : {}) }
  }

  private tell(): void {
    const state = this.current()
    // Every single page is no news.
    const said = JSON.stringify([state.ready, state.waits])
    if (said === this.said) return
    this.said = said
    this.parts.changed(state)
  }
}

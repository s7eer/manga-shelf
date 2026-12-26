import { nextUp, partRead, type Work } from './next-up'
import { inReadingOrder } from './scan-rules'
import type { Progress, Spot } from './types'
import { chapterPageCount } from './variants'

/**
 * Where somebody is in a work while a reader is open. Reading moves the place, looking does not:
 *
 *  - Turning, scrolling, and going on into the next chapter from the last pages of one is reading: the place follows at once.
 *  - Everything else is a look: another chapter from a list, the chapter before, a bookmark, or far away in a long file.
 *    The place stays where it is, and the way back leads there.
 *  - After a minute of reading there in one go it is reading, and the place goes along. The one that was left is kept
 *    beside it: where somebody really is, while they read something again or have skipped ahead, and the other way round.
 *
 * Pure: it is told what is on the screen and when, and says what the library keeps (`kept`) and where the way back
 * leads (`offer`). The three readers share it through reader/useWhereabouts.ts.
 */

/** How a chapter goes by: turned page by page, pages scrolled downwards, one strip, or text. */
export type Manner = 'turned' | 'scrolled' | 'strip' | 'text'

/** So long somebody has to read in one go before a look is reading. A window of text alone takes a minute. */
const READ_MS: Record<Manner, number> = { turned: 60_000, scrolled: 60_000, strip: 60_000, text: 120_000 }
/** What one window counts at most, however long it stays open: somebody may have gone away. */
const LONGEST_MS: Record<Manner, number> = { turned: 30_000, scrolled: 30_000, strip: 15_000, text: 90_000 }
/** A window that goes by faster than this is not read. */
const QUICKEST_MS: Record<Manner, number> = { turned: 1_500, scrolled: 1_000, strip: 500, text: 10_000 }
/** So many windows may go by quickly all the same, before the time begins anew. */
const LEEWAY = 2

/** Pages this near to each other are the same place, and so are parts of a strip or a text. */
const NEAR_PAGES = 4
const NEAR_PART = 0.05
/** Further apart than this in one file, somebody is somewhere else: a whole volume can be one file. */
const FAR_PAGES = 40

export interface Reading {
  work: Work
  /** Chapters that were read to their end. */
  read: ReadonlySet<string>
}

/** What a place is to whoever has read there. */
type Kind =
  /** Nobody has read there yet, the chapter was only opened. */
  | 'opened'
  /** Where they really are. */
  | 'main'
  /** Something they read beside that: from an older chapter on once more, or after skipping some. */
  | 'aside'
  /** The same, but no more of it than a part of one chapter. */
  | 'brief'

interface Held {
  spot: Spot
  kind: Kind
}

export class Whereabouts {
  /** The place: where somebody read last. */
  private home: Held | null = null
  /** The other place where they have read. One of the two is the main one. */
  private other: Held | null = null
  /** The place is at the end of its chapter because somebody jumped there: nothing leads back to that. */
  private skipped = false
  /** What is on the screen. */
  private here: Spot | null = null
  /** It is not the place somebody left: a jump away inside its chapter or over its end, where the place goes along, or somewhere else. */
  private look: 'near' | 'far' | null = null
  /** The next page that is shown was gone to, and not read on to; `to` is the chapter that was asked for. */
  private jumped: { to?: string } | null = null
  private closed = false
  /** What was read in one go: its time, and how many windows went by. */
  private ms = 0
  private windows = 0
  private last = 0
  private order: { of: Work['chapters']; at: ReadonlyMap<string, number> } | null = null

  constructor(before: Progress | undefined, private readonly now: () => Reading, public manner: Manner) {
    if (!before) return
    const spot = spotOf(before)
    const other = before.other && spotOf(before.other)
    // What lies further on is the main one. What lies behind is that when chapters were skipped on the way from there.
    const isMain = !!other && (this.isAfter(other, spot) || this.leavesOut(other, spot))
    this.home = { spot, kind: before.glance ? 'opened' : !isMain ? 'main' : other.chapterKey === spot.chapterKey ? 'brief' : 'aside' }
    this.other = other ? { spot: other, kind: isMain ? 'main' : 'aside' } : null
  }

  /* ---------- what the reader tells ---------- */

  /** Somebody goes somewhere else: to a chapter, or without one to another part of this one. */
  jump(to?: string): void {
    this.jumped = { to }
  }

  /** The last page is still known, but no chapter is on the screen. */
  failed(chapterKey: string): void {
    if (this.jumped?.to !== chapterKey) return
    this.jumped = null
    this.closed = true
  }

  /** This is on the screen. */
  at(spot: Spot, time: number): void {
    const from = this.here
    // The drive may have come back by itself.
    if (this.closed && !this.jumped) this.jump(spot.chapterKey)
    this.closed = false
    // Drawn anew, or its chapter was looked into once more.
    if (from && !this.jumped && isSamePlace(from, spot)) return
    this.here = spot
    // The chapter that was asked for is still on its way: this is the one before it.
    const waiting = !!this.jumped?.to && this.jumped.to !== spot.chapterKey && from?.chapterKey === spot.chapterKey
    if (!from || (this.jumped && !waiting)) {
      const looked = this.look === 'far'
      this.jumped = null
      this.arrived(spot, from)
      // With N from chapter to chapter is one go.
      if (!looked || this.look !== 'far' || this.rank(spot) !== this.rank(from!) + 1) this.begin(time)
      return
    }
    if (this.manner === 'turned') {
      if (this.isAfter(spot, from)) this.count(1, time)
      else this.last = time
    }
    this.wentOn(from, spot, time)
  }

  /** So many windows went by, downwards. */
  scrolled(windows: number, time: number): void {
    if (!this.here) return
    if (windows <= 0) { this.last = time; return }
    this.count(windows, time)
    if (!this.enough()) return
    if (this.look) this.settle()
    else this.stayed()
  }

  /** The end of this chapter was reached: whoever was in it has finished it, however they got there. It may be said more than once. */
  finished(chapterKey: string): void {
    const { here, other } = this
    if (!this.home || here?.chapterKey !== chapterKey) return
    // Through the chapter after the one whose last pages were left out.
    if (this.look === 'near' && this.home.spot.chapterKey !== chapterKey) this.goOn(here, this.home)
    const { home } = this
    if (home.spot.chapterKey !== chapterKey) return
    if (home.kind === 'opened') home.kind = 'main'
    if (!this.look) return
    // Jumped to its end: until reading goes on, the page before that is still the way back.
    this.stay(here, home.kind)
    this.skipped = true
    if (!other || other.spot.chapterKey === chapterKey) this.other = home
  }

  /* ---------- what follows from it ---------- */

  /** Whoever drags the slider to page 15 means it, and so does whoever leaves out the last pages: the place goes along. */
  private get place(): Spot | undefined { return this.look === 'near' ? this.here! : this.home?.spot }

  /** What the library keeps; null before anything was shown. */
  get kept(): Omit<Progress, 'updatedAt'> | null {
    const { home, place, other } = this
    if (!home || !place) return null
    // Jumped back in its chapter: the page they came from lies further on, and is no less worth keeping.
    const beside = other?.kind !== 'main' && this.isAfter(home.spot, place) ? { ...home, kind: 'main' as const } : other
    return { ...spotOf(place), ...(home.kind === 'opened' ? { glance: true as const } : {}), ...(beside && this.isKept(beside, place) ? { other: spotOf(beside.spot) } : {}) }
  }

  /** The place stays where it is, somewhere else than what is on the screen: there is nothing to write down. */
  get isLooking(): boolean { return this.look === 'far' }

  /** Where the way back leads, when there is one. */
  get offer(): Spot | null {
    const { here, home, place } = this
    if (!home || !place || home.kind === 'opened') return null
    const going = this.jumped?.to
    if (this.closed && !going) return this.rank(place) < 0 ? null : place
    if (going && going !== here?.chapterKey) {
      // On the way to a chapter, which may not open at all.
      return this.rank(place) < 0 || going === place.chapterKey || this.isDoneWith(place, { ...place, chapterKey: going }) ? null : place
    }
    const to = (this.look ? home : this.other)?.spot
    if (!to || !here || this.isNear(to, here) || this.rank(to) < 0) return null
    // The last page of the chapter before the one that was just begun: the next turn is the way back.
    return this.look === 'far' && this.isOver(here, to) ? null : to
  }

  /** Where a chapter opens that is chosen without a page: where reading stopped in it, if the way back leads there. Null = at its beginning. */
  openAt(chapterKey: string): Spot | null {
    // Only a chapter still on screen can be chosen again to start at its beginning.
    const here = this.here?.chapterKey
    if (this.home?.kind === 'opened' || (!this.closed && here === chapterKey && (!this.jumped?.to || this.jumped.to === here))) return null
    const spot = [this.here, this.home?.spot, this.other?.spot].find((one) => one?.chapterKey === chapterKey)
    return spot && this.goesOnInside(spot) ? spot : null
  }

  /* ---------- where it is ---------- */

  /** Gone to, from a list or with the slider. `from` is null when the reader has just opened there. */
  private arrived(spot: Spot, from: Spot | null): void {
    if (from) this.catchUp(from, spot)
    const { home, other } = this
    if (!home) this.stay(spot, 'opened')
    // Come back to it is reason enough to keep it.
    else if (this.isNear(spot, home.spot)) this.stay(spot, !from && home.kind === 'opened' ? 'main' : home.kind)
    // Nobody has read there, or it is nowhere any more.
    else if (home.kind === 'opened' || this.rank(home.spot) < 0) this.stay(spot, home.kind)
    else if (this.isDoneWith(home.spot, spot)) this.goOn(spot, home)
    else if (other && (this.isNear(spot, other.spot) || this.isNext(spot, other.spot))) this.change(spot, home, other)
    else this.lookAt(spot, home.spot)
  }

  /** The place has gone along to `from`. The next jump begins there when that is another chapter, when it was read on, and at the end of the chapter. */
  private catchUp(from: Spot, spot: Spot): void {
    const home = this.home!
    if (this.look !== 'near' || this.isNear(spot, home.spot) || this.isNear(spot, from)) return
    if (from.chapterKey !== home.spot.chapterKey || this.windows > LEEWAY || this.isNext(spot, from)) this.goOn(from, home)
  }

  /** Turned or scrolled to. */
  private wentOn(from: Spot, spot: Spot, time: number): void {
    const { other } = this
    const home = this.home!
    if (!this.look) {
      if (this.rank(spot) < this.rank(home.spot)) {
        // Back over the first page into the chapter before.
        this.look = 'far'
        this.begin(time)
      } else {
        this.goOn(spot, home)
        if (this.enough()) this.stayed()
      }
    } else if (this.isNear(spot, home.spot) || (this.rank(spot) > this.rank(from) && (this.look === 'near' || from.chapterKey === home.spot.chapterKey))) this.goOn(spot, home)
    else if (other && this.isNear(spot, other.spot)) this.change(spot, home, other)
    else {
      // A look that began somewhere else stays one, also when it leads into the chapter where the place is.
      if (this.look !== 'far') this.lookAt(spot, home.spot)
      if (this.enough()) this.settle()
    }
  }

  private lookAt(spot: Spot, home: Spot): void {
    this.look = this.isFar(spot, home) ? 'far' : 'near'
  }

  private stay(spot: Spot, kind: Kind): void {
    this.home = { spot, kind }
    this.look = null
    this.skipped = false
  }

  /** Reading goes on here. */
  private goOn(spot: Spot, home: Held): void {
    const { other } = this
    const isOnward = this.rank(spot) > this.rank(home.spot)
    this.stay(spot, isOnward && home.kind === 'brief' ? 'aside' : home.kind)
    if (!other) return
    const isReached = this.isNear(spot, other.spot) || (this.isAfter(other.spot, home.spot) && this.isAfter(spot, other.spot))
    // Whoever goes on into the next chapter does not look back any more, and from the main place not ahead either.
    if (isReached || (isOnward && (other.kind !== 'main' || this.isAfter(spot, other.spot)))) this.forget()
  }

  /** At the other place, or on from there: now the way leads to the one that was left. */
  private change(spot: Spot, home: Held, other: Held): void {
    this.other = this.skipped || this.isNear(home.spot, spot) ? null : home
    this.stay(spot, other.kind)
  }

  /** A minute was read where the place is. */
  private stayed(): void {
    const { home, other } = this
    if (home?.kind === 'opened') home.kind = 'main'
    // Somebody has come back from it, and did not mean to go there again.
    if (other?.kind === 'brief') this.other = null
  }

  /** The look has become reading. */
  private settle(): void {
    const home = this.home!
    const spot = this.here!
    // Skipped inside the chapter or over its end, or nobody had read where the place was.
    if (home.kind === 'opened' || (!this.isFar(spot, home.spot) && this.isAfter(spot, home.spot))) { this.goOn(spot, home); this.stayed(); return }
    if (this.other?.kind !== 'main') this.other = home
    this.stay(spot, 'brief')
    const { other } = this
    // Come to the main place after all, or on from there.
    if (this.isNear(other.spot, spot) || (!this.isFar(spot, other.spot) && this.isAfter(spot, other.spot))) this.forget()
  }

  /** Only one place is left, and that is the main one. */
  private forget(): void {
    this.other = null
    if (this.home!.kind !== 'opened') this.home!.kind = 'main'
  }

  /** Is this other place kept with the library? One that somebody only skipped to is not, once they are back. */
  private isKept({ spot, kind }: Held, place: Spot): boolean {
    if (this.isNear(spot, place)) return false
    const isAhead = this.isAfter(spot, place)
    return kind === 'main' ? isAhead || this.isFar(place, spot) : kind === 'aside' && !isAhead && this.isFar(place, spot)
  }

  /* ---------- reading in one go ---------- */

  private begin(time: number): void {
    this.ms = 0
    this.windows = 0
    this.last = time
  }

  private count(windows: number, time: number): void {
    this.ms += Math.min(LONGEST_MS[this.manner], Math.max(0, time - this.last))
    this.windows += windows
    this.last = time
    if (this.windows > this.ms / QUICKEST_MS[this.manner] + LEEWAY) this.begin(time)
  }

  private enough = (): boolean => this.ms >= READ_MS[this.manner]

  /* ---------- places compared ---------- */

  /** Where a chapter comes in the work, also one whose file is gone; -1 when the work never had it. */
  private rank({ chapterKey }: Spot): number {
    const { work } = this.now()
    if (this.order?.of !== work.chapters) {
      const all = work.away?.length ? inReadingOrder([...work.chapters, ...work.away], work.title) : work.chapters
      this.order = { of: work.chapters, at: new Map(all.map(({ key }, index) => [key, index])) }
    }
    return this.order.at.get(chapterKey) ?? -1
  }

  private get byPages(): boolean { return this.manner === 'turned' || this.manner === 'scrolled' }

  private pagesOf({ chapterKey, variant }: Spot): number | undefined {
    const chapter = this.now().work.chapters.find(({ key }) => key === chapterKey)
    return chapter && chapterPageCount(chapter, variant)
  }

  /** How much of its chapter lies before it; without the number of pages only its page counts. */
  private part(spot: Spot): number {
    const pages = this.pagesOf(spot)
    return pages ? partRead(this.manner === 'strip' ? { page: spot.page, share: spot.share ?? 0 } : spot, pages) : spot.page
  }

  private isNear(a: Spot, b: Spot): boolean {
    if (a.chapterKey !== b.chapterKey) return false
    return this.byPages ? Math.abs(a.page - b.page) <= NEAR_PAGES : Math.abs(this.part(a) - this.part(b)) <= NEAR_PART
  }

  /** Whoever goes there from `place` is somewhere else. From the last pages of a chapter the next one is no further than a page of its own. */
  private isFar = (spot: Spot, place: Spot): boolean =>
    spot.chapterKey === place.chapterKey ? this.byPages && Math.abs(spot.page - place.page) > FAR_PAGES : !this.isNext(spot, place)

  private isAfter(a: Spot, b: Spot): boolean {
    if (a.chapterKey !== b.chapterKey) return this.rank(a) > this.rank(b)
    return a.page !== b.page ? a.page > b.page : (a.share ?? 0) > (b.share ?? 0)
  }

  /** On the way from `a` to `b` something was left out: not every chapter there was read. */
  private leavesOut(a: Spot, b: Spot): boolean {
    const { work, read } = this.now()
    const [from, to] = [this.rank(a), this.rank(b)]
    return from >= 0 && work.chapters.some(({ key }) => { const at = this.order!.at.get(key)!; return at >= from && at < to && !read.has(key) })
  }

  /** Not more than so many pages before its end, or in the last tenth of a strip or a text. */
  private isAtItsEnd(spot: Spot, left = 1): boolean {
    const pages = this.pagesOf(spot)
    return !!pages && (this.byPages ? spot.page >= pages - left : this.part(spot) >= 1 - 2 * NEAR_PART)
  }

  /** The chapter of `spot` is the one to go on with after `place`: nothing unread is left behind there, or only the last pages, which often say who made it. */
  private isNext(spot: Spot, place: Spot): boolean {
    const { work, read } = this.now()
    if (this.rank(spot) === this.rank(place) + 1) return read.has(place.chapterKey) || this.isAtItsEnd(place, NEAR_PAGES)
    // Chapters whose files are gone are passed over.
    const next = nextUp(work, { ...place, updatedAt: 0 }, read)
    return next?.step === 'next' && next.chapter.key === spot.chapterKey
  }

  /** `spot` is simply the next chapter, and nothing leads back to `place`. */
  private isDoneWith = (place: Spot, spot: Spot): boolean => this.isNext(spot, place) && !this.goesOnInside(place)

  /** In the middle of its chapter, so that reading goes on there and not in the next one. */
  private goesOnInside(spot: Spot): boolean {
    const { work, read } = this.now()
    const next = nextUp(work, { ...spot, updatedAt: 0 }, read)
    return next?.step === 'resume' && next.chapter.key === spot.chapterKey
  }

  /** The end of the chapter before `to`, and `to` is at the beginning of its own. */
  private isOver = (here: Spot, to: Spot): boolean =>
    this.rank(here) === this.rank(to) - 1 && this.isAtItsEnd(here) && (this.byPages ? to.page <= NEAR_PAGES : this.part(to) <= NEAR_PART)
}

/** Only what is a place, in one order: two of them can be compared as text. */
export const spotOf = ({ chapterKey, page, share, variant }: Spot): Spot => ({ chapterKey, page, ...(share ? { share } : {}), variant })

/** Nothing to write down: the library knows it already. */
export const isSamePlace = (a: Omit<Progress, 'updatedAt'>, b: Omit<Progress, 'updatedAt'>): boolean =>
  !!a.glance === !!b.glance && JSON.stringify([spotOf(a), a.other && spotOf(a.other)]) === JSON.stringify([spotOf(b), b.other && spotOf(b.other)])

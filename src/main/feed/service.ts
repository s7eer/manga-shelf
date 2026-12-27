/**
 * The page of all sites. It answers with what is here at once and asks the sites meanwhile, all of them side by side: one
 * that is slow or silent holds up no other, and keeps what it gave before. What was given to the window stays in its order
 * while somebody scrolls on; the page is only put in order anew when the sites have answered and nobody has scrolled yet,
 * when it is opened again later, or when somebody asks for it. No Electron here.
 */
import type { Feed, FeedAsk, FeedSite, FeedWork } from '../../shared/feed'
import type { LookupErrorCode, LookupResult } from '../../shared/online'
import { hasNovels, type SourceId, type SourceInfo, type SourceListing } from '../../shared/sources'
import type { Library } from '../../shared/types'
import { arrange, judge, shownAs, type Judged, type Shown } from './arrange'
import { LearnedWorks, type KnownWorks } from './known-works'
import { Learner, type LearnOptions } from './learn'
import { nobody, ownOf, type Own } from './own'
import { emptyList, MOST_KEPT, reachOf, withFirstPage, withMostRead, withNextPage, worksOf, type Listed, type SiteList } from './site-lists'
import type { FeedStore, StoredFeed } from './store'
import { joinWorks, reader, type Entry } from './works'

/** What the page needs of the sites (sources/service.ts). */
export interface FeedSites {
  list(): SourceInfo[]
  browse(sourceId: string, page: number, only?: 'novel'): Promise<LookupResult<SourceListing>>
  /** Asks the site once a day, and answers from what it knows for the rest of it. */
  mostRead(sourceId: string): Promise<LookupResult<SourceListing>>
}

export interface FeedOptions extends Pick<LearnOptions, 'aniList' | 'asker' | 'allowed'> {
  sites: FeedSites
  store: Pick<FeedStore, 'load' | 'changed' | 'close'>
  /** The table of known works that somebody has. Null = they have none, and AniList is asked by name instead. */
  table: () => Promise<KnownWorks | null>
  /** Covers of these works are about to be shown, before their sites were asked in this run. */
  noteCovers?: (works: readonly Listed[]) => void
  /** Something came: the window asks again. */
  tell: () => void
  now?: () => number
}

const MINUTE = 60_000
/** The first page of a site is read again after this long. */
const AS_NEW_MS = 10 * MINUTE
/** A site that did not answer is left alone for this long, longer when it asked for a pause, and longest when it turns programs away. */
const REST_MS = 2 * MINUTE
const PAUSE_MS = 15 * MINUTE
const SHUT_MS = 60 * MINUTE
/** The sites have answered when all of them have, or when none has for this long, and at the latest after the second. */
const QUIET_MS = 2500
const LONGEST_MS = 12_000
/** With nothing here yet, the page waits this long for half of the sites. */
const HOLD_MS = 2000
/** The window hears of what came a little later, and of the kind of a work that nobody knew later still. */
const TELL_MS = 300
const TELL_LATER_MS = 10_000
/** A page that nobody looked at for this long is put in order anew. */
const KEEP_ORDER_MS = 10 * MINUTE
const MOST_VIEWS = 12
/** Works that are ready beyond the ones that are shown. */
const AHEAD = 30
/** So many pages in a row without a work that fits, and there are no more. */
const DRY = 2
/** Somebody looks at the page when it was asked for within this time. */
const LOOKING_MS = MINUTE
/** With fewer than this many of its works known, the page does not put the unknown ones behind them. */
const MANY_KNOWN = 2 / 3

const SHUT = new Set<LookupErrorCode>(['human-check', 'refused'])

/** A list of a site: all of its works, or its novels alone where it has both. */
interface Shelf { site: SourceInfo; key: string; only?: 'novel' }
/** `asking`: the page that is on the way, 0 for none. `rests`: so long it is left alone after it failed. */
interface ShelfState { asking: number; failedAt: number; rests: number; trouble: FeedSite['trouble'] }
interface View {
  /** The works that were given, in their order, each with the time it was given with: it stays under its day. */
  given: Map<string, number>
  /** As many were asked for at first: more means that somebody scrolls. */
  first: number
  /** The count for which further pages were asked last. */
  reached: number
  order: number
  usedAt: number
  /** The sites that were asked for a further page, and how many works there were before. */
  step: { shelves: Shelf[]; total: number } | null
  dry: number
}

/** `said`: works as the window was given them, by their numbers. */
interface Arranged { works: readonly Judged[]; key: string; own: Own; at: number; all: readonly Shown[]; byId: ReadonlyMap<string, Shown>; said: Map<string, { time: number; work: FeedWork }> }

const EVERYTHING: FeedAsk = { order: 'popular', kind: null, language: null, sites: null }

/** The first page is the newest works, and the ones after it a catalog in another order: it says nothing about time. On some sites the first page is that already. */
const isOnlyFirstNew = ({ undated, newestApart }: SourceInfo): boolean => !!undated || !!newestApart

export class FeedService {
  private readonly now: () => number
  private readonly shelves = new Map<string, ShelfState>()
  private readonly views = new Map<string, View>()
  private opened: Promise<void> | null = null
  private stored: StoredFeed | null = null
  private read: ((item: Listed) => Entry) | null = null
  private learner: Learner | null = null
  /** Counts what came: works are joined and judged anew only then. */
  private version = 0
  private works: { version: number; list: Judged[] } | null = null
  private inOrder: Arranged | null = null
  private infos = new Map<SourceId, SourceInfo>()
  private own: { library: Pick<Library, 'followed' | 'series' | 'progress'> | null; is: Own } = { library: null, is: nobody }
  /** Counts how often the page may be put in order anew. */
  private order = 0
  /** The sites are being asked for their first pages. `answers`: how many did so far. `isBare`: nothing was here before. */
  private round: { began: number; waiting: Set<string>; asked: number; answers: number; came: boolean; isBare: boolean; byHand: boolean } | null = null
  private patience: NodeJS.Timeout | undefined
  private telling: { timer: NodeJS.Timeout; at: number } | null = null
  private lookedAt = 0
  private last: FeedAsk | null = null
  private closed = false

  constructor(private readonly options: FeedOptions) {
    this.now = options.now ?? Date.now
  }

  /* ---------- for the window ---------- */

  async feed(ask: FeedAsk, count: number, until?: number): Promise<Feed> {
    await this.ready()
    const now = this.now()
    this.lookedAt = now
    this.last = ask
    this.readSites()
    const shelves = this.shelvesFor(ask)
    for (const shelf of shelves) if (this.isDue(shelf, now)) this.askFirst(shelf)
    const own = this.ownWorks()
    const { all, byId, said } = this.arranged(ask, now, own)
    const view = this.viewOf(ask, count, now)
    const isHeld = this.round?.isBare === true && this.round.answers < this.round.asked / 2 && now - this.round.began < HOLD_MS
    if (!isHeld) this.give(view, ask, count, all, byId)
    const more = this.askFurther(view, shelves, ask, count, all, until)
    if (!this.round) this.learner!.look(all.map(({ one }) => one))
    const works = [...view.given].slice(0, count).map(([id, time]) => {
      const old = said.get(id)
      if (old?.time === time) return old.work
      const work = shownAs({ ...byId.get(id)!, time }, ask, this, own)
      said.set(id, { time, work })
      return work
    })
    const others = this.shelvesFor(EVERYTHING).filter((shelf) => !shelves.some(({ site }) => site.id === shelf.site.id) && this.stateOf(shelf).failedAt > this.listOf(shelf).at)
    const known = works.filter((work) => work.known).length
    return {
      works, ...(this.learner!.byLists && known < works.length * MANY_KNOWN ? { unsorted: true as const } : {}), more: !isHeld && (all.length > count || more), at: Math.max(0, ...shelves.map((shelf) => this.listOf(shelf).at)),
      sites: shelves.map((shelf) => this.tellOf(shelf)), others: others.map((shelf) => this.tellOf(shelf))
    }
  }

  private tellOf(shelf: Shelf): FeedSite {
    const { asking, failedAt, trouble } = this.stateOf(shelf)
    const { at } = this.listOf(shelf)
    const isSilent = !asking && (failedAt > at || !at)
    return { sourceId: shelf.site.id, state: asking === 1 ? 'asking' : isSilent ? 'silent' : 'here', ...(at ? { at } : {}), ...(isSilent && trouble ? { trouble } : {}) }
  }

  /** Ask every site again, or these alone. The pages are put in order anew when they have answered. */
  async refresh(sites?: readonly SourceId[]): Promise<void> {
    await this.ready()
    this.learner!.wake()
    this.readSites()
    const shown = this.shelvesFor(this.last ?? EVERYTHING)
    // A site can be asked again that is not part of what is shown.
    const shelves = !sites ? shown : sites.flatMap((id) => { const own = shown.filter(({ site }) => site.id === id); return own.length ? own : this.shelvesFor({ ...EVERYTHING, sites: [id] }) })
    for (const shelf of shelves) if (!this.stateOf(shelf).asking) this.askFirst(shelf)
    if (this.round) this.round.byHand = true
  }

  /** The library as the window has it: what is read there is never left out. */
  setLibrary(library: Pick<Library, 'followed' | 'series' | 'progress'>): void {
    this.own = { library, is: nobody }
    this.works = null
  }

  quit(): void {
    this.closed = true
    clearTimeout(this.patience)
    clearTimeout(this.telling?.timer)
    this.learner?.close()
    this.options.store.close()
  }

  /** Its lists are being asked for, or it failed a moment ago. */
  restsFor(site: SourceId): boolean {
    return [site, `${site} novel`].some((key) => {
      const state = this.shelves.get(key)
      return state && (state.asking || (state.failedAt && this.now() - state.failedAt < state.rests))
    })
  }

  /** Which site this is; one that was removed is none. */
  info(id: SourceId): SourceInfo | undefined {
    return this.infos.get(id)
  }

  /* ---------- what is here ---------- */

  private ready(): Promise<void> {
    return (this.opened ??= this.open())
  }

  private async open(): Promise<void> {
    const [stored, table] = await Promise.all([
      this.options.store.load(),
      this.options.table().catch((error) => { console.error('The table of known works could not be read', error); return null })
    ])
    this.readSites()
    const learned = table ? null : new LearnedWorks(Object.values(stored.names).flatMap(({ found }) => found))
    this.read = reader(table ?? learned!, (site) => this.infos.get(site)?.sureKinds === true)
    const lists = Object.values(stored.lists)
    this.options.noteCovers?.(lists.flatMap(({ items, mostRead }) => [...items, ...mostRead]))
    // Looking up some hundred names takes a slow computer a while: list by list nothing else has to wait for all of them.
    for (const { items, mostRead } of lists) { for (const item of [...items, ...mostRead]) this.read(item); await new Promise((done) => { setImmediate(done) }) }
    this.learner = new Learner({
      ...this.options, stored, now: this.now,
      unknown: () => this.unknown(), doubted: () => this.judged().filter(({ out }) => out === 'ecchi' || out === 'unasked'),
      ...(learned ? { names: { table: learned, missing: () => this.unnamed() } } : {}),
      learnt: (from) => { this.version++; this.options.store.changed(); this.changed(from === 'aniList' ? TELL_MS : TELL_LATER_MS) }
    })
    this.stored = stored
  }

  private readSites(): void {
    const sites = this.options.sites.list()
    // One was added, moved or removed, or has closed. What went wrong at its old address says nothing about the new one.
    const others = sites.filter((site) => { const old = this.infos.get(site.id); return old?.baseUrl !== site.baseUrl || old.closed !== site.closed })
    if (sites.length !== this.infos.size || others.length) this.version++
    for (const { id } of others) for (const key of [id, `${id} novel`]) this.shelves.delete(key)
    this.infos = new Map(sites.map((site) => [site.id, site]))
  }

  private stateOf({ key }: Shelf): ShelfState {
    let state = this.shelves.get(key)
    if (!state) this.shelves.set(key, (state = { asking: 0, failedAt: 0, rests: 0, trouble: undefined }))
    return state
  }

  private listOf({ key, site }: Shelf): SiteList {
    const kept = this.stored!.lists[key]
    // A site that has moved is read anew: every address of the old list leads to the old one. So is a list from a time that is still to come: the clock was wrong.
    return kept?.base === site.baseUrl && kept.at <= this.now() + MINUTE ? kept : emptyList(site.baseUrl)
  }

  private put(shelf: Shelf, list: SiteList): void {
    this.stored!.lists[shelf.key] = list
    for (const item of [...list.items, ...list.mostRead]) this.read!(item)
    this.version++
    this.options.store.changed()
  }

  /** The lists that can have something for this page. */
  private shelvesFor(ask: FeedAsk): Shelf[] {
    return [...this.infos.values()].flatMap((site): Shelf[] => {
      if (ask.sites && !ask.sites.includes(site.id)) return []
      if (ask.language && site.language !== ask.language && site.language !== 'multi') return []
      if (ask.kind === 'novel') return !hasNovels(site) ? [] : [site.alsoNovels ? { site, key: `${site.id} novel`, only: 'novel' } : { site, key: site.id }]
      return ask.kind && site.novels ? [] : [{ site, key: site.id }]
    })
  }

  private ownWorks(): Own {
    if (this.own.library && this.own.is === nobody) this.own.is = ownOf(this.own.library)
    return this.own.is
  }

  private judged(): Judged[] {
    if (this.works?.version === this.version) return this.works.list
    const { lists } = this.stored!
    // What a site that has closed listed once leads nowhere.
    const sites = [...this.infos.values()].filter((site) => !site.closed).map((site) => {
      const own = [lists[site.id], lists[`${site.id} novel`]].filter((list) => list?.base === site.baseUrl)
      const works = new Map(own.flatMap(worksOf).map((item) => [item.url, item]))
      return { works: [...works.values()], mostRead: (own[0]?.mostRead ?? []).map((item) => item.url) }
    })
    const own = this.ownWorks()
    const list = joinWorks(sites, this.read!, this.learner!.byLists).map((work) => judge(work, this.learner!, own))
    this.works = { version: this.version, list }
    return list
  }

  /** All works in their order. Somebody who scrolls asks for more of the same page every second: it is put in order anew only when something came, or after a minute. */
  private arranged(ask: FeedAsk, now: number, own: Own): Arranged {
    const works = this.judged(), key = viewKey(ask), old = this.inOrder
    if (old && old.works === works && old.key === key && old.own === own && now >= old.at && now - old.at < MINUTE) return old
    const all = arrange(works, ask, this, now, own)
    return (this.inOrder = { works, key, own, at: now, all, byId: new Map(all.map((shown) => [shown.one.work.id, shown])), said: new Map() })
  }

  /* ---------- the order that was given ---------- */

  private viewOf(ask: FeedAsk, count: number, now: number): View {
    const key = viewKey(ask)
    let view = this.views.get(key)
    const isScrolled = view && count > view.first
    if (!view || now - view.usedAt > KEEP_ORDER_MS || (view.order !== this.order && !isScrolled)) view = { given: new Map(), first: count, reached: count, order: this.order, usedAt: now, step: null, dry: 0 }
    view.usedAt = now
    this.views.delete(key)
    this.views.set(key, view)
    if (this.views.size > MOST_VIEWS) this.views.delete(this.views.keys().next().value!)
    return view
  }

  /** What was given stays where it is, unless it is out by now; the next works come behind it. */
  private give(view: View, ask: FeedAsk, count: number, all: readonly Shown[], byId: ReadonlyMap<string, Shown>): void {
    for (const id of view.given.keys()) if (!byId.has(id)) view.given.delete(id)
    if (view.given.size >= count) return
    const next = all.filter(({ one }) => !view.given.has(one.work.id)).slice(0, count - view.given.size)
    // Among the newest a work nobody knows stands behind the others of its page: it may turn out to be anything.
    const inOrder = ask.order === 'new' ? [...next.filter(({ one }) => one.known), ...next.filter(({ one }) => !one.known)] : next
    for (const { one, time } of inOrder) view.given.set(one.work.id, time)
  }

  /* ---------- asking the sites ---------- */

  private isDue(shelf: Shelf, now: number): boolean {
    const { asking, failedAt, rests } = this.stateOf(shelf)
    if (asking) return false
    const { at } = this.listOf(shelf)
    const isOver = (since: number, after: number): boolean => now < since || now - since > after
    return failedAt > at ? isOver(failedAt, rests) : isOver(at, AS_NEW_MS)
  }

  /** The newest works of a site, and the ones that are read most there. */
  private askFirst(shelf: Shelf): void {
    const now = this.now()
    const isBare = !Object.values(this.stored!.lists).some((list) => list.items.length)
    if (!this.round) {
      this.round = { began: now, waiting: new Set(), asked: 0, answers: 0, came: false, isBare, byHand: false }
      if (isBare) setTimeout(() => this.changed(), HOLD_MS).unref?.()
    }
    this.round.waiting.add(shelf.key)
    this.round.asked++
    void this.askPage(shelf, 1).then(async (came) => {
      if (this.round) { this.round.answers++; this.round.came ||= came }
      if (!came || shelf.only) return
      const answer = await this.options.sites.mostRead(shelf.site.id).catch(() => null)
      if (!answer?.ok || this.closed) return
      this.put(shelf, withMostRead(this.listOf(shelf), answer.value, shelf.site.id, this.now()))
      this.changed()
    }).finally(() => this.answered(shelf))
  }

  private async askPage(shelf: Shelf, page: number): Promise<boolean> {
    const state = this.stateOf(shelf)
    state.asking = page
    const { id } = shelf.site
    const answer = await this.options.sites.browse(id, page, shelf.only).catch(() => null)
    state.asking = 0
    if (this.closed) return false
    if (answer?.ok) {
      const old = this.listOf(shelf)
      const next = page === 1 ? withFirstPage(old, answer.value, id, this.now(), shelf.site.undated) : withNextPage(old, answer.value, id, this.now(), isOnlyFirstNew(shelf.site))
      state.failedAt = 0
      state.trouble = undefined
      this.put(shelf, next)
    } else if (page > 1 && answer?.error === 'not-found') {
      this.put(shelf, { ...this.listOf(shelf), hasMore: false })
    } else {
      state.failedAt = this.now()
      state.rests = answer && (SHUT.has(answer.error) || answer.movedTo || answer.error === 'certificate') ? SHUT_MS : answer?.error === 'rate-limited' ? PAUSE_MS : REST_MS
      state.trouble = answer ? { message: answer.message, ...(SHUT.has(answer.error) ? { shut: true } : {}), ...(answer.movedTo ? { movedTo: answer.movedTo } : {}), ...(answer.error === 'certificate' ? { certificate: true } : {}) } : undefined
    }
    this.changed()
    return answer?.ok === true
  }

  private answered(shelf: Shelf): void {
    const { round } = this
    if (!round?.waiting.delete(shelf.key)) return
    clearTimeout(this.patience)
    if (!round.waiting.size) return this.finish()
    this.patience = setTimeout(() => this.finish(), Math.max(0, Math.min(QUIET_MS, round.began + LONGEST_MS - this.now())))
    this.patience.unref?.()
  }

  /** The sites have answered, as far as they do: the page may be put in order. */
  private finish(): void {
    const { round } = this
    this.round = null
    if (!round || this.closed) return
    if (round.byHand) this.views.clear()
    if (round.came) this.order++
    this.changed(0)
  }

  /**
   * Somebody scrolls on and comes near the end: one more page of every site that can have something above it, once for every
   * larger count. Answers whether there can be more.
   */
  private askFurther(view: View, shelves: readonly Shelf[], ask: FeedAsk, count: number, all: readonly Shown[], until?: number): boolean {
    if (view.step && !view.step.shelves.some((shelf) => this.stateOf(shelf).asking)) {
      view.dry = all.length > view.step.total ? 0 : view.dry + 1
      view.step = null
    }
    const further = shelves.filter((shelf) => {
      const { hasMore, at } = this.listOf(shelf)
      const { failedAt } = this.stateOf(shelf)
      return hasMore && at > 0 && failedAt <= at && (ask.order === 'popular' || !!ask.sites || !isOnlyFirstNew(shelf.site))
    })
    if (!further.length || view.dry >= DRY) return false
    if (this.round || view.step || count <= view.reached) return true
    const wanted = count + AHEAD
    // Down to the time of this work the page is wanted. A site whose list ends before that can have more above it.
    const end = until ?? (all.length >= wanted ? all[wanted - 1].time : 0)
    const due = ask.order === 'new' ? further.filter((shelf) => reachOf(this.listOf(shelf)) > end) : all.length < wanted ? further : []
    if (due.length) {
      view.reached = count
      view.step = { shelves: due, total: all.length }
      for (const shelf of due) if (!this.stateOf(shelf).asking) void this.askPage(shelf, this.listOf(shelf).pages + 1)
    }
    return true
  }

  /** The window is told once for everything that comes until then. */
  private changed(after = TELL_MS): void {
    if (this.closed) return
    const at = this.now() + after
    if (this.telling && this.telling.at <= at) return
    clearTimeout(this.telling?.timer)
    const tell = (): void => { this.telling = null; this.options.tell() }
    if (!after) return tell()
    this.telling = { at, timer: setTimeout(tell, after) }
    this.telling.timer.unref?.()
  }

  /** The page somebody looks at. */
  private get seen(): View | null {
    return (this.last && this.now() - this.lookedAt <= LOOKING_MS && this.views.get(viewKey(this.last))) || null
  }

  /** What stands on that page, or among the most read of a site, and is in no table: the best placed first, then in the order of the page. */
  private unnamed(): Judged[] {
    const { seen: view } = this
    if (!view) return []
    const place = new Map([...view.given.keys()].map((id, at) => [id, at])), rank = ({ work }: Judged): number => (work.mostRead ? work.bestPlace / work.mostRead : MOST_KEPT + place.get(work.id)!)
    return this.judged().filter(({ work, out }) => !work.known && !work.novel && !out && (work.mostRead > 0 || place.has(work.id))).sort((a, b) => rank(a) - rank(b))
  }

  /** The works on the page that nobody knows, in their order, while somebody looks at it. */
  private unknown(): Judged[] {
    const { seen: view } = this
    if (!view) return []
    const byId = new Map(this.judged().map((one) => [one.work.id, one]))
    return [...view.given.keys()].flatMap((id) => { const one = byId.get(id); return one && !one.known && !one.out ? [one] : [] })
  }
}

const viewKey = ({ order, kind, language, sites }: FeedAsk): string => JSON.stringify([order, kind, language, sites && [...sites].sort()])

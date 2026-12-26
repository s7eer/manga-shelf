/**
 * The calendar in the main process: what is known of works and magazines, and asking for what is due. AniList first (which
 * works, do they still run), then the pages of their magazines, then side by side the pages of single works and the shop
 * (doors.ts) and MangaUpdates for what nobody prints. Every answer is kept on disk at once usable, so a page that changes,
 * a server that is silent or no connection at all only costs what it would have said. No Electron here.
 */
import { dayInTokyo } from '../../shared/calendar/days'
import type { CalendarSnapshot, CalendarWish } from '../../shared/calendar/api'
import { KNOWN_WORKS } from '../../shared/calendar/known-works'
import { magazineById } from '../../shared/calendar/magazines'
import { issuePage } from '../../shared/calendar/issue-pages'
import { magazinesFor } from '../../shared/calendar/when'
import { updatesPage } from '../../shared/calendar/mangaupdates'
import { withCame } from '../../shared/calendar/came'
import { nativeKey } from '../../shared/calendar/page-words'
import { ONLY_PLACES, PAGES, readPage, type PageId } from '../../shared/calendar/pages'
import { allNames, type CalendarWork, type PagesFacts } from '../../shared/calendar/work'
import { isWorkSite } from '../../shared/calendar/work-pages'
import { lookupFailure, type LookupErrorCode, type LookupResult } from '../../shared/online'
import { nameKey } from '../../shared/title-key'
import { foldName, nameAlone } from '../../shared/typed-name'
import { LookupError } from '../lookup'
import { AT_ONCE, comingWorks, famousWorks, knownWorks, worksByNumber, worksNamed, type AniList } from './ask-anilist'
import { chapterDays, entryOf, findEntry, namesFor } from './ask-updates'
import { inTurns, type PoliteAsker } from './asker'
import { askIssues, askShop, askWorkPages, idsDue, keep, outcomeOf, placeIn, type Round } from './doors'
import { isPageDue, isWorkDue, needsOf, ONCE_A_DAY, type Need } from './due'
import type { CalendarStore, StoredList, StoredUpdates } from './store'

const DAY = 86_400_000
/** Of the famous works, and of the ones a search knows by heart: fifty each. */
const FAMOUS_PAGES = 2
const KNOWN_PAGES = 4
/** A list that has suddenly less than this part of its works is a broken answer. */
const WHOLE = 0.6
/** Different servers may be asked side by side. */
const SERVERS_AT_ONCE = 6
/** Questions to MangaUpdates in one go: the first look at the famous works takes about eighty. */
const MOST_QUESTIONS = 130
/** So many answers in a row that do not come, and a server is left alone for now. */
const PATIENCE = 3
/** The window hears of what came at most this often: every time it puts the whole page in order. */
const TELL_MS = 1000
const SEARCH_KEEPS = 60 * 60_000
const MOST_OWN = 600
/** Pages of one list that are read to find a work on it. */
const MOST_PAGES = 4
/** So long the first page of a list need not be read again when its next one is wanted. */
const JUST_READ = 30 * 60_000

const NO_UPDATES: StoredUpdates = { id: null, magazines: [], resting: false, entryAt: 0, days: [], daysAt: 0, triedAt: 0 }
const codeOf = (error: unknown): LookupErrorCode => (error instanceof LookupError ? error.code : 'server')

export interface CalendarServiceOptions {
  store: CalendarStore
  aniList: AniList
  asker: PoliteAsker
  /** "Look up new series online" is on. */
  allowed: () => boolean
  tell: (snapshot: CalendarSnapshot) => void
  now?: () => number
  tellMs?: number
}

export class CalendarService {
  private readonly now: () => number
  /** The person's own works, and what a search found: they are part of what the window hears. */
  private readonly own = new Set<number>()
  private wish: CalendarWish | null = null
  private running: Promise<void> | null = null
  private asking: { done: number; total: number } | null = null
  private answers = 0
  private unreachable = 0
  /** AniList has let a question run out in this round: the next one would wait as long for nothing. */
  private isMute = false
  private offline = false
  private isFirst = false
  /** Famous works whose own day is asked for the first time: until it is there they do not stand on another one. */
  private readonly waiting = new Set<number>()
  /** The places that were asked in this round. */
  private readonly tried = new Set<string>()
  /** What somebody waits for just now. */
  private urgent: Promise<void> = Promise.resolve()
  private readonly silent = new Set<string>()
  private readonly onTheWay = new Map<PageId, Promise<void>>()
  private readonly searches = new Map<string, { at: number; ids: number[] }>()
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly options: CalendarServiceOptions) {
    this.now = options.now ?? Date.now
  }

  /* ---------- what is known ---------- */

  private work(id: number): CalendarWork | null {
    const { works, updates } = this.options.store.get()
    const stored = works[id]
    if (!stored) return null
    const said = updates[id]
    if (!said) return stored.work
    const number = said.id ?? KNOWN_WORKS[id]?.[0]
    return { ...stored.work, updates: { url: number ? updatesPage(number) : null, entry: said.entryAt > 0, magazines: said.magazines, resting: said.resting, days: said.daysAt || !number ? said.days : null, askedAt: said.daysAt } }
  }

  private pages(): PagesFacts {
    const { pages, shop, issuePages, workPages } = this.options.store.get()
    const said = <Read>(answers: Record<string, { read: Read | null }>): Record<string, Read> => Object.fromEntries(Object.entries(answers).flatMap(([id, { read }]) => (read ? [[id, read]] : [])))
    const facts: PagesFacts = { issues: {}, own: {}, shop: said(shop), works: said(workPages) }
    for (const [id, page] of Object.entries(pages)) {
      if (!page.read) continue
      Object.assign(facts.issues, page.read.issues)
      // The pages that give each work a day of its own belong to the web magazine of the same name.
      if (Object.keys(page.read.own).length) facts.own[id] = page.read.own
    }
    // The page of the issue on sale prints the next one. That of an older issue says nothing any more.
    for (const [id, { read }] of Object.entries(issuePages)) {
      const issue = facts.issues[id]
      if (read?.next && issue && !issue.next && issue.code === read.code) facts.issues[id] = { ...issue, next: read.next, nextAt: issuePage(read.code) }
    }
    return facts
  }

  /**
   * The pages of the magazines these works come out in, each with the works that are looked for on it, by their names. Of a
   * work that may be in two of them both: only the pages can tell.
   */
  private pagesOf(works: readonly CalendarWork[]): Map<PageId, Set<string>> {
    const facts = this.pages()
    const needed = new Map<PageId, Set<string>>()
    for (const work of works) {
      for (const { id, page } of magazinesFor(work, facts)) {
        // A site that prints the day of each work knows better than AniList whether one rests.
        if (!page || (work.status !== 'RELEASING' && !(work.status === 'HIATUS' && isWorkSite(id)))) continue
        if (ONLY_PLACES.has(page) && isWorkSite(id) && placeIn(this.options.store, work, id, facts)) continue
        needed.set(page, (needed.get(page) ?? new Set<string>()).add(work.native ? nativeKey(work.native) : ''))
      }
    }
    return needed
  }

  /** Who did not answer, AniList first: in the last look, and the pages that are missing for as long as a work on the calendar goes by them. */
  private missing(): string[] {
    const { famous, pages } = this.options.store.get()
    const needed = this.pagesOf([...new Set([...this.own, ...famous.ids])].flatMap((id) => this.work(id) ?? []))
    const names = new Set([...this.silent, ...[...needed.keys()].filter((id) => pages[id]?.last === 'silent' || pages[id]?.last === 'changed').map((id) => PAGES[id].name)])
    return [...names].sort((a, b) => Number(b === 'AniList') - Number(a === 'AniList'))
  }

  /** The most famous works of any state: a search finds them while somebody types. Not in the snapshot, which is sent all the time. */
  known(): CalendarWork[] {
    return this.options.store.get().known.ids.flatMap((id) => this.work(id) ?? [])
  }

  /** `own`: the person's works, by AniList's number, so that they are in it from the first moment. */
  snapshot(own: readonly number[] = []): CalendarSnapshot {
    this.keepOwn(own)
    const { famous, coming, lookedAt } = this.options.store.get()
    return {
      works: [...new Set([...famous.ids, ...coming.ids, ...this.own])].flatMap((id) => this.work(id) ?? []),
      famous: this.isFirst ? [] : famous.ids.filter((id) => !this.waiting.has(id)), coming: coming.ids, pages: this.pages(), asking: this.asking, lookedAt, silent: this.missing(), offline: this.offline, allowed: this.options.allowed()
    }
  }

  private keepOwn(ids: readonly number[]): void {
    const { works } = this.options.store.get()
    for (const id of ids) {
      if (this.own.size >= MOST_OWN && !this.own.has(id)) continue
      this.own.add(id)
      if (works[id]) works[id].usedAt = this.now()
    }
  }

  private changed(atOnce = false): void {
    if (atOnce) { clearTimeout(this.timer); this.timer = undefined; this.options.tell(this.snapshot()); return }
    this.timer ??= setTimeout(() => { this.timer = undefined; this.options.tell(this.snapshot()) }, this.options.tellMs ?? TELL_MS)
  }

  /* ---------- asking ---------- */

  /** Ask for what is due. One round after the other; a wish that comes meanwhile waits for the next. */
  look(wish: CalendarWish): Promise<void> {
    this.keepOwn(wish.works)
    if (!wish.byHand && !this.options.allowed()) { this.changed(true); return Promise.resolve() }
    // As old as can be: AniList is asked about them all the same.
    const { works } = this.options.store.get()
    for (const work of wish.known ?? []) works[work.id] ??= { work, at: 0, usedAt: this.now() }
    // Somebody has just looked for these works: a look that is running makes room for them. The first one takes minutes.
    if (this.running && wish.byHand && !wish.famous) return (this.urgent = this.urgent.then(() => this.askAbout(wish)))
    const before = this.wish
    this.wish = before ? { works: [...new Set([...wish.works, ...before.works])], famous: wish.famous || before.famous, byHand: wish.byHand || before.byHand, bells: wish.bells ?? before.bells } : wish
    return (this.running ??= this.rounds().finally(() => { this.running = null }))
  }

  private async rounds(): Promise<void> {
    for (let wish = this.wish; wish; wish = this.wish) {
      this.wish = null
      await this.round(wish)
    }
  }

  /** These works and nothing else, beside the look that is running. */
  private async askAbout(wish: CalendarWish): Promise<void> {
    try {
      await this.askOwn(wish)
      await this.askPages(wish)
      await Promise.all([this.askDoors(wish), this.askUpdates(wish, true)])
      await this.askPages(wish)
      await this.askDoors(wish)
    } catch (error) {
      if (codeOf(error) !== 'cancelled') console.error('A work could not be looked up for the calendar', error)
    }
    this.changed(true)
  }

  private async round(wish: CalendarWish): Promise<void> {
    this.answers = 0
    this.unreachable = 0
    this.isMute = false
    this.offline = false
    this.silent.clear()
    this.tried.clear()
    this.asking = { done: 0, total: 0 }
    // The first time the famous works wait for their magazines: a day that is only counted would jump about when its page comes.
    this.isFirst = wish.famous && !this.options.store.get().famous.ids.length
    this.changed(true)
    try {
      // What the person sees first comes first: their own works, then the famous ones with the pages of the magazines. Those of works that are known already do not wait for AniList.
      const pages = this.askPages(wish)
      pages.catch(() => undefined)
      await this.askOwn(wish)
      await Promise.all([this.askFamous(wish), pages.then(() => this.askPages(wish))])
      await this.askPages(wish)
      if (this.isFirst) for (const id of idsDue(this.doors(wish), this.wanted(wish), this.pages())) this.waiting.add(id)
      this.isFirst = false
      await Promise.all([this.askDoors(wish), this.askUpdates(wish), this.askKnown(wish)])
      // MangaUpdates may have named a magazine whose page was not needed before.
      await this.askPages(wish)
      await this.askDoors(wish)
      await this.askComing(wish)
      await this.urgent
    } catch (error) {
      if (codeOf(error) !== 'cancelled') console.error('The calendar could not be brought up to date', error)
    } finally {
      this.offline = this.answers === 0 && this.unreachable > 0
      this.isFirst = false
      this.waiting.clear()
      this.asking = null
      if (this.answers) this.options.store.get().lookedAt = this.now()
      if (this.answers || this.silent.size) this.options.store.save()
      this.changed(true)
    }
  }

  /** One question. What does not answer is noted by its name; the others go on. */
  private async step<T>(wish: CalendarWish, place: string, ask: () => Promise<T>): Promise<T | undefined> {
    try {
      // "Look up new series online" was switched off in the middle of it.
      if (!wish.byHand && !this.options.allowed()) return undefined
      // Three places in a row that cannot be reached, and none that answered: there is no connection.
      if (this.answers === 0 && this.unreachable >= PATIENCE) return undefined
      if (this.isMute && place === 'AniList') return undefined
      const value = await ask()
      this.answers++
      return value
    } catch (error) {
      const code = codeOf(error)
      if (code === 'cancelled') throw error
      if (code === 'offline') this.unreachable++
      if (place === 'AniList' && (code === 'timeout' || code === 'rate-limited')) this.isMute = true
      this.silent.add(place)
      return undefined
    } finally {
      if (this.asking) this.asking = { ...this.asking, done: this.asking.done + 1 }
      this.changed()
    }
  }

  private expect(count: number): void {
    if (this.asking) this.asking = { ...this.asking, total: this.asking.total + count }
  }

  private remember(works: readonly CalendarWork[]): number[] {
    const at = this.now()
    for (const work of works) this.options.store.get().works[work.id] = { work, at, usedAt: at }
    return works.map(({ id }) => id)
  }

  private async askOwn(wish: CalendarWish): Promise<void> {
    const due = wish.works.filter((id) => isWorkDue(this.options.store.get().works[id], this.now()))
    this.expect(Math.ceil(due.length / AT_ONCE))
    for (let from = 0; from < due.length; from += AT_ONCE) this.remember(await this.step(wish, 'AniList', () => worksByNumber(this.options.aniList, due.slice(from, from + AT_ONCE))) ?? [])
  }

  private isListDue(list: { at: number }, keepsMs: number): boolean {
    return this.now() - list.at > keepsMs || this.now() < list.at
  }

  /** A list of several pages, whole or not at all: half of one, or a far shorter one, is no new list. `part` hears of each page. */
  private async askList(wish: CalendarWish, pages: number, before: StoredList, ask: (page: number) => Promise<CalendarWork[]>, part?: (ids: number[]) => void): Promise<StoredList | null> {
    this.expect(pages)
    const ids = new Set<number>()
    for (let page = 1; page <= pages; page++) {
      const works = await this.step(wish, 'AniList', () => ask(page))
      if (!works) return null
      for (const id of this.remember(works)) ids.add(id)
      part?.([...ids])
    }
    if (ids.size > before.ids.length * WHOLE) return { at: this.now(), ids: [...ids] }
    this.silent.add('AniList')
    return null
  }

  private async askFamous(wish: CalendarWish): Promise<void> {
    const state = this.options.store.get()
    if (!wish.famous || (state.famous.ids.length && !this.isListDue(state.famous, ONCE_A_DAY))) return
    // Only the first time every part counts. Later on what was known stays until the whole list is there.
    const part = state.famous.ids.length ? undefined : (ids: number[]): void => { state.famous = { at: 0, ids } }
    state.famous = await this.askList(wish, FAMOUS_PAGES, state.famous, (page) => famousWorks(this.options.aniList, page), part) ?? state.famous
  }

  /** For the search alone, so it waits until the days stand. */
  private async askKnown(wish: CalendarWish): Promise<void> {
    const state = this.options.store.get()
    if (!wish.famous || !this.isListDue(state.known, 7 * DAY)) return
    state.known = await this.askList(wish, KNOWN_PAGES, state.known, (page) => knownWorks(this.options.aniList, page)) ?? state.known
  }

  private async askComing(wish: CalendarWish): Promise<void> {
    const state = this.options.store.get()
    if (!wish.famous || !this.isListDue(state.coming, 3 * DAY)) return
    this.expect(1)
    const coming = await this.step(wish, 'AniList', () => comingWorks(this.options.aniList))
    if (coming) state.coming = { at: this.now(), ids: coming.length ? this.remember(coming) : state.coming.ids }
  }

  /** The works of a wish that go on, the person's own first. */
  private wanted({ works, famous }: CalendarWish): CalendarWork[] {
    const ids = new Set([...works, ...(famous ? this.options.store.get().famous.ids : [])])
    return [...ids].flatMap((id) => this.work(id) ?? []).filter(({ status }) => status === 'RELEASING' || status === 'HIATUS')
  }

  /** Several servers side by side, each of them one question after the other (asker.ts). */
  private async sideBySide<T>(due: T[], ask: (one: T) => Promise<unknown>): Promise<void> {
    if (!due.length) return
    this.expect(due.length)
    const worker = async (): Promise<void> => { for (let one = due.shift(); one !== undefined; one = due.shift()) await ask(one) }
    await Promise.all(Array.from({ length: SERVERS_AT_ONCE }, worker))
  }

  /** Somebody pressed "Try again": then every place that did not answer is asked once more, and not each time a round comes past it. */
  private isAgain(wish: CalendarWish, place: string): boolean {
    return !!wish.byHand && wish.famous && !this.tried.has(place)
  }

  /** What the doors need of a round (doors.ts). */
  private doors(wish: CalendarWish): Round {
    const { store, asker } = this.options
    return {
      store, asker, now: this.now, again: (place) => this.isAgain(wish, place), step: (place, ask) => this.step(wish, place, ask), sideBySide: (due, ask) => this.sideBySide(due, ask),
      asked: (place, works) => { this.tried.add(place); for (const id of works) this.waiting.delete(id) }
    }
  }

  /** The pages of single works, and for magazines whose own page names no next issue the page of the issue on sale, then the shop. */
  private async askDoors(wish: CalendarWish): Promise<void> {
    const [round, works] = [this.doors(wish), this.wanted(wish)]
    await Promise.all([askWorkPages(round, works, this.pages()), askIssues(round, works, this.pages()).then(() => askShop(round, works, this.pages()))])
  }

  private async askPages(wish: CalendarWish): Promise<void> {
    const needed = this.pagesOf(this.wanted(wish))
    // While the famous works are still on their way, the ones that are known by heart say which pages will be needed.
    if (this.isFirst) for (const [, magazine] of Object.values(KNOWN_WORKS)) { const page = magazineById(magazine)?.page; if (page && !ONLY_PLACES.has(page) && !needed.has(page)) needed.set(page, new Set()) }
    const due = [...needed].filter(([id, works]) => isPageDue(this.options.store.get().pages[id], this.now(), this.isAgain(wish, id), works))
    await this.sideBySide(inTurns(due, ([id]) => new URL(PAGES[id].url).host), ([id, works]) => { this.tried.add(id); return this.step(wish, PAGES[id].name, () => this.askPage(id, works)) })
  }

  /** One request for a page, whoever needs it. */
  private askPage(id: PageId, works: ReadonlySet<string>): Promise<void> {
    let answer = this.onTheWay.get(id)
    if (!answer) this.onTheWay.set(id, (answer = this.readNow(id, works).finally(() => this.onTheWay.delete(id))))
    return answer
  }

  /** `works`: the ones that are looked for on it. A list that goes on is read further while one of them is missing. */
  private readNow(id: PageId, works: ReadonlySet<string>): Promise<void> {
    const { pages } = this.options.store.get()
    const { asker } = this.options
    const today = dayInTokyo(this.now())
    return keep(pages, id, this.now, async () => {
      const before = pages[id]
      // Read just now, before anybody asked for the work that is missing: only what follows is read.
      const isFresh = !!before?.read?.more && before.last === 'fine' && this.now() - before.at < JUST_READ
      let read = isFresh ? structuredClone(before.read!) : null
      if (!read) {
        const { status, text } = await asker.ask(PAGES[id].url)
        read = status === 200 ? readPage(id, text, today) : null
        if (!read) return { last: outcomeOf(status), url: PAGES[id].url }
      }
      const isMissing = (): boolean => [...works].some((key) => key && !read.own[key])
      for (let page = 2; page <= MOST_PAGES && read.more && isMissing(); page++) {
        // What the first page said counts all the same when this one does not answer.
        const next = await asker.ask(read.more).catch(() => null)
        const rest = next?.status === 200 ? readPage(id, next.text, today) : null
        read.own = { ...rest?.own, ...read.own }
        read.more = rest?.more
      }
      // Not found on any of them: the list is not gone through again for it before it is due.
      if (isMissing()) delete read.more
      return { last: 'fine', read: withCame(before?.read, read, this.now()) }
    })
  }

  private async askUpdates(wish: CalendarWish, isUrgent = false): Promise<void> {
    const [own, bells] = [new Set(wish.works), new Set(wish.bells)]
    const needsNow = (id: number): Need[] => {
      const work = this.work(id)
      return work ? needsOf(work, this.options.store.get().updates[id], this.pages(), own.has(id) && bells.has(id) ? 'bell' : own.has(id), this.now()) : []
    }
    // The ones whose own page is being asked come last: by then it may have said everything.
    const ids = this.wanted(wish).map(({ id }) => id).filter((id) => needsNow(id).length > 0).sort((a, b) => Number(this.waiting.has(a)) - Number(this.waiting.has(b)))
    this.expect(ids.reduce((sum, id) => sum + needsNow(id).length, 0))
    let failed = 0
    let asked = 0
    /** Works that have no chapters there all of a sudden, and whether any other still has its own. */
    const emptied: number[] = []
    let isFine = false
    const askAll = async (): Promise<void> => {
      for (const id of ids) {
        // What one answer says can make the next question needless.
        for (let needs = needsNow(id), last: Need | undefined; needs.length; needs = needsNow(id)) {
          if (!isUrgent) await this.urgent
          if (failed >= PATIENCE || asked >= MOST_QUESTIONS) return
          const need = needs[0]
          // The same question twice in a row: it was not answered.
          if (need === last) break
          last = need
          asked++
          const said = await this.step(wish, 'MangaUpdates', () => this.askOf(id, need))
          if (said === 'emptied') emptied.push(id)
          if (said === 'days') isFine = true
          failed = said && (said !== 'emptied' || isFine) ? 0 : failed + 1
          if (asked % 20 === 0) this.options.store.save()
        }
      }
    }
    await askAll()
    // What was known stays. One that lost its chapters alone was cleared there, or joined with another entry: it counts as asked. If it is so with all, the answers were changed.
    if (isFine) for (const id of emptied) { const stored = this.options.store.get().updates[id]; if (stored) stored.daysAt = this.now() }
    else if (emptied.length) this.silent.add('MangaUpdates')
  }

  /** `days`: its chapters are there. `emptied`: they were there before, and are not any more. */
  private async askOf(id: number, need: Need): Promise<'entry' | 'days' | 'none' | 'emptied'> {
    const { updates } = this.options.store.get()
    const { asker } = this.options
    const work = this.work(id)!
    const number = updates[id]?.id ?? KNOWN_WORKS[id]?.[0]
    const keep = (change: Partial<StoredUpdates>): void => { updates[id] = { ...NO_UPDATES, ...updates[id], ...change, triedAt: this.now() } }
    if (need === 'days' && number) {
      const days = await chapterDays(asker, number, work.country, new Date(this.now()).toISOString().slice(0, 10))
      if (!days.length && updates[id]?.days.length) return 'emptied'
      keep({ id: number, days, daysAt: this.now() })
      return days.length ? 'days' : 'none'
    }
    const entry = number ? await entryOf(asker, number) : await findEntry(asker, work)
    keep(entry ? { id: entry.id, magazines: entry.magazines, resting: entry.resting, anime: entry.anime, entryAt: this.now() } : { id: number ?? null, entryAt: this.now() })
    return 'entry'
  }

  /* ---------- a search ---------- */

  /** Works with this name, the best first. A person asked: this also works while looking up by itself is switched off. */
  async find(words: string): Promise<LookupResult<number[]>> {
    const query = words.trim().replace(/\s+/g, ' ').slice(0, 100)
    // No letter and no number: that is no name.
    if (!foldName(query)) return { ok: true, value: [] }
    const known = this.searches.get(query.toLowerCase())
    if (known && this.now() - known.at < SEARCH_KEEPS && this.now() >= known.at) return { ok: true, value: known.ids }
    const { aniList, asker } = this.options
    try {
      // AniList knows few names in Arabic letters, often only one of a side work. MangaUpdates knows many, and the name everybody else writes.
      // What was typed is sent as it was typed, but for the words behind a name: "solo leveling season 2".
      const alone = nameAlone(query) === foldName(query) ? query : nameAlone(query)
      const [named, names] = await Promise.all([worksNamed(aniList, query), /\p{Script=Arabic}/u.test(query) ? namesFor(asker, alone).catch(() => []) : []])
      const byName = named.length || alone === query ? named : await worksNamed(aniList, alone)
      const meant: CalendarWork[] = []
      for (const name of names) {
        const found = await worksNamed(aniList, name)
        const called = found.filter((work) => allNames(work).some((one) => nameKey(one) === nameKey(name)))
        meant.push(...(called.length ? called : found.slice(0, 1)))
      }
      const ids = this.remember([...new Map([...meant, ...byName].map((work) => [work.id, work])).values()])
      this.keepOwn(ids)
      if (this.searches.size > 60) this.searches.clear()
      this.searches.set(query.toLowerCase(), { at: this.now(), ids })
      this.changed(true)
      return { ok: true, value: ids }
    } catch (error) {
      return lookupFailure(codeOf(error))
    }
  }

  /** The app closes. */
  quit(): void {
    this.options.asker.stop()
    clearTimeout(this.timer)
    if (this.running) this.options.store.save()
  }
}

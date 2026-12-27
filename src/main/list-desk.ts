/**
 * What a person does with lists of sites: open one, take over what they chose in it, keep its address, and save their own sites as
 * a file. A list never changes anything by itself: what lies open says which sites are new and what it says otherwise of the ones
 * that are here, and only what was chosen is checked and taken over.
 */
import { promises as fsp } from 'node:fs'
import { basename } from 'node:path'
import { describeError } from '../shared/errors'
import type { KeptSiteList, ListAnswer, ListedRow, ListLook, SitesToSave, TakenSites, TakingState } from '../shared/list-look'
import { hostOf, SITE_LIST_LIMITS, writeSiteList, type SiteList } from '../shared/site-list'
import type { SiteMove } from '../shared/site-moves'
import { isHomeName } from './address-guard'
import { writeFlushed } from './flushed'
import { offersOf, rowsOf } from './list-rows'
import { foundIn, listAddress, type FoundList, type ListFound, type SiteLists } from './site-list'
import type { SiteManager } from './sites'

/** Sites that are checked at the same time. Each is asked one thing after the other all the same. */
const AT_ONCE = 4

const placeOf = (address: string): string => { const { host, pathname } = new URL(address); return `${host.replace(/^www\./, '')}${pathname}` }

export class ListDesk {
  private turn = 0
  /** The list that lies open. The window only says which of its sites are meant. */
  private open: FoundList & { turn: number; address?: string } | null = null
  /** Counts what was begun: whoever stops it wants no further ones. */
  private taking = 0

  constructor(private readonly sites: SiteManager, private readonly lists: SiteLists) {}

  /** Null when no list can lie there, or when it looks as if a site does. */
  async openAddress(typed: string): Promise<ListAnswer | null> {
    const address = listAddress(typed)
    if (!address) return null
    const found = await this.lists.ask(address)
    if (found.ok) return this.lay(found, address)
    // It gives nothing today. What it said last is still of use.
    const before = this.lists.of(address)
    if (before) return this.lay(before, address, before.at)
    // The page of a work was pasted: then the site is meant.
    return /\.json$/i.test(new URL(address).pathname) || !['page', 'missing', 'silent', 'other'].includes(found.problem) ? answerOf(found) : null
  }

  async openFile(path: string): Promise<ListAnswer> {
    let text: string
    try {
      const { size } = await fsp.stat(path)
      if (size > SITE_LIST_LIMITS.bytes) return { ok: false, problem: 'large' }
      const bytes = await fsp.readFile(path)
      // Some editors of Windows write two bytes for each letter, and say so in the first two.
      text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8')
    } catch (error) {
      console.error('A list of sites could not be opened', error)
      return { ok: false, problem: 'file' }
    }
    const found = foundIn(text)
    return found.ok ? this.lay(found, undefined, undefined, basename(path)) : answerOf(found)
  }

  /** Sites that works of the library come from, and that are not here. They are looked at like those of a list, and keep their ids. */
  openMissing(): ListAnswer {
    return this.lay({ list: { name: '', made: '', sites: this.sites.missingAsListed(), gone: [], skipped: [] }, text: '' })
  }

  private lay({ list, text }: FoundList, address?: string, since?: number, file = ''): ListAnswer {
    this.open = { turn: ++this.turn, list, text, address }
    const seen = address && this.sites.lists().some((kept) => kept.address === address) ? this.lists.seen(address) : null
    const rows = rowsOf(list, this.sites.own(), this.sites.missing()).map(({ mark, ...row }) => (seen && row.state !== 'here' && !seen.has(mark) ? { ...row, fresh: true as const } : row))
    const look: ListLook = { turn: this.turn, name: list.name, place: address ? placeOf(address) : file, made: list.made, rows, skipped: list.skipped, ...(address ? { address } : {}), ...(since ? { since } : {}) }
    return { ok: true, look }
  }

  /** `tell`: how it goes with each, and where it was found when it leads on from there. Answers when all of them were looked at, or somebody has stopped it. Throws when nothing could be written down. */
  async take(turn: number, ids: readonly string[], tell: (id: string, state: TakingState, at?: string) => void): Promise<TakenSites> {
    const { open } = this
    if (!open || open.turn !== turn) throw new Error('This site list is no longer open. Open it again.')
    const mine = ++this.taking, isWanted = (): boolean => mine === this.taking
    const chosen = new Set(ids), waiting = rowsOf(open.list, this.sites.own()).filter(({ id, state }) => chosen.has(id) && state !== 'here')
    const taken: string[] = [], moves: SiteMove[] = [], changed: string[] = [], failed: unknown[] = []
    const one = async ({ id, state, host }: ListedRow): Promise<void> => {
      const listed = open.list.sites.find((site) => site.id === id)
      if (state === 'closed' || !listed) { this.sites.close(id); taken.push(id); changed.push(id); tell(id, 'taken'); return }
      tell(id, 'running')
      const done = await this.sites.take(listed, isWanted)
      if (!done) return
      if ('problem' in done) { tell(id, done.problem); return }
      taken.push(done.id)
      if (state !== 'new') changed.push(done.id)
      if (done.move) moves.push(done.move)
      tell(id, 'taken', done.host === host ? undefined : done.host)
    }
    const worker = async (): Promise<void> => {
      // What cannot be written down now would fail for the others as well. Those that were taken by then stay, and their works go along.
      for (let row = waiting.shift(); row && isWanted(); row = waiting.shift()) await one(row).catch((error) => { this.stop(); failed.push(error) })
    }
    await Promise.all(Array.from({ length: AT_ONCE }, worker))
    if (failed.length && !taken.length) throw failed[0]
    return { taken, moves, ...(changed.length ? { changed } : {}), ...(failed.length ? { error: describeError(failed[0]) } : {}) }
  }

  stop(): void {
    this.taking++
  }

  /** `on`: this address is looked at again from now on. What lies open of it was seen. */
  keep(address: string, on: boolean): void {
    if (!on) { this.sites.dropList(address); this.lists.forget(address); return }
    const { open } = this
    if (open?.address !== address) throw new Error('Open the site list first.')
    if (!this.sites.keepList({ address, name: open.list.name })) throw new Error('You cannot keep any more site lists. Remove one first.')
    if (!this.lists.of(address)) this.lists.begin(address, open)
    this.saw(address)
  }

  private marksOf(list: SiteList): string[] {
    return rowsOf(list, this.sites.own()).map(({ mark }) => mark)
  }

  /** What lay open was seen: another look can have brought more meanwhile. */
  saw(address: string): void {
    const list = this.open?.address === address ? this.open.list : this.lists.of(address)?.list
    if (list) this.lists.saw(address, this.marksOf(list))
  }

  kept(): KeptSiteList[] {
    const own = this.sites.own(), shown = new Set<string>()
    return this.sites.lists().map(({ address, name }) => {
      const list = this.lists.of(address)?.list, place = placeOf(address)
      // One that calls itself like another list goes by its place.
      let called = list?.name || name || hostOf(address)
      if (shown.has(called)) called = place
      for (let count = 2; shown.has(called); count++) called = `${place} (${count})`
      shown.add(called)
      const head = { address, name: called, place, ...(this.lists.isSilent(address) ? { silent: true as const } : {}) }
      if (!list) return { ...head, fresh: 0, others: 0, offers: [] }
      const rows = rowsOf(list, own)
      // Kept on another computer, and never looked at on this one: only what it says of the sites that are here is news.
      if (!this.lists.seen(address)) this.lists.saw(address, rows.filter(({ state }) => state === 'new' || state === 'here').map(({ mark }) => mark))
      const seen = this.lists.seen(address), unseen = rows.filter(({ state, mark }) => state !== 'here' && !seen?.has(mark))
      return { ...head, fresh: unseen.filter(({ state }) => state === 'new').length, others: unseen.filter(({ state }) => state !== 'new').length, offers: offersOf(list, own) }
    })
  }

  toSave(): SitesToSave {
    const answer: SitesToSave = { sites: [], left: [] }
    for (const { id, name, baseUrl, language, novels } of this.sites.own()) {
      // Where somebody's own computers are is nobody's business.
      if (isHomeName(new URL(baseUrl).hostname) || !baseUrl.startsWith('https://')) answer.left.push(name)
      else answer.sites.push({ id, name, host: hostOf(baseUrl), language, ...(novels ? { novels: true } : {}) })
    }
    return answer
  }

  async save(path: string, ids: readonly string[]): Promise<void> {
    const chosen = new Set(ids), sites = this.toSave().sites.filter(({ id }) => chosen.has(id)).flatMap(({ id }) => this.sites.asListed(id) ?? [])
    if (!sites.length) throw new Error('Choose a site first.')
    await writeFlushed(path, writeSiteList(sites))
  }
}

const answerOf = (found: Extract<ListFound, { ok: false }>): ListAnswer => ({ ok: false, problem: found.problem, ...(found.line ? { line: found.line } : {}) })

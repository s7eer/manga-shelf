/**
 * The sites somebody has: where each of them is, how it is read, and keeping the source service in step. The app brings none
 * along: a site is added by its address, or out of a list.
 *
 * The addresses a site had before are noted, so what a library has from there goes along when it moves.
 */
import { hostOf, type ListedSite } from '../shared/site-list'
import { movedUrl, type SiteMove } from '../shared/site-moves'
import type { SampleWork, SiteCheck, SiteDefinition, SiteProblem, SiteRecipe, SiteStep, SiteStepState } from '../shared/sites'
import { missingSites, type MissingSite, type SitesLeft } from '../shared/missing-sites'
import type { SourceId } from '../shared/sources'
import type { Library } from '../shared/types'
import { isHomeName } from './address-guard'
import { isExplicitTitle } from './content-filter'
import { markOf, ownOf, type OwnSite } from './list-rows'
import { MOST_ADDRESSES, MOST_LISTS, MOST_REMOVED, SiteStore, type KeptList, type StoredSite } from './site-store'
import { AddedSiteConnector, type AddedSiteOptions } from './sources/added-site'
import { ClosedLists } from './sources/closed-lists'
import { checkSite, SAMPLES, siteOrigin } from './sources/detect-site'
import type { SourceService } from './sources/service'

export interface SiteManagerOptions {
  file: string
  service: SourceService
  connector: AddedSiteOptions
  /** False when a host points into this computer or the home network. */
  isPublicHost: (host: string) => Promise<boolean>
  /** A site has another address now. Without `former` ones somebody typed it, and everything that is there of the site goes along. */
  moved?: (move: Omit<SiteMove, 'former'> & { former?: string[] }) => void
}

/** A site that is here now, and where from its works go along to it. */
export interface Added {
  id: SourceId
  host: string
  move?: SiteMove
}

/** The address in the id of a site: there it was when it was added first. */
const firstAddress = (id: string, baseUrl: string): string[] => {
  const host = id.startsWith('custom:') ? id.slice('custom:'.length) : ''
  return host.includes('.') && host.replace(/^www\./, '') !== hostOf(baseUrl) ? [`https://${host}`] : []
}

/** A site that is built as before and only changed its address is read as before: the check does not find all that is known of it. */
const keepKnown = (old: SiteRecipe, found: SiteRecipe): SiteRecipe =>
  (old.works === found.works && old.list === found.list ? { ...old, ...found, search: found.search ?? old.search, index: found.index ?? old.index } : found)

const withRemoved = (removed: StoredSite[]): { removed?: StoredSite[] } => (removed.length ? { removed: removed.slice(0, MOST_REMOVED) } : {})

const listedOf = ({ id, name, language, baseUrl, pictures, recipe }: StoredSite): ListedSite => ({ id, name, language, baseUrl, pictures, recipe })

export class SiteManager {
  private readonly store: SiteStore
  /** What the connector of each site was made of: only one that would be another one is made anew. */
  private readonly made = new Map<string, string>()
  private library: Pick<Library, 'series' | 'followed'> = { series: [], followed: [] }

  constructor(private readonly options: SiteManagerOptions) {
    this.store = new SiteStore(options.file)
    this.connect()
  }

  /** What the person should hear about their sites, once. */
  takeNotice(): string | undefined {
    return this.store.takeNotice()
  }

  /**
   * Do works come from sites that nobody removed, and that are not here? An earlier version had sites of its own that are not in its list, and a
   * list that was damaged has none any more. From now on the addresses of these works are noted, so this is said once.
   */
  takeLeft(): SitesLeft | undefined {
    const { addresses = {}, ...rest } = this.store.get(), earlier = this.store.takeEarlier(), gone = new Set([...earlier ?? [], ...(rest.removed ?? []).map(({ id }) => id)])
    const unknown = this.missing().filter(({ id }) => !gone.has(id) && (earlier || !addresses[id]))
    if (!unknown.length && !earlier) return undefined
    try {
      this.store.save({ ...rest, ...(earlier ? { whole: true as const } : {}), addresses: { ...Object.fromEntries(unknown.map(({ id, addresses: at }) => [id, at.slice(0, MOST_ADDRESSES)])), ...addresses } })
    } catch (error) {
      console.error('The addresses of the sites could not be noted', error)
    }
    return !unknown.length ? undefined : this.store.takeNotice() ? 'damaged' : 'earlier'
  }

  private get sites(): readonly StoredSite[] {
    return this.store.get().sites
  }

  private find(id: string): StoredSite | undefined {
    return this.sites.find((site) => site.id === id)
  }

  /** The library as it is by now. */
  noteWorks(library: Pick<Library, 'series' | 'followed'>): void {
    this.library = library
  }

  /** Sites that works of the library come from, and that are not here. One that is added again gets the id they know it by. */
  missing(): MissingSite[] {
    return missingSites(this.library, (id) => !!this.find(id))
  }

  /** The same as a list would have them. One that somebody removed is still known, and is read as before. */
  missingAsListed(): ListedSite[] {
    const { removed = [] } = this.store.get()
    return this.missing().map(({ id, addresses: [baseUrl] }) => { const gone = removed.find((site) => site.id === id); return gone ? listedOf(gone) : { id, baseUrl } })
  }

  /** Where every site is, and where it was before. */
  places(): SiteMove[] {
    const { addresses = {} } = this.store.get()
    return this.sites.map(({ id, baseUrl }) => ({ id, baseUrl, former: (addresses[id] ?? firstAddress(id, baseUrl)).filter((old) => old !== baseUrl) }))
  }

  /** A page of this site at its address of today, wherever the site was when it was noted. */
  today = (id: string, url: string): string => {
    const place = this.places().find((one) => one.id === id)
    return place ? movedUrl(url, place.baseUrl, place.former) : url
  }

  /** What was kept under this address, or under a name with it inside, at the addresses its site had before. */
  earlier = (name: string): string[] => {
    const place = this.places().find(({ baseUrl, former }) => former.length && name.includes(`${baseUrl}/`))
    return place ? place.former.map((old) => name.replace(place.baseUrl, old)) : []
  }

  /** Notes where the sites are, and has a connector for each that asks there. */
  private connect(): void {
    this.note()
    const { service, connector } = this.options, places = new Map(this.places().map(({ id, former }) => [id, former]))
    for (const site of this.sites) {
      const at = { former: places.get(site.id) ?? [], pictures: site.pictures }, made = JSON.stringify({ site, at })
      if (this.made.get(site.id) === made) continue
      this.made.set(site.id, made)
      service.setConnector(new AddedSiteConnector(site, { ...connector, ...at }))
    }
    service.closed = new Set(this.sites.filter(({ closed }) => closed).map(({ id }) => id))
  }

  /** Writes down where each site is, when that has changed. */
  private note(): void {
    const { addresses = {}, ...rest } = this.store.get()
    const next = Object.fromEntries(this.places().map(({ id, baseUrl, former }) => [id, [baseUrl, ...former].slice(0, MOST_ADDRESSES)]))
    if (Object.entries(next).every(([id, list]) => addresses[id]?.join() === list.join())) return
    try {
      this.store.save({ ...rest, addresses: { ...addresses, ...next } })
    } catch (error) {
      console.error('The addresses of the sites could not be noted', error)
    }
  }

  /** Sites that lie at home on purpose: their own address says so. A public name that leads home is not one of them. */
  homeSites(): string[] {
    return this.sites.flatMap(({ baseUrl }) => (isHomeName(new URL(baseUrl).hostname) ? [new URL(baseUrl).origin] : []))
  }

  /** Every site that is here, for a list to be laid beside (list-rows.ts), and for a file of one's own. */
  own(): OwnSite[] {
    const places = new Map(this.places().map((place) => [place.id, place]))
    return this.sites.map(({ id, name, baseUrl, language, recipe, pictures, closed, taken }) =>
      ({ id, name, baseUrl, language, ...(recipe.novels ? { novels: true as const } : {}), hosts: [baseUrl, ...places.get(id)?.former ?? []].map(hostOf), recipe, pictures, closed, taken }))
  }

  /** One of them as a list has it. */
  asListed(id: string): ListedSite | null {
    const site = this.find(id)
    return site ? listedOf(site) : null
  }

  /** Nobody is asked where this site is: at home, or on this computer. */
  private async isPublic(origin: string | null): Promise<boolean> {
    return origin !== null && await this.options.isPublicHost(new URL(origin).hostname)
  }

  /** The names under which the sites here are known, all but the ones the site `but` had before: it may go back to one. */
  private knownHosts(but?: string): string[] {
    return this.own().flatMap(({ id, hosts }) => (id === but ? hosts.slice(0, 1) : hosts))
  }

  /** `moving`: the site this address is meant for. It may go back to one it had; as a new site, that one would take the place of the site that is here. */
  async check(address: string, onStep: (step: SiteStep, state: SiteStepState) => void, moving?: string): Promise<SiteCheck> {
    const origin = siteOrigin(address)
    if (!await this.isPublic(origin)) return { ok: false, problem: 'bad-address', works: [] }
    const known = this.knownHosts(moving)
    if (known.includes(hostOf(origin!))) return { ok: false, problem: 'already-added', works: [] }
    const closed = new ClosedLists(this.options.connector.fetch), { site: found, ...result } = await checkSite(address, { ...this.options.connector, mayAsk: closed.mayAsk }, onStep)
    if (!found) return result
    // The address can lead to a site that is here under another name.
    if (known.includes(hostOf(found.baseUrl))) return { ok: false, problem: 'already-added', works: [] }
    const old = this.find(moving ?? ''), site = old ? { ...found, recipe: await closed.openOf(keepKnown(old.recipe, found.recipe), found.baseUrl) } : found
    return { ...result, site, works: await this.samplesOf(new AddedSiteConnector(site, this.options.connector), result.works) }
  }

  /** The newest works of a site as it will be read, with their covers; else the `found` ones. */
  private async samplesOf(site: AddedSiteConnector, found: SampleWork[]): Promise<SampleWork[]> {
    const newest = (await site.browse(1).catch(() => null))?.items.flatMap(({ title, thumbnail, latestChapter }) => (thumbnail && !isExplicitTitle(title) ? [{ title, cover: thumbnail, latestChapter }] : [])) ?? []
    const works = await Promise.all([...newest, ...found.filter(({ title }) => !newest.some((one) => one.title === title))].slice(0, SAMPLES).map(async (work): Promise<SampleWork[]> => {
      const image = await site.fetchImage(work.cover).catch(() => null)
      return image ? [{ ...work, cover: `data:${image.contentType.split(';')[0] || 'image/jpeg'};base64,${Buffer.from(image.bytes).toString('base64')}` }] : []
    }))
    return works.flat()
  }

  /** A site that is not here yet. `asked`: where it was looked for, when that has led on to its address. */
  add(site: StoredSite, asked = site.baseUrl): Added {
    const at = [asked, site.baseUrl].map(hostOf), missing = this.missing()
    // Works of the library know it already, by its id or by where they lie.
    const known = missing.find(({ id }) => id === site.id) ?? missing.find(({ addresses }) => addresses.some((address) => at.includes(hostOf(address))))
    const id = known?.id ?? site.id
    this.put({ ...site, id }, known && [asked, ...known.addresses])
    return { id, host: hostOf(site.baseUrl), ...this.goAlong(id) }
  }

  /** Takes a site as it is now. `before`: more addresses it had. */
  private put(site: StoredSite, before: readonly string[] = []): void {
    const { sites, removed = [], addresses = {}, ...rest } = this.store.get(), at = sites.findIndex(({ id }) => id === site.id)
    const noted = [...new Set([site.baseUrl, ...addresses[site.id] ?? firstAddress(site.id, site.baseUrl), ...before])].slice(0, MOST_ADDRESSES)
    this.store.save({ ...rest, ...withRemoved(removed.filter(({ id }) => id !== site.id)), addresses: { ...addresses, [site.id]: noted }, sites: at < 0 ? [...sites, site] : sites.with(at, site) })
    this.connect()
  }

  /** What the app keeps of a site goes along to its address of today. */
  private goAlong(id: string): { move?: SiteMove } {
    const move = this.places().find((place) => place.id === id)
    if (!move?.former.length) return {}
    this.options.moved?.(move)
    return { move }
  }

  /**
   * Takes over what a list says of a site. It is checked like an address that was typed, only that nobody has to find out how it is
   * read: a chapter has to open. A site that is here keeps its id and its name. Null when nobody wants it any more by then.
   */
  async take(listed: ListedSite, isWanted: () => boolean = () => true): Promise<{ problem: SiteProblem } | Added | null> {
    const origin = siteOrigin(listed.baseUrl)
    if (!await this.isPublic(origin)) return { problem: 'bad-address' }
    const closed = new ClosedLists(this.options.connector.fetch), given = listed.recipe && await closed.openOf(listed.recipe, origin!)
    const { problem, site: found } = await checkSite(origin!, { ...this.options.connector, mayAsk: closed.mayAsk }, () => {}, given)
    if (!isWanted()) return null
    if (!found) return { problem: problem ?? 'unreachable' }
    const own = this.own(), old = this.find(ownOf(listed, own)?.id ?? ''), host = hostOf(found.baseUrl)
    // The address can lead to another site that is here.
    if (own.some(({ id, hosts }) => id !== old?.id && hosts.includes(host))) return { problem: 'already-added' }
    // What the list does not say of a site that is here stays. Where its address leads on to another host, that one has its own word on what is closed.
    const recipe = await closed.openOf(old && !listed.recipe ? keepKnown(old.recipe, found.recipe) : found.recipe, found.baseUrl), pictures = listed.pictures ?? old?.pictures
    if (!isWanted()) return null
    const site: StoredSite = {
      id: old?.id ?? listed.id, name: old?.name ?? listed.name ?? found.name, baseUrl: found.baseUrl, language: listed.language ?? old?.language ?? found.language, recipe,
      ...(pictures ? { pictures } : {}), taken: markOf(listed)
    }
    if (!old) return this.add(site, origin!)
    this.put(site)
    return { id: old.id, host, ...(found.baseUrl === old.baseUrl ? {} : this.goAlong(old.id)) }
  }

  /** A site has closed for good, as somebody said. It is asked no more, and its works stay. */
  close(id: string): void {
    const site = this.find(id)
    if (site) this.put({ ...site, closed: true })
  }

  rename(id: string, name: string): void {
    const site = this.find(id)
    if (site && name.trim()) this.put({ ...site, name: name.trim().slice(0, 60) })
  }

  /** The site moved: same id, so follows and downloads stay with it. One that only works of the library know is added with that. `isWhole`: the check knew which site was meant, and has said all of it. */
  move(id: string, found: SiteDefinition, isWhole = false): void {
    const site = this.find(id)
    if (!site && !this.missing().some((missing) => missing.id === id)) return
    const { closed: _closed, taken: _taken, ...rest }: StoredSite = site ?? found
    this.put({ ...rest, id, baseUrl: found.baseUrl, recipe: site && !isWhole ? keepKnown(site.recipe, found.recipe) : found.recipe })
    this.options.moved?.({ id, baseUrl: found.baseUrl })
  }

  /** The lists of sites that are looked at again. */
  lists(): readonly KeptList[] {
    return this.store.get().lists ?? []
  }

  /** One that is kept already gets the name it has by now. False when there are too many. */
  keepList(list: KeptList): boolean {
    const { lists = [], ...rest } = this.store.get(), at = lists.findIndex(({ address }) => address === list.address)
    if (at < 0 && lists.length >= MOST_LISTS) return false
    if (lists[at]?.name !== list.name) this.store.save({ ...rest, lists: at < 0 ? [...lists, list] : lists.with(at, list) })
    return true
  }

  dropList(address: string): void {
    const { lists = [], ...rest } = this.store.get()
    this.store.save({ ...rest, lists: lists.filter((list) => list.address !== address) })
  }

  /** The sites of a backup: those that are not here can be used at once. */
  bringIn(raw: unknown): void {
    this.store.bringIn(raw)
    this.connect()
  }

  /** The ones that were removed, to offer them again. */
  removed(): readonly SiteDefinition[] {
    const known = new Set(this.knownHosts())
    return (this.store.get().removed ?? []).filter(({ baseUrl }) => !known.has(hostOf(baseUrl)))
  }

  restore(id: string): void {
    const site = this.store.get().removed?.find((one) => one.id === id)
    if (site) this.put(site)
  }

  remove(id: string): void {
    const { sites, removed = [], ...rest } = this.store.get(), gone = this.find(id)
    if (!gone) return
    this.store.save({ ...rest, ...withRemoved([gone, ...removed]), sites: sites.filter((site) => site !== gone) })
    this.made.delete(id)
    this.options.service.removeConnector(id)
  }
}

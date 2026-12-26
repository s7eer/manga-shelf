/**
 * Everything about sites beyond their connectors: the ready-made ones, the ones the reader
 * adds, where each of them is, and keeping the source service in step.
 *
 * The address of a site is the one somebody gave it, else the one in the list of sites
 * (shared/site-list.ts), else the one this version has. The addresses it had before are
 * noted, so what a library has from there goes along whichever of the three has changed.
 */
import { SITE_CATALOG } from '../shared/site-catalog'
import type { ListedSite, SiteList } from '../shared/site-list'
import { movedUrl, type SiteMove } from '../shared/site-moves'
import type { SiteCheck, SiteDefinition, SiteRecipe, SiteStep, SiteStepState } from '../shared/sites'
import { BUILT_IN_SOURCES, type SourceId } from '../shared/sources'
import { isHomeName } from './address-guard'
import { MOST_ADDRESSES, SiteStore, type StoredSite } from './site-store'
import { AddedSiteConnector, type AddedSiteOptions } from './sources/added-site'
import type { SourceConnector, SourceConnectorOptions } from './sources/base'
import { checkSite, siteOrigin } from './sources/detect-site'
import type { SourceService } from './sources/service'

type BuiltIn = (typeof BUILT_IN_SOURCES)[number]

export interface SiteManagerOptions {
  file: string
  /** With the connectors of its own at the addresses this version has. */
  service: SourceService
  connector: AddedSiteOptions
  /** One of those connectors at another address. */
  builtIn?: (id: BuiltIn, at: Pick<SourceConnectorOptions, 'mirrors' | 'former' | 'pictures'>) => SourceConnector
  /** The list of sites as it was last. */
  list?: SiteList | null
  /** False when a host points into this computer or the home network. */
  isPublicHost: (host: string) => Promise<boolean>
  /** Hosts of the built-in connectors, which need no adding. */
  builtInHosts: string[]
  /** A site has another address now. Without `former` ones somebody typed it, and everything that is there of the site goes along. */
  moved?: (move: Omit<SiteMove, 'former'> & { former?: string[] }) => void
}

/**
 * Where the sites were before their addresses were noted, which is since 1.9.7, the last one first. What a library
 * has from then lies there. A site that is new in a later version needs no line here.
 */
const EARLIER: Readonly<Record<string, readonly string[]>> = {
}

const readyMade = (id: string): SiteDefinition | undefined => SITE_CATALOG.find((site) => site.id === id)

/** A ready-made site with the name somebody gave it, or all of it as they have it when they gave it an address. */
function withOwn(ready: SiteDefinition, mine: StoredSite | undefined): StoredSite {
  if (!mine) return ready
  const isGiven = mine.baseUrl !== ready.baseUrl && (mine.given ?? !EARLIER[mine.id]?.includes(mine.baseUrl))
  return isGiven ? { ...mine, given: true } : { ...ready, name: mine.name }
}

/** A site that is built as before and only changed its address is read as before: the check does not find all that is known of it. */
const keepKnown = (old: SiteRecipe, found: SiteRecipe): SiteRecipe =>
  (old.works === found.works && old.list === found.list ? { ...old, ...found, search: found.search ?? old.search, index: found.index ?? old.index } : found)

const bare = (url: string): string => new URL(url).hostname.replace(/^www\./, '')

export class SiteManager {
  private readonly store: SiteStore
  private list: SiteList | null
  /** The connectors of this version, and the address each has for its site. */
  private readonly builtIn: ReadonlyMap<SourceId, string>
  /** What the connector of each site was made of: only one that would be another one is made anew. */
  private readonly made = new Map<string, string>()

  constructor(private readonly options: SiteManagerOptions) {
    this.store = new SiteStore(options.file)
    this.list = options.list ?? null
    this.builtIn = new Map(options.service.list().map((site) => [site.id, site.baseUrl]))
    this.connect()
  }

  /** What the person should hear about their sites, once. */
  takeNotice(): string | undefined {
    return this.store.takeNotice()
  }

  /** Ready-made sites that are not hidden, with the reader's own changes, then the added ones. One that did not move is read as this version reads it. */
  private active(): StoredSite[] {
    const { hidden } = this.store.get()
    return this.all().filter((site) => !hidden.includes(site.id))
  }

  private all(): StoredSite[] {
    const { sites } = this.store.get()
    return [...SITE_CATALOG.map((site) => withOwn(this.asListed(site), sites.find((mine) => mine.id === site.id))), ...sites.filter((site) => !readyMade(site.id))]
  }

  private listed(id: string): ListedSite | undefined {
    return this.list?.sites.find((site) => site.id === id)
  }

  /** A ready-made site as the list of sites has it, else as this version does. */
  private asListed(site: SiteDefinition): SiteDefinition {
    const { baseUrl = site.baseUrl, recipe = site.recipe } = this.listed(site.id) ?? {}
    return { ...site, baseUrl, recipe }
  }

  /** Where every site is, and where it was before: also the ones that were removed, whose works stay in the library. */
  places(): SiteMove[] {
    const { addresses = {} } = this.store.get()
    const builtIn = [...this.builtIn].map(([id, baseUrl]) => ({ id, baseUrl: this.listed(id)?.baseUrl ?? baseUrl }))
    return [...builtIn, ...this.all()].map(({ id, baseUrl }) => ({ id, baseUrl, former: (addresses[id] ?? EARLIER[id] ?? []).filter((old) => old !== baseUrl) }))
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

  /** What the list of sites says counts from now on. Answers with the sites that are somewhere else, or read in another way, because of it. */
  takeList(list: SiteList | null): SiteMove[] {
    const before = new Map(this.places().map(({ id, baseUrl }) => [id, baseUrl]))
    const made = new Map(this.made)
    this.list = list
    this.connect()
    const moves = this.places().filter(({ id, baseUrl }) => before.get(id) !== baseUrl || made.get(id) !== this.made.get(id))
    for (const move of moves) this.options.moved?.(move)
    return moves
  }

  /** Notes where the sites are, and has a connector for each that asks there. */
  private connect(): void {
    this.note()
    const { service, builtIn } = this.options
    for (const [id, own] of builtIn ? this.builtIn : []) {
      const { baseUrl = own } = this.listed(id) ?? {}
      const at = { mirrors: [baseUrl], ...this.beside(id) }
      if (baseUrl !== own || at.former.length || at.pictures || this.made.has(id)) this.make(id, at, () => builtIn!(id as BuiltIn, at))
    }
    const active = this.active()
    for (const site of active) this.register(site)
    // Somebody who gave a site an address of their own knows better than the list.
    service.closed = new Set((this.list?.gone ?? []).filter((id) => !active.find((site) => site.id === id)?.given))
  }

  private register(site: StoredSite): void {
    const at = this.beside(site.id)
    this.make(site.id, { site, at }, () => new AddedSiteConnector(site, { ...this.options.connector, ...at }))
  }

  /** What a connector has to know beside the address of its site. */
  private beside(id: string): { former: string[]; pictures?: string[] } {
    return { former: this.places().find((place) => place.id === id)?.former ?? [], pictures: this.listed(id)?.pictures }
  }

  private make(id: string, of: unknown, make: () => SourceConnector): void {
    const made = JSON.stringify(of)
    if (this.made.get(id) === made) return
    this.made.set(id, made)
    this.options.service.setConnector(make())
  }

  /** Writes down where each site is, when that has changed. */
  private note(): void {
    const { sites, hidden, addresses = {} } = this.store.get()
    const next = Object.fromEntries(this.places().map(({ id, baseUrl, former }) => [id, [baseUrl, ...former].slice(0, MOST_ADDRESSES)]))
    // An address that somebody gave a site, and that the list has too by now, is no longer only theirs: the site goes on with the list.
    const known = sites.map((site) => { const ready = site.given !== false && readyMade(site.id); return ready && this.asListed(ready).baseUrl === site.baseUrl ? { ...site, given: false } : site })
    if (Object.entries(next).every(([id, list]) => addresses[id]?.join() === list.join()) && known.every((site, index) => site === sites[index])) return
    try {
      this.store.save({ sites: known, hidden, addresses: { ...addresses, ...next } })
    } catch (error) {
      console.error('The addresses of the sites could not be noted', error)
    }
  }

  /** Sites that lie at home on purpose: their own address says so. A public name that leads home is not one of them. */
  homeSites(): string[] {
    return this.store.get().sites.flatMap(({ baseUrl }) => (isHomeName(new URL(baseUrl).hostname) ? [new URL(baseUrl).origin] : []))
  }

  /** Ready-made sites the reader removed, to offer them again. */
  hidden(): SiteDefinition[] {
    const { hidden } = this.store.get()
    return SITE_CATALOG.filter((site) => hidden.includes(site.id)).map((site) => this.asListed(site))
  }

  /** `moving`: the site this address is meant for. It may go back to one it had; as a new site, that one would take the place of the site that is here. */
  async check(address: string, onStep: (step: SiteStep, state: SiteStepState) => void, moving?: string): Promise<SiteCheck> {
    const origin = siteOrigin(address)
    if (!origin || !(await this.options.isPublicHost(new URL(origin).hostname))) return { ok: false, problem: 'bad-address', covers: [] }
    const here = new Set<string>(this.options.service.list().map((site) => site.id))
    const known = [...this.options.builtInHosts, ...this.places().filter((place) => here.has(place.id)).flatMap(({ id, baseUrl, former }) => (id === moving ? [baseUrl] : [baseUrl, ...former])).map(bare)]
    if (known.includes(bare(origin))) return { ok: false, problem: 'already-added', covers: [] }
    const result = await checkSite(address, this.options.connector, onStep)
    // The address can lead to a site that is here under another name.
    if (result.site && known.includes(bare(result.site.baseUrl))) return { ok: false, problem: 'already-added', covers: [] }
    const reader = result.site && new AddedSiteConnector(result.site, this.options.connector)
    if (reader) {
      const images = await Promise.all(result.covers.map((url) => reader.fetchImage(url).catch(() => null)))
      result.covers = images.flatMap((image) => (image ? [`data:${image.contentType.split(';')[0] || 'image/jpeg'};base64,${Buffer.from(image.bytes).toString('base64')}`] : []))
    }
    return result
  }

  add(site: SiteDefinition): void {
    const { sites, hidden, ...rest } = this.store.get()
    const ready = readyMade(site.id)
    const mine: StoredSite = ready ? { ...site, given: site.baseUrl !== this.asListed(ready).baseUrl } : site
    this.store.save({ ...rest, sites: [...sites.filter((other) => other.id !== site.id), mine], hidden: hidden.filter((id) => id !== site.id) })
    this.connect()
  }

  /** Bring back a removed ready-made site. */
  restore(id: string): void {
    const { sites, hidden, ...rest } = this.store.get()
    if (!readyMade(id)) return
    this.store.save({ ...rest, sites: sites.filter((other) => other.id !== id), hidden: hidden.filter((other) => other !== id) })
    this.connect()
  }

  rename(id: string, name: string): void {
    const site = this.active().find((entry) => entry.id === id)
    if (site && name.trim()) this.add({ ...site, name: name.trim().slice(0, 60) })
  }

  /** The site moved: same id, so follows and downloads stay with it. */
  move(id: string, found: SiteDefinition): void {
    const site = this.active().find((entry) => entry.id === id)
    if (!site) return
    this.add({ ...site, baseUrl: found.baseUrl, recipe: keepKnown(site.recipe, found.recipe) })
    this.options.moved?.({ id: site.id, baseUrl: found.baseUrl })
  }

  /** The sites of a backup: those that are not here can be used at once. `isFresh`: nobody has chosen anything here, so ready-made ones that were removed there go as well. */
  bringIn(raw: unknown, isFresh: boolean): void {
    this.store.bringIn(raw, isFresh)
    this.connect()
    for (const { id } of this.hidden()) {
      this.made.delete(id)
      this.options.service.removeConnector(id)
    }
  }

  remove(id: string): void {
    const { sites, hidden, ...rest } = this.store.get()
    this.store.save({ ...rest, sites: sites.filter((site) => site.id !== id), hidden: readyMade(id) ? [...new Set([...hidden, id])] : hidden })
    this.made.delete(id)
    this.options.service.removeConnector(id)
  }
}

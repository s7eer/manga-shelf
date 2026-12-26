/**
 * Everything about sites beyond the four built-in connectors: the ready-made
 * list, the ones the reader adds, and keeping the source service in step.
 */
import { SITE_CATALOG } from '../shared/site-catalog'
import type { SiteCheck, SiteDefinition, SiteRecipe, SiteStep, SiteStepState } from '../shared/sites'
import { isHomeName } from './address-guard'
import { SiteStore } from './site-store'
import { AddedSiteConnector, type AddedSiteOptions } from './sources/added-site'
import { checkSite, siteOrigin } from './sources/detect-site'
import type { SourceService } from './sources/service'

export interface SiteManagerOptions {
  file: string
  service: SourceService
  connector: AddedSiteOptions
  /** False when a host points into this computer or the home network. */
  isPublicHost: (host: string) => Promise<boolean>
  /** Hosts of the built-in connectors, which need no adding. */
  builtInHosts: string[]
  /** A site has another address now. */
  moved?: (id: string, baseUrl: string) => void
}

/** A site that is built as before and only changed its address is read as before: the check does not find all that is known of it. */
const keepKnown = (old: SiteRecipe, found: SiteRecipe): SiteRecipe =>
  (old.works === found.works && old.list === found.list ? { ...old, ...found, search: found.search ?? old.search, index: found.index ?? old.index } : found)

const bare = (url: string): string => new URL(url).hostname.replace(/^www\./, '')

export class SiteManager {
  private readonly store: SiteStore

  constructor(private readonly options: SiteManagerOptions) {
    this.store = new SiteStore(options.file)
    for (const site of this.active()) this.register(site)
  }

  /** What the person should hear about their sites, once. */
  takeNotice(): string | undefined {
    return this.store.takeNotice()
  }

  /** Ready-made sites that are not hidden, with the reader's own changes, then the added ones. One that did not move is read as this version reads it. */
  private active(): SiteDefinition[] {
    const { sites, hidden } = this.store.get()
    const own = new Map(sites.map((site) => [site.id, site]))
    const ready = SITE_CATALOG.filter((site) => !hidden.includes(site.id)).map((site) => {
      const mine = own.get(site.id)
      return mine?.baseUrl === site.baseUrl ? { ...site, name: mine.name } : mine ?? site
    })
    return [...ready, ...sites.filter((site) => !SITE_CATALOG.some((other) => other.id === site.id))]
  }

  private register(site: SiteDefinition): void {
    this.options.service.setConnector(new AddedSiteConnector(site, this.options.connector))
  }

  /** Sites that lie at home on purpose: their own address says so. A public name that leads home is not one of them. */
  homeSites(): string[] {
    return this.store.get().sites.flatMap(({ baseUrl }) => (isHomeName(new URL(baseUrl).hostname) ? [new URL(baseUrl).origin] : []))
  }

  /** Ready-made sites the reader removed, to offer them again. */
  hidden(): SiteDefinition[] {
    const { hidden } = this.store.get()
    return SITE_CATALOG.filter((site) => hidden.includes(site.id))
  }

  async check(address: string, onStep: (step: SiteStep, state: SiteStepState) => void): Promise<SiteCheck> {
    const origin = siteOrigin(address)
    if (!origin || !(await this.options.isPublicHost(new URL(origin).hostname))) return { ok: false, problem: 'bad-address', covers: [] }
    const known = [...this.options.builtInHosts, ...this.active().map((site) => bare(site.baseUrl))]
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
    const { sites, hidden } = this.store.get()
    this.store.save({ sites: [...sites.filter((other) => other.id !== site.id), site], hidden: hidden.filter((id) => id !== site.id) })
    this.register(site)
  }

  /** Bring back a removed ready-made site. */
  restore(id: string): void {
    const { sites, hidden } = this.store.get()
    const site = SITE_CATALOG.find((entry) => entry.id === id)
    if (!site) return
    this.store.save({ sites: sites.filter((other) => other.id !== id), hidden: hidden.filter((other) => other !== id) })
    this.register(site)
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
    this.options.moved?.(id, found.baseUrl)
  }

  /** The sites of a backup: those that are not here can be used at once. `isFresh`: nobody has chosen anything here, so ready-made ones that were removed there go as well. */
  bringIn(raw: unknown, isFresh: boolean): void {
    const added = new Set(this.store.bringIn(raw, isFresh).map(({ id }) => id))
    for (const site of this.active()) if (added.has(site.id)) this.register(site)
    for (const { id } of this.hidden()) this.options.service.removeConnector(id)
  }

  remove(id: string): void {
    const { sites, hidden } = this.store.get()
    const ready = SITE_CATALOG.some((site) => site.id === id)
    this.store.save({ sites: sites.filter((site) => site.id !== id), hidden: ready ? [...new Set([...hidden, id])] : hidden })
    this.options.service.removeConnector(id)
  }
}

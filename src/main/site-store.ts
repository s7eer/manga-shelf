/**
 * The sites the reader added, and which ready-made sites are hidden, in
 * userData/sites.json. A damaged file never blocks the app: entries that do not
 * check out are left out, and a copy of the list takes the place of one that
 * cannot be read (kept-file.ts).
 */
import { isSourceId } from '../shared/sources'
import type { PagePurpose, SiteDefinition, SiteRecipe } from '../shared/sites'
import { KeptFile } from './kept-file'
import { CarriedFields, type Shape } from './library-carry'
import { isWorkKind } from '../shared/kinds'

/** `given`: for a ready-made site, whether somebody gave it this address. If not, only its name is theirs. Up to 1.9.6 nobody noted it. */
export interface StoredSite extends SiteDefinition {
  given?: boolean
}

export interface StoredSites {
  sites: StoredSite[]
  /** Ready-made sites the reader removed. */
  hidden: string[]
  /** By site: its address, and behind it the ones it had before, the last one first. */
  addresses?: Record<string, string[]>
}

/** Addresses kept of one site. */
export const MOST_ADDRESSES = 8

/** What a later version notes about a site stays with it. A recipe is one value: learned anew, nothing of the old one belongs to it. */
const SHAPE: Shape = { names: () => ['sites'], list: { sites: { names: (site) => [`site ${String(site.id)}`] } }, skip: ['version'] }

const PURPOSES: PagePurpose[] = ['list', 'search', 'work', 'chapter']
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null)

function readList(raw: unknown): SiteRecipe['more'] | null {
  const { at, under, byViews } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const address = text(at, 300)
  return address?.startsWith('/') ? { at: address, ...(text(under, 100) ? { under: text(under, 100)! } : {}), ...(byViews === true ? { byViews: true as const } : {}) } : null
}

export function normalizeRecipe(raw: unknown): SiteRecipe | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const works = text(item.works, 200)
  if (!works) return null
  const list = text(item.list, 300)
  const search = text(item.search, 300)
  return {
    render: Array.isArray(item.render) ? PURPOSES.filter((purpose) => (item.render as unknown[]).includes(purpose)) : [],
    works,
    list: list?.includes('{n}') ? list : null,
    search: search?.includes('{q}') ? search : null,
    ...(text(item.index, 300) ? { index: text(item.index, 300)! } : {}),
    ...(text(item.home, 100) ? { home: text(item.home, 100)! } : {}),
    ...(text(item.newest, 100) ? { newest: text(item.newest, 100)! } : {}),
    ...(readList(item.more) ? { more: readList(item.more)! } : {}),
    ...(readList(item.popular) ? { popular: readList(item.popular)! } : {}),
    ...(isWorkKind(item.kind) ? { kind: item.kind } : {}),
    ...(typeof item.zone === 'string' && /^[+-]\d\d:\d\d$/.test(item.zone) ? { zone: item.zone } : {}),
    ...(text(item.tiny, 40) ? { tiny: text(item.tiny, 40)! } : {}),
    ...(text(item.coverAt, 300)?.startsWith('/') ? { coverAt: text(item.coverAt, 300)! } : {}),
    ...(item.dated === false ? { dated: false as const } : {}),
    ...(typeof item.firstPage === 'number' && Number.isInteger(item.firstPage) ? { firstPage: item.firstPage } : {}),
    ...(item.novels === true ? { novels: true as const } : {}),
    ...(item.comicsOnly === true ? { comicsOnly: true as const } : {})
  }
}

const isOrigin = (value: unknown): value is string => typeof value === 'string' && value.length <= 300 && /^https?:\/\/[^/]+$/.test(value) && URL.canParse(value)

export function normalizeSite(raw: unknown): StoredSite | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const recipe = normalizeRecipe(item.recipe)
  const name = text(item.name, 60)
  const baseUrl = text(item.baseUrl, 300)
  if (!recipe || !name || !isOrigin(baseUrl) || !isSourceId(item.id) || !item.id.startsWith('custom:')) return null
  return {
    id: item.id as SiteDefinition['id'], name, baseUrl,
    language: item.language === 'ar' || item.language === 'multi' ? item.language : 'en', recipe,
    ...(typeof item.given === 'boolean' ? { given: item.given } : {})
  }
}

function readAddresses(raw: unknown): Pick<StoredSites, 'addresses'> {
  const known = Object.entries(raw && typeof raw === 'object' ? raw : {}).flatMap(([id, list]): [string, string[]][] => {
    const own = Array.isArray(list) ? list.filter(isOrigin).slice(0, MOST_ADDRESSES) : []
    return isSourceId(id) && own.length ? [[id, own]] : []
  })
  return known.length ? { addresses: Object.fromEntries(known) } : {}
}

/** `became` notes which entry of the file is which site. */
export function normalizeSites(raw: unknown, became = new Map<object, object>()): StoredSites {
  const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const sites: StoredSite[] = []
  for (const value of Array.isArray(item.sites) ? item.sites : []) {
    const site = normalizeSite(value)
    if (!site || sites.some((other) => other.id === site.id)) continue
    sites.push(site)
    became.set(value as object, site)
  }
  return { sites, hidden: (Array.isArray(item.hidden) ? item.hidden : []).filter((id): id is string => isSourceId(id)), ...readAddresses(item.addresses) }
}

const isList = (raw: unknown): boolean => { const { sites, hidden } = (raw ?? {}) as Record<string, unknown>; return Array.isArray(sites) || Array.isArray(hidden) }

/** What both know of where a site was, the ones that are here first: works of the other one may still lie there. */
function joinAddresses(own: Record<string, string[]> = {}, theirs: Record<string, string[]> = {}): Record<string, string[]> {
  const joined = { ...own }
  for (const [id, list] of Object.entries(theirs)) joined[id] = [...new Set([...(own[id] ?? []), ...list])].slice(0, MOST_ADDRESSES)
  return joined
}

export class SiteStore {
  private readonly kept: KeptFile
  private data: StoredSites = { sites: [], hidden: [] }
  private carried = new CarriedFields()
  private lost: boolean

  constructor(file: string) {
    this.kept = new KeptFile(file, isList)
    const { raw, lost } = this.kept.readAtStart()
    if (raw !== undefined) this.take(raw)
    this.lost = lost
  }

  private take(raw: unknown): void {
    const became = new Map<object, object>()
    this.data = normalizeSites(raw, became)
    this.carried = new CarriedFields(raw, this.data, became, SHAPE)
  }

  /** What the person should hear about their sites, once. */
  takeNotice(): string | undefined {
    if (!this.lost) return undefined
    this.lost = false
    return 'The list of sites you added was damaged and could not be restored. Add them again in Sites.'
  }

  get(): StoredSites {
    return this.data
  }

  save(next: StoredSites): void {
    this.write(next)
    this.data = next
  }

  /**
   * The sites of a backup that are not here yet are added; answers with them. One that is here stays as it is here.
   * `withHidden`: ready-made sites that were removed there are removed here too, which only an empty app wants.
   */
  bringIn(raw: unknown, withHidden: boolean): SiteDefinition[] {
    const became = new Map<object, object>()
    const theirs = normalizeSites(raw, became)
    const known = new Set(this.data.sites.map(({ id }) => id))
    const added = theirs.sites.filter(({ id }) => !known.has(id))
    const hidden = withHidden ? theirs.hidden.filter((id) => !this.data.hidden.includes(id)) : []
    const addresses = joinAddresses(this.data.addresses, theirs.addresses)
    if (!added.length && !hidden.length && JSON.stringify(addresses) === JSON.stringify(this.data.addresses ?? {})) return []
    // Taken as if it had been read: from now on what a later version noted about them stays too.
    this.take(this.write({ sites: [...this.data.sites, ...added], hidden: [...this.data.hidden, ...hidden], addresses }, new CarriedFields(raw, theirs, became, SHAPE)))
    return added
  }

  /** Answers with all that was written, also what this version does not understand. */
  private write(next: StoredSites, others?: CarriedFields): StoredSites {
    const whole = structuredClone(next)
    this.carried.putBack(whole)
    others?.putBack(whole)
    this.kept.write({ version: 1, ...whole }, true)
    return whole
  }
}

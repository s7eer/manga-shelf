/**
 * The sites somebody has, and the lists of sites that are kept, in userData/sites.json.
 * A damaged file never blocks the app: entries that do not check out are left out,
 * and a copy of the list takes the place of one that cannot be read (kept-file.ts).
 */
import { ownRecipe, plainName } from '../shared/site-list'
import { isSourceId } from '../shared/sources'
import type { SiteDefinition } from '../shared/sites'
import { KeptFile } from './kept-file'
import { CarriedFields, type Shape } from './library-carry'
import { normalizeRecipe } from './site-recipe'

export { normalizeRecipe }

export interface StoredSite extends SiteDefinition {
  /** More hosts its pictures lie on, as a list of sites says. */
  pictures?: string[]
  /** It has closed for good, as somebody said. */
  closed?: true
  /** The entry of a list it was taken from (`markOf` in list-rows.ts): that one has nothing new to say. */
  taken?: string
}

/** A list of sites that is looked at again: where it lies, and what it calls itself. */
export interface KeptList {
  address: string
  name: string
}

export interface StoredSites {
  sites: StoredSite[]
  /** The ones that were removed, the last one first: a way to read a site is not found twice as well. */
  removed?: StoredSite[]
  /** By site: its address, and behind it the ones it had before, the last one first. */
  addresses?: Record<string, string[]>
  lists?: KeptList[]
  /** Every site there is stands in here. The list of an earlier version lacks the ones that it had of its own. */
  whole?: true
}

/** Addresses kept of one site. */
export const MOST_ADDRESSES = 8
export const MOST_LISTS = 20
export const MOST_REMOVED = 20
const MOST_PICTURES = 20

/** What a later version notes about a site stays with it. A recipe is one value: learned anew, nothing of the old one belongs to it. */
const SITE: Shape = { names: (site) => [`site ${String(site.id)}`] }
const SHAPE: Shape = { names: () => ['sites'], list: { sites: SITE, removed: SITE }, skip: ['version'] }

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null)

const isOrigin = (value: unknown): value is string => typeof value === 'string' && value.length <= 300 && /^https?:\/\/[^/]+$/.test(value) && URL.canParse(value)

const isHost = (value: unknown): value is string => typeof value === 'string' && value.length <= 253 && /^[a-z\d-]+(?:\.[a-z\d-]+)+$/.test(value)

export function normalizeSite(raw: unknown): StoredSite | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const name = plainName(item.name) ?? plainName(typeof item.id === 'string' ? item.id.replace(/^custom:/, '') : '')
  const baseUrl = text(item.baseUrl, 300)
  if (!name || !isOrigin(baseUrl) || !isSourceId(item.id)) return null
  const pictures = (Array.isArray(item.pictures) ? item.pictures : []).filter(isHost).slice(0, MOST_PICTURES)
  const known = normalizeRecipe(item.recipe)
  const recipe = known && (baseUrl.startsWith('https://') ? ownRecipe(known, baseUrl, pictures) : known)
  if (!recipe) return null
  return {
    id: item.id, name, baseUrl,
    language: item.language === 'ar' || item.language === 'multi' ? item.language : 'en', recipe,
    ...(pictures.length ? { pictures } : {}), ...(item.closed === true ? { closed: true as const } : {}),
    ...(typeof item.taken === 'string' && /^[a-f\d]{16}$/.test(item.taken) ? { taken: item.taken } : {})
  }
}

/** Over https, and without a name and a password in it. */
export function isListAddress(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000 || !URL.canParse(value)) return false
  const { protocol, username, password, port, href } = new URL(value)
  return protocol === 'https:' && !username && !password && !port && href === value
}

function readLists(raw: unknown): Pick<StoredSites, 'lists'> {
  const lists = new Map<string, KeptList>()
  for (const value of Array.isArray(raw) ? raw : []) {
    const { address, name } = (value ?? {}) as Record<string, unknown>
    if (isListAddress(address) && !lists.has(address)) lists.set(address, { address, name: plainName(name) ?? '' })
  }
  return lists.size ? { lists: [...lists.values()].slice(0, MOST_LISTS) } : {}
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
  const known = new Set<string>()
  const read = (list: unknown): StoredSite[] => (Array.isArray(list) ? list : []).flatMap((value) => {
    const site = normalizeSite(value)
    if (!site || known.has(site.id)) return []
    known.add(site.id)
    became.set(value as object, site)
    return [site]
  })
  const sites = read(item.sites), removed = read(item.removed).slice(0, MOST_REMOVED)
  return { sites, ...(removed.length ? { removed } : {}), ...readAddresses(item.addresses), ...readLists(item.lists), ...(item.whole === true ? { whole: true as const } : {}) }
}

/** The list of a version with sites of its own names those of them that somebody removed. Null for any other. */
function hiddenIn(raw: unknown): string[] | null {
  const { hidden, whole } = (raw ?? {}) as Record<string, unknown>
  return Array.isArray(hidden) && whole !== true ? hidden.filter(isSourceId) : null
}

const isList = (raw: unknown): boolean => Array.isArray((raw as Record<string, unknown> | null | undefined)?.sites)

/** What both know of where a site was, the ones that are here first: works of the other one may still lie there. */
function joinAddresses(own: Record<string, string[]> = {}, theirs: Record<string, string[]> = {}): Record<string, string[]> {
  const joined = { ...own }
  for (const [id, list] of Object.entries(theirs)) joined[id] = [...new Set([...(own[id] ?? []), ...list])].slice(0, MOST_ADDRESSES)
  return joined
}

export class SiteStore {
  private readonly kept: KeptFile
  private data: StoredSites = { sites: [] }
  private carried = new CarriedFields()
  private lost: boolean
  private earlier: string[] | null

  constructor(file: string) {
    this.kept = new KeptFile(file, isList)
    const { raw, lost } = this.kept.readAtStart()
    if (raw !== undefined) this.take(raw)
    this.earlier = hiddenIn(raw)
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
    return 'Your saved sites were damaged and could not be restored. Add them again in Sites.'
  }

  /** Once: this list, or that of a backup, is from a version with sites of its own, of which somebody removed these. */
  takeEarlier(): string[] | null {
    const { earlier } = this
    this.earlier = null
    return earlier
  }

  get(): StoredSites {
    return this.data
  }

  save(next: StoredSites): void {
    this.write(next)
    this.data = next
  }

  /** The sites and lists of a backup that are not here yet are added; answers with the sites. One that is here stays as it is here. */
  bringIn(raw: unknown): SiteDefinition[] {
    const became = new Map<object, object>(), hidden = hiddenIn(raw)
    if (hidden) this.earlier = [...this.earlier ?? [], ...hidden]
    const theirs = normalizeSites(raw, became)
    const known = new Set(this.data.sites.map(({ id }) => id))
    const added = theirs.sites.filter(({ id }) => !known.has(id))
    const addresses = joinAddresses(this.data.addresses, theirs.addresses), { lists = [] } = this.data
    const more = readLists([...lists, ...theirs.lists ?? []])
    if (!added.length && (more.lists?.length ?? 0) === lists.length && JSON.stringify(addresses) === JSON.stringify(this.data.addresses ?? {})) return []
    const sites = [...this.data.sites, ...added], here = new Set(sites.map(({ id }) => id))
    const removed = [...this.data.removed ?? [], ...theirs.removed ?? []].filter(({ id }) => !here.has(id)), whole = this.data.whole ?? theirs.whole
    // Taken as if it had been read: from now on what a later version noted about them stays too.
    this.take(this.write({ sites, ...(removed.length ? { removed } : {}), addresses, ...more, ...(whole ? { whole } : {}) }, new CarriedFields(raw, theirs, became, SHAPE)))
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

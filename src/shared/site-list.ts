/**
 * The list of sites: where the sites this app knows are today, how they are read, and which of them have closed. Somebody
 * looks after it (docs/site-list.md), so a site that moves is found again without a new version of the app. It holds data
 * only. What is wrong in it is left out, and the rest counts. main/site-list.ts asks for it, main/sites.ts goes by it.
 */
import type { SiteRecipe } from './sites'
import type { SourceId } from './sources'

/** A site that is somewhere else than this version says, or is read in another way. */
export interface ListedSite {
  id: SourceId
  /** Its address, written as the links on its own pages have it. */
  baseUrl: string
  /** More hosts its pictures lie on. */
  pictures?: string[]
  /** How it is read now. Only a site without a connector of its own has a recipe. */
  recipe?: SiteRecipe
}

export interface SiteList {
  /** The day of the last change, for people. */
  made: string
  sites: ListedSite[]
  /** Sites that have closed for good. */
  gone: SourceId[]
  /** What was left out and why, for whoever looks after the list. */
  skipped: string[]
}

export const SITE_LIST_LIMITS = { bytes: 200 * 1024, entries: 300, pictures: 20 }

/** What this version can do with an entry. */
export interface SiteListRules {
  /** Does it have this site? One that somebody added is none of them. */
  knows(id: string): id is SourceId
  /** The address of a public site without anything behind it, or null: "Add a site" goes by the same rule. */
  origin(address: string): string | null
  recipe(raw: unknown): SiteRecipe | null
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** "https://site.com" when that, or the same with a slash behind it, is what is written there. */
function secureOrigin(raw: unknown, { origin }: SiteListRules): string | null {
  const address = typeof raw === 'string' ? raw.replace(/\/$/, '').toLowerCase() : ''
  return address.startsWith('https://') && origin(address) === address ? address : null
}

/** An entry as it counts, or why it does not. */
function readSite(raw: unknown, rules: SiteListRules, skip: (why: string) => void): ListedSite | null {
  const { id, baseUrl, pictures, recipe } = isObject(raw) ? raw : {}
  if (typeof id !== 'string' || !rules.knows(id)) { skip(`${typeof id === 'string' ? id.slice(0, 80) : 'An entry without an id'}: not a site of this version`); return null }
  const address = secureOrigin(baseUrl, rules)
  if (!address) { skip(`${id}: its address is not the https address of a public site`); return null }
  const hosts = (Array.isArray(pictures) ? pictures : []).slice(0, SITE_LIST_LIMITS.pictures).flatMap((host: unknown) => {
    const place = typeof host === 'string' && !host.endsWith('/') ? secureOrigin(`https://${host}`, rules) : null
    if (!place) skip(`${id}: ${String(host).slice(0, 80)} is no host for pictures`)
    return place ? [place.slice('https://'.length)] : []
  })
  const site: ListedSite = { id, baseUrl: address, ...(hosts.length ? { pictures: hosts } : {}) }
  if (recipe === undefined) return site
  if (!id.startsWith('custom:')) { skip(`${id}: it has a connector of its own, so its recipe does not count`); return site }
  const known = rules.recipe(recipe)
  // The address may be useless without it.
  if (!known) { skip(`${id}: its recipe cannot be read`); return null }
  return { ...site, recipe: known }
}

/** The list out of an answer that was parsed, or null when it is none. The first entry of a site counts. */
export function readSiteList(raw: unknown, rules: SiteListRules): SiteList | null {
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.sites)) return null
  const skipped: string[] = []
  const skip = (why: string): void => { skipped.push(why) }
  const { entries } = SITE_LIST_LIMITS
  if (raw.sites.length > entries) skip(`Only the first ${entries} entries count`)
  const sites = new Map<SourceId, ListedSite>()
  for (const entry of raw.sites.slice(0, entries)) {
    const site = readSite(entry, rules, skip)
    if (!site) continue
    const twin = [...sites.values()].find((other) => other.id === site.id || other.baseUrl === site.baseUrl)
    if (twin) skip(twin.id === site.id ? `${site.id}: it is in the list twice` : `${site.id}: ${twin.id} has the same address`)
    else sites.set(site.id, site)
  }
  const gone = (Array.isArray(raw.gone) ? raw.gone : []).slice(0, entries).filter((id: unknown): id is SourceId => {
    const isKnown = typeof id === 'string' && rules.knows(id)
    if (!isKnown) skip(`${String(id).slice(0, 80)}: not a site of this version`)
    return isKnown
  })
  return { made: typeof raw.made === 'string' ? raw.made.slice(0, 40) : '', sites: [...sites.values()], gone: [...new Set(gone)], skipped }
}

/**
 * A list of sites: a file, or what lies at an address, that a person opens in "Add a site" (docs/site-list.md). It says where
 * sites are and how they are read, as data and nothing else. It comes from somebody else, so nothing in it is believed: what is
 * wrong is left out and named, and the rest counts. What the app does with a list: main/list-desk.ts.
 */
import type { SiteChapters, SiteList as RecipeList, SiteRecipe, SiteVolumes } from './sites'
import type { SourceId, SourceInfo } from './sources'

/** One site. Only its address has to be there: without a recipe the app works out itself how to read it. */
export interface ListedSite {
  id: SourceId
  /** Its address, written as the links on its own pages have it. */
  baseUrl: string
  name?: string
  language?: SourceInfo['language']
  /** More hosts its pictures lie on. */
  pictures?: string[]
  recipe?: SiteRecipe
}

export interface SiteList {
  /** What it calls itself; empty when it does not. */
  name: string
  /** The day of its last change, for people. */
  made: string
  sites: ListedSite[]
  /** Sites that have closed for good. */
  gone: SourceId[]
  /** What was left out and why, for whoever writes the list. */
  skipped: string[]
}

export const SITE_LIST_LIMITS = { bytes: 512 * 1024, entries: 300, pictures: 20, name: 60, skipped: 40 }

/** What this version can do with an entry. */
export interface SiteListRules {
  isId(id: string): id is SourceId
  /** The address of a public site without anything behind it, or null: "Add a site" goes by the same rule. */
  origin(address: string): string | null
  recipe(raw: unknown): SiteRecipe | null
}

/** other: no list at all. damaged: one that was cut off, or has a slip in it. newer: only a later version can read it. */
export type SiteListProblem = 'other' | 'damaged' | 'newer'
/** `line`: where the slip is, as far as that can be told. */
export type SiteListRead = { ok: true; list: SiteList } | { ok: false; problem: SiteListProblem; line?: number }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/* ---------- names ---------- */

/** What nobody sees, and what turns a line around: a name must not be able to look like another one. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]+/g

/** A name as one plain line that is not too long, or null when nothing of it can be read. */
export function plainName(value: unknown, most: number = SITE_LIST_LIMITS.name): string | null {
  if (typeof value !== 'string') return null
  const name = value.slice(0, 1000).replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim().slice(0, most).replace(/[\ud800-\udbff]$/, '').trim()
  return /[\p{L}\p{N}]/u.test(name) ? name : null
}

/** For a sentence about the list: short, and in one line. */
const quoted = (value: unknown): string => `“${plainName(typeof value === 'object' ? '' : String(value), 50) ?? '…'}”`

/* ---------- addresses ---------- */

export const hostOf = (address: string): string => new URL(address).hostname.replace(/^www\./, '')

/** "https://site.com" when that, or the same with a slash behind it, is what is written there. */
const secureOrigin = (raw: unknown, { origin }: SiteListRules): string | null =>
  (typeof raw === 'string' && /^https:\/\/[^/\\?#@:]+\/?$/i.test(raw.trim()) ? origin(raw) : null)

/** Kinds of address that lead somewhere, and not to a page of the site. "Popular: today" is a heading. */
const ELSEWHERE = /^(?:https?|wss?|ftp|file|data|blob|filesystem|javascript|about|chrome|devtools|manga|view-source):$/
/** What the key of one person is called in an address. "keyword" is none, and "accessToken" is one. */
const KEY = /(?:^|[_-])(?:token|csrf|(?:wp)?nonce|(?:php|j|asp)?sess(?:ion)?(?:id)?|sid|auth|secret|passw(?:or)?d|(?:api|access)?_?key|sig(?:nature)?|jwt)(?:$|[_-])/i
const isKey = (name: string): boolean => KEY.test(name.replace(/([a-z\d])(?=[A-Z])/g, '$1_'))
/** Stands in for what is only known later: the words of a search, the number of a page. */
const FILLED = 'x1'

/** Where pictures lie. These may also lead to a host that the entry names for its pictures. */
const PICTURES_AT: readonly string[] = ['coverAt', 'pageAt']
/** Words in a recipe, which are no address: "Popular: today" stands over a list. */
const WORDS: readonly string[] = ['under', 'newest', 'nameMark', 'tiny', 'full', 'steady', 'kind', 'zone', 'searchWords', 'send', 'data', 'volume', 'language', 'file', 'render'] satisfies (keyof SiteRecipe | keyof RecipeList | keyof SiteChapters | keyof SiteVolumes)[]

/** What is wrong with an address in a recipe, or null. Every one has to belong to the site itself, or to a name below it: nobody else is told what is looked for there. */
function whyNot(value: string, baseUrl: string, also: readonly string[], isAddress: boolean): string | null {
  const own = hostOf(baseUrl), filled = value.replace(/\{[^{}]*\}/g, (place) => (place === '{host}' ? own : place === '{url}' ? `${baseUrl}/${FILLED}` : FILLED))
  let url: URL
  try {
    url = new URL(filled, `${baseUrl}/`)
  } catch {
    return 'is not an address'
  }
  if (url.protocol !== 'https:') return isAddress || ELSEWHERE.test(url.protocol) ? 'does not begin with https://' : null
  // Behind the "?" of an address, or by themselves where they are sent along with one.
  const pairs = [...new URLSearchParams(filled.replace(/^[^?]*\?/, ''))]
  if (url.username || url.password || pairs.some(([name, given]) => given && !given.includes(FILLED) && isKey(name))) return 'contains a password or key'
  const host = hostOf(url.href)
  return !url.port && [own, ...also].some((one) => host === one || host.endsWith(`.${one}`)) ? null : `leads to ${url.host}, which is another site`
}

/** Every text in a field, and whether it is an address. */
const textsIn = (value: unknown, isAddress: boolean): [text: string, isAddress: boolean][] =>
  (typeof value === 'string' ? [[value, isAddress]] : typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([name, inner]) => textsIn(inner, isAddress && !WORDS.includes(name))) : [])

/** A recipe without the addresses that do not belong to its site. `pictures`: more hosts of its pictures. `say`: which of them, and why. Null when nothing of use is left. */
export function ownRecipe(recipe: SiteRecipe, baseUrl: string, pictures: readonly string[] = [], say: (why: string) => void = () => {}): SiteRecipe | null {
  const kept = Object.entries(recipe).map(([field, value]): [string, unknown] => {
    const why = textsIn(value, !WORDS.includes(field)).map(([text, isAddress]) => whyNot(text, baseUrl, PICTURES_AT.includes(field) ? pictures : [], isAddress)).find((found) => found !== null)
    if (why) say(`“${field}” in its recipe ${why}`)
    // A site without a list or a search says so with null.
    return [field, why ? (field === 'list' || field === 'search' ? null : undefined) : value]
  })
  const own = Object.fromEntries(kept.filter(([, value]) => value !== undefined)) as unknown as SiteRecipe
  return own.works ? own : null
}

/* ---------- reading ---------- */

function readRecipe(raw: unknown, baseUrl: string, pictures: readonly string[], rules: SiteListRules, say: (why: string) => void): SiteRecipe | null {
  const known = rules.recipe(raw)
  if (!known) { say('its recipe cannot be read, so the app works it out'); return null }
  // A slip of the pen, or something only a later version can do. What says nothing need not be known.
  const strange = Object.entries(raw as object).filter(([field, value]) => (known[field as keyof SiteRecipe] ?? null) === null && value !== null && value !== false && value !== '').map(([field]) => field)
  if (strange.length) say(`${strange.slice(0, 5).map(quoted).join(', ')} in its recipe cannot be used`)
  return ownRecipe(known, baseUrl, pictures, say)
}

const LANGUAGES: readonly unknown[] = ['ar', 'en', 'multi'] satisfies SourceInfo['language'][]

/** An entry as it counts, or null. */
function readSite(raw: unknown, place: number, rules: SiteListRules, skip: (why: string) => void): ListedSite | null {
  const { id, baseUrl, name, language, pictures, recipe } = isObject(raw) ? raw : {}
  const address = secureOrigin(baseUrl, rules)
  const called = plainName(name)
  const say = (why: string): void => skip(`${called ?? (address ? hostOf(address) : `Entry ${place}`)}: ${why}`)
  if (!isObject(raw)) { say('it is not a site'); return null }
  if (!address) { say(baseUrl === undefined ? 'it has no address' : `${quoted(baseUrl)} is not a public https address`); return null }
  if (id !== undefined && !(typeof id === 'string' && rules.isId(id))) say(`${quoted(id)} is not an id, so the site goes by its address`)
  const own = typeof id === 'string' && rules.isId(id) ? id : `custom:${hostOf(address)}`
  if (!rules.isId(own)) { say('its address cannot be used'); return null }
  if (name !== undefined && !called) say('its name cannot be read')
  if (language !== undefined && !LANGUAGES.includes(language)) say(`${quoted(language)} is not a language here: use ar, en or multi`)
  const hosts = (Array.isArray(pictures) ? pictures : []).slice(0, SITE_LIST_LIMITS.pictures).flatMap((host: unknown) => {
    const found = typeof host === 'string' && !host.endsWith('/') ? secureOrigin(`https://${host}`, rules) : null
    if (!found) say(`${quoted(host)} is not a host for pictures`)
    return found ? [found.slice('https://'.length)] : []
  })
  const known = recipe === undefined || recipe === null ? null : readRecipe(recipe, address, hosts, rules, say)
  return {
    id: own, baseUrl: address, ...(called ? { name: called } : {}), ...(LANGUAGES.includes(language) ? { language: language as ListedSite['language'] } : {}),
    ...(hosts.length ? { pictures: [...new Set(hosts)] } : {}), ...(known ? { recipe: known } : {})
  }
}

/** The line in which the text stops being JSON. */
function lineOf(error: unknown, text: string): { line?: number } {
  const said = error instanceof Error ? error.message : ''
  const line = /\(line (\d+) /.exec(said)?.[1], position = /position (\d+)/.exec(said)?.[1]
  if (line) return { line: Number(line) }
  if (position) return { line: text.slice(0, Number(position)).split('\n').length }
  // It ends too early.
  return /unexpected end/i.test(said) ? { line: text.trimEnd().split('\n').length } : {}
}

/** The list in this text. The first entry of a site counts. */
export function readSiteList(text: string, rules: SiteListRules): SiteListRead {
  const plain = text.replace(/^\ufeff/, '')
  let raw: unknown
  try {
    raw = JSON.parse(plain)
  } catch (error) {
    return plain.trimStart().startsWith('{') ? { ok: false, problem: 'damaged', ...lineOf(error, plain) } : { ok: false, problem: 'other' }
  }
  if (!isObject(raw) || !Array.isArray(raw.sites) || !Number.isInteger(raw.version) || Number(raw.version) < 1) return { ok: false, problem: 'other' }
  if (Number(raw.version) > 1) return { ok: false, problem: 'newer' }

  const { entries, skipped: most } = SITE_LIST_LIMITS
  const skipped: string[] = []
  const skip = (why: string): void => { skipped.push(why) }
  if (raw.sites.length > entries) skip(`Only the first ${entries} sites count`)
  const sites = new Map<SourceId, ListedSite>()
  for (const [index, entry] of raw.sites.slice(0, entries).entries()) {
    const site = readSite(entry, index + 1, rules, skip)
    if (!site) continue
    const twin = [...sites.values()].find((other) => other.id === site.id || hostOf(other.baseUrl) === hostOf(site.baseUrl))
    const called = ({ name, baseUrl }: ListedSite): string => name ?? hostOf(baseUrl)
    if (twin) skip(twin.id === site.id ? `${called(site)}: it is in the list twice; the first one is used` : `${called(site)}: ${called(twin)} has the same address`)
    else sites.set(site.id, site)
  }
  const gone = (Array.isArray(raw.gone) ? raw.gone : []).slice(0, entries).flatMap((given: unknown): SourceId[] => {
    // The id of the site, or where it was.
    const address = typeof given === 'string' ? secureOrigin(given.replace(/^(?!https:\/\/)/i, 'https://'), rules) : null
    const id = [given, address && `custom:${hostOf(address)}`].find((one) => typeof one === 'string' && rules.isId(one))
    if (!id) skip(`${quoted(given)} under “gone” is not a site`)
    return id ? [id] : []
  })
  return {
    ok: true,
    list: {
      name: plainName(raw.name) ?? '', made: plainName(raw.made, 40) ?? '', sites: [...sites.values()], gone: [...new Set(gone)].filter((id) => !sites.has(id)),
      skipped: skipped.length > most ? [...skipped.slice(0, most), `And ${skipped.length - most} more`] : skipped
    }
  }
}

/* ---------- writing ---------- */

/** A list as a file: every site in a line of its own, so that somebody can read it. Each field is named here, so nothing else gets into it. */
export function writeSiteList(sites: readonly ListedSite[]): string {
  const lines = sites.map(({ id, name, language, baseUrl, pictures, recipe }) => {
    const own = recipe && ownRecipe(recipe, baseUrl, pictures)
    return `    ${JSON.stringify({ id, name, language, baseUrl, ...(pictures?.length ? { pictures } : {}), ...(own ? { recipe: own } : {}) })}`
  })
  return `{\n  "version": 1,\n  "sites": [\n${lines.join(',\n')}\n  ]\n}\n`
}

/** A list of sites laid beside the ones that are here: what is new in it, and what it says otherwise. Pure. */
import { createHash } from 'node:crypto'
import type { ListedRow, ListOffer } from '../shared/list-look'
import type { MissingSite } from '../shared/missing-sites'
import { hostOf, ownRecipe, type ListedSite, type SiteList } from '../shared/site-list'
import type { SiteRecipe } from '../shared/sites'
import type { SourceInfo } from '../shared/sources'
import { normalizeRecipe } from './site-store'
import { ownForm } from './sources/addresses'

/** A site that is here. */
export interface OwnSite {
  id: string
  name: string
  baseUrl: string
  language: SourceInfo['language']
  novels?: boolean
  /** The names of all its addresses, today and before. */
  hosts: readonly string[]
  recipe: SiteRecipe
  pictures?: readonly string[]
  closed?: true
  /** The entry it was taken from. */
  taken?: string
}

/** Another word of a list about a site has another mark. */
export const markOf = (said: ListedSite | string): string => createHash('sha1').update(typeof said === 'string' ? `closed ${said}` : JSON.stringify(said)).digest('hex').slice(0, 16)

/** Which of the sites here an entry means: by its id, or by an address the site has or had. */
export const ownOf = (listed: ListedSite, own: readonly OwnSite[]): OwnSite | undefined =>
  own.find(({ id }) => id === listed.id) ?? own.find(({ baseUrl }) => hostOf(baseUrl) === hostOf(listed.baseUrl)) ?? own.find(({ hosts }) => hosts.includes(hostOf(listed.baseUrl)))

/** A recipe as a list can say it, to compare two of them. An address that is written whole is a place on its site, like any other. */
function said({ recipe, baseUrl, pictures }: Pick<ListedSite | OwnSite, 'recipe' | 'baseUrl' | 'pictures'>): string {
  const known = normalizeRecipe(recipe)
  return JSON.stringify(known && ownRecipe(known, baseUrl, pictures), (_, value: unknown) => (typeof value === 'string' && /^https?:/i.test(value) ? ownForm(value, baseUrl) : value))
}

function otherWord(listed: ListedSite, mine: OwnSite, own: readonly OwnSite[]): Pick<ListedRow, 'state' | 'also'> {
  const host = hostOf(listed.baseUrl)
  // Where another site of theirs is, this one is not: the entry was copied and never finished.
  if (mine.taken === markOf(listed) || own.some(({ id, baseUrl }) => id !== mine.id && hostOf(baseUrl) === host)) return { state: 'here' }
  const isOther = !!listed.recipe && said(listed) !== said(mine)
  return host !== hostOf(mine.baseUrl) ? { state: 'address', ...(isOther ? { also: 'reading' as const } : {}) } : { state: isOther ? 'reading' : 'here' }
}

export interface MarkedRow extends ListedRow {
  mark: string
}

/** Every site of the list, in its order, and behind them those of the sites here that it calls closed. `missing`: sites that only works of the library know. These would go along to where the list has theirs. */
export function rowsOf(list: SiteList, own: readonly OwnSite[], missing: readonly MissingSite[] = []): MarkedRow[] {
  const rows = list.sites.map((listed): MarkedRow => {
    const mine = ownOf(listed, own), host = hostOf(listed.baseUrl), first = listed.id.startsWith('custom:') ? listed.id.slice('custom:'.length).replace(/^www\./, '') : host
    const language = listed.language ?? mine?.language, novels = listed.recipe ? listed.recipe.novels : mine?.novels
    const shown = { id: listed.id, host, ...(language ? { language } : {}), ...(novels ? { novels: true as const } : {}), mark: markOf(listed) }
    if (!mine) {
      const known = missing.find(({ id }) => id === listed.id)?.addresses.map(hostOf) ?? [], before = known.length ? (known.includes(host) ? host : known[0]) : first
      return { ...shown, name: listed.name ?? host, state: 'new', ...(before !== host ? { from: before } : {}) }
    }
    const other = otherWord(listed, mine, own)
    return { ...shown, name: mine.name, ...other, ...(other.state === 'address' ? { from: hostOf(mine.baseUrl) } : {}) }
  })
  // Two entries can mean one site here, by its id and by an address it had. The first one speaks for it.
  const meant = new Set<string>()
  for (const [index, listed] of list.sites.entries()) {
    const id = ownOf(listed, own)?.id
    if (id && meant.has(id)) { rows[index].state = 'here'; delete rows[index].from; delete rows[index].also }
    if (id) meant.add(id)
  }
  const closed = own.filter(({ id, baseUrl, closed: isClosed }) => !isClosed && !meant.has(id) && list.gone.some((gone) => gone === id || gone === `custom:${hostOf(baseUrl)}`))
  return [...rows, ...closed.map(({ id, name, baseUrl, language, novels }): MarkedRow => ({ id, name, host: hostOf(baseUrl), language, ...(novels ? { novels: true as const } : {}), state: 'closed', mark: markOf(id) }))]
}

/** What the list offers for sites that are here, by the ids they have here. */
export function offersOf(list: SiteList, own: readonly OwnSite[]): ListOffer[] {
  return rowsOf(list, own).flatMap(({ id, state, host }): ListOffer[] => {
    if (state === 'new' || state === 'here') return []
    const listed = list.sites.find((site) => site.id === id), mine = listed ? ownOf(listed, own)?.id : id
    return mine ? [{ id: mine, row: id, other: state, ...(state === 'address' ? { to: host } : {}) }] : []
  })
}

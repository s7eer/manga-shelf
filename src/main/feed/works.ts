/**
 * Each work once, whatever its sites call it. Two entries are one work when the table knows both under one number, or when
 * one bears the title or another name of the other. A comic and a novel are never one work, and neither are two that their
 * sites call by different kinds. The result only depends on what is listed, not on which site answered first. Pure.
 */
import type { WorkKind } from '../../shared/kinds'
import type { SourceId } from '../../shared/sources'
import { workKey } from '../../shared/title-key'
import { isExplicitTitle } from '../content-filter'
import { isOtherKind, lookupKeys, type KnownWork, type Match, type WorksTable } from './known-works'
import { otherNames, plainName } from './names'
import { reached, type Listed } from './site-lists'

/** An entry of a site with what its names tell. */
export interface Entry {
  item: Listed
  known: KnownWork | null
  /** The works that go by the name it was found by. */
  shares: readonly KnownWork[]
  /** On the list of blocked titles. The lists of the sites are cleaned of them, but one from the disk can be older than the list. */
  blocked: boolean
  novel: boolean
  /** What its site calls it, where that proves something. */
  kind: WorkKind | null
  title: string
  names: string[]
  /** What it is looked up by in a table (known-works.ts). */
  keys: readonly string[]
}

export interface Work {
  /** The same tomorrow: the number of the work in a table, or its title. */
  id: string
  novel: boolean
  known: KnownWork | null
  /** In the order of the sites. One site can have it twice: in colour, or made anew. */
  entries: Entry[]
  /** How many sites have it among their most read, and its best place there: 0 is the first. */
  mostRead: number
  bestPlace: number
}

export interface SiteWorks {
  works: readonly Listed[]
  /** Addresses of its most read works, the first of them first. */
  mostRead: readonly string[]
}

/** Shorter names than this are the short names of many works. A sign of Chinese or Japanese says more than a letter. */
const tellsApart = (key: string): boolean => key.length >= 6 || (key.length >= 3 && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(key))

/** Two titles of the length of a sentence that begin alike for so many letters are one: sites cut them short, or translate one word otherwise. */
const SAME_START = 40

/** The work that is meant, and the others of its name. Many sites write "manga" on everything, so a kind that proves nothing does not keep it from being found. */
function lookedUp(table: WorksTable, { keys, novel, kind, item }: Pick<Entry, 'keys' | 'novel' | 'kind' | 'item'>): Pick<Entry, 'known' | 'shares'> {
  const match: Match | null = novel ? null : table.findByKeys(keys, item.kind) ?? (kind ? null : table.findByKeys(keys))
  return { known: match?.work ?? null, shares: match?.all ?? [] }
}

/** What the names of one entry tell. Works are looked up in the table once for each entry (see `reader`). `isSure`: its site means it when it says "manga"; many write that on everything. */
export function readEntry(item: Listed, table: WorksTable, isSure = false): Entry {
  const novel = item.kind === 'novel'
  const others = otherNames(item)
  const sure = item.kind === 'manga' && !isSure ? undefined : item.kind
  const title = workKey(item.title) || item.url
  const told = { item, novel, kind: sure ?? null, keys: lookupKeys(item.title, others) }
  return {
    ...told, ...lookedUp(table, told), blocked: isExplicitTitle(item.title), title,
    // For a title that is shorter than that, its beginning is the title itself.
    names: [...new Set([...[plainName(item.title), ...others].map(workKey), title.slice(0, SAME_START)])].filter((key) => key !== title && tellsApart(key))
  }
}

/** Entries that are remembered: more than a hundred sites have on their lists. Read anew at every answer of a site they would hold up the app. */
const MOST_KEPT = 60_000

/** Reads entries, and remembers them: the lists are put together anew whenever something comes. When the table has learned something they are looked up in it anew. */
export function reader(table: WorksTable, isSure: (site: SourceId) => boolean = () => false): (item: Listed) => Entry {
  const kept = new Map<string, { entry: Entry; version: number }>()
  return (item) => {
    const { entry: before, version } = kept.get(item.url) ?? {}
    const same = before && before.item.title === item.title && before.item.kind === item.kind && before.item.names?.length === item.names?.length
    const entry = same ? { ...before, item, ...(version === table.version ? {} : lookedUp(table, before)) } : readEntry(item, table, isSure(item.sourceId))
    if (kept.size > MOST_KEPT) kept.clear()
    kept.set(item.url, { entry, version: table.version })
    return entry
  }
}

/** With so many readers a work is translated as far as it goes. */
const FAMOUS = 10_000
/** Chapter 13 of "Yotsuba to!" can come today: some sites put old chapters up anew. It is no news. */
const isOld = ({ item }: Entry, known: KnownWork | null): boolean => !!item.atLeast && !!known && known.readers >= FAMOUS && reached(item) > 0 && reached(item) < item.atLeast
const withoutChapter = (entry: Entry): Entry => {
  const { latestAt, time, ...item } = entry.item
  return { ...entry, item: { ...item, latestChapter: null } }
}

interface Group { entries: Entry[]; known: KnownWork | null; kind: WorkKind | null; novel: boolean; into?: Group }
const root = (group: Group): Group => (group.into ? root(group.into) : group)
const has = (group: Group, site: SourceId, title?: string): boolean => group.entries.some((entry) => entry.item.sourceId === site && entry.title !== title)

/** `learning`: which works are known grows while the page stands, so a work goes by its title there: with its number it would be another one from one moment to the next. */
export function joinWorks(sites: readonly SiteWorks[], read: (item: Listed) => Entry, learning = false): Work[] {
  const groups: Group[] = []
  const byNumber = new Map<number, Group>()
  const byName = new Map<string, Group[]>()
  const keysOf = (entry: Entry): string[] => [entry.title, ...entry.names].map((key) => (entry.novel ? `novel ${key}` : key))
  const start = (entry: Entry): Group => { const group: Group = { entries: [], known: entry.known, kind: entry.known?.kind ?? null, novel: entry.novel }; groups.push(group); return group }
  const put = (group: Group, entry: Entry): void => {
    group.entries.push(entry)
    if (!group.kind || group.kind === 'comic') group.kind = entry.kind ?? group.kind
  }
  const name = (group: Group, entry: Entry): void => {
    for (const key of keysOf(entry)) { const list = byName.get(key); if (!list) byName.set(key, [group]); else if (!list.some((one) => root(one) === group)) list.push(group) }
  }

  const all = sites.flatMap((site) => site.works.map(read))
  for (const entry of all) {
    if (!entry.known) continue
    const group = byNumber.get(entry.known.number) ?? start(entry)
    byNumber.set(entry.known.number, group)
    put(group, entry)
  }
  for (const group of groups) for (const entry of group.entries) name(group, entry)
  for (const entry of all) {
    if (entry.known) continue
    let mine: Group | null = null
    for (const key of keysOf(entry)) for (const found of byName.get(key) ?? []) {
      const group = root(found)
      const kind = mine?.kind ?? entry.kind
      if (group === mine || (group.kind && kind && isOtherKind(group.kind, kind, entry.title))) continue
      if (!mine) {
        // Two works of one site are two works, unless they bear the same title.
        if (has(group, entry.item.sourceId, entry.title)) continue
        put(group, entry)
        mine = group
      } else if (!(mine.known && group.known) && !mine.entries.some((one) => has(group, one.item.sourceId))) {
        const [first, second]: Group[] = groups.indexOf(mine) < groups.indexOf(group) ? [mine, group] : [group, mine]
        first.entries.push(...second.entries)
        first.known ??= second.known
        first.kind ??= second.kind
        second.into = first
        mine = first
      }
    }
    if (!mine) { mine = start(entry); put(mine, entry) }
    name(mine, entry)
  }

  const places = new Map<string, { site: number; at: number }>()
  sites.forEach(({ mostRead }, site) => mostRead.forEach((url, at) => { if (!places.has(url)) places.set(url, { site, at }) }))
  const order = new Map(all.map((entry, at) => [entry, at]))
  const taken = new Set<string>()
  const only = (id: string, more: readonly string[]): string => { const free = [id, ...more.map((one) => `${id} ${one}`)].find((one) => !taken.has(one)) ?? `${id} ${taken.size}`; taken.add(free); return free }
  return groups.filter((group) => !group.into).map((group): Work => {
    const entries = group.entries.sort((a, b) => order.get(a)! - order.get(b)!).map((entry) => (isOld(entry, group.known) ? withoutChapter(entry) : entry))
    const { title, item } = entries[0]
    const read = entries.flatMap((entry) => places.get(entry.item.url) ?? [])
    return {
      id: group.known && !learning ? only(`w${group.known.number.toString(36)}`, []) : only(`${group.novel ? 'n' : 't'} ${title.slice(0, 160)}`, [...(group.kind ? [group.kind] : []), item.sourceId]),
      novel: group.novel, known: group.known, entries,
      mostRead: new Set(read.map((place) => place.site)).size, bestPlace: Math.min(Infinity, ...read.map((place) => place.at))
    }
  })
}

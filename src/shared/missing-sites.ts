/**
 * Sites that works of a library come from, and that are not among the sites one has: they were removed, or never came along from
 * an earlier version or another computer. Whoever adds one again has its works back: they know it by its id.
 */
import type { SourceId } from './sources'
import type { Library } from './types'

/** Why sites are missing that nobody removed. */
export type SitesLeft = 'earlier' | 'damaged'

export interface MissingSite {
  id: SourceId
  /** Where its works lie, the address with the most of them first. */
  addresses: string[]
  works: number
}

/** "http://www.site.com/x" is a page of "site.com". */
const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }
const originOf = (url: string): string | null => { try { const { protocol, origin } = new URL(url); return /^https?:$/.test(protocol) ? origin : null } catch { return null } }

/** The ones with the most works first. `isHere`: whether one has this site. */
export function missingSites({ series, followed }: Pick<Library, 'series' | 'followed'>, isHere: (id: SourceId) => boolean): MissingSite[] {
  const works = new Map([...series.flatMap(({ web }) => web ?? []), ...followed].map(({ sourceId, url }) => [url, sourceId]))
  const sites = new Map<SourceId, Map<string, number>>()
  for (const [url, id] of works) {
    const origin = isHere(id) ? null : originOf(url)
    if (!origin) continue
    const known = sites.get(id) ?? new Map<string, number>()
    sites.set(id, known.set(origin, (known.get(origin) ?? 0) + 1))
  }
  return [...sites].map(([id, known]) => ({ id, addresses: [...known].sort(([, a], [, b]) => b - a).map(([origin]) => origin), works: [...known.values()].reduce((sum, count) => sum + count, 0) }))
    .sort((a, b) => b.works - a.works)
}

/** A library whose works go by the ids of the sites one has. A site that was added by its address can have another id than the works from there know. The very same library when all is well. */
export function withOwnSites(library: Library, own: readonly { id: SourceId; hosts: readonly string[] }[]): Library {
  const here = new Set(own.map(({ id }) => id)), byHost = new Map(own.flatMap(({ id, hosts }) => hosts.map((host) => [host, id] as const)))
  let changed = false
  const meant = <T extends { sourceId: SourceId }>(entry: T, url: string): T => {
    const id = here.has(entry.sourceId) ? undefined : byHost.get(hostOf(url))
    if (!id) return entry
    changed = true
    return { ...entry, sourceId: id }
  }
  const next = {
    ...library, followed: library.followed.map((work) => meant(work, work.url)), news: library.news.map((entry) => meant(entry, entry.work)),
    series: library.series.map((series) => { const web = series.web && meant(series.web, series.web.url); return web === series.web ? series : { ...series, web } })
  }
  return changed ? next : library
}

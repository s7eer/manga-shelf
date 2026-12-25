/** The person's own works as the calendar sees them: all their names, the site they are read on, and where a press on one leads. Pure, no React. */
import type { AniListMetadata } from '../../../shared/anilist'
import type { Reminder } from '../../../shared/calendar/reminders'
import { allNames, type CalendarWork } from '../../../shared/calendar/work'
import { isNovel } from '../../../shared/kinds'
import { lastReadFirst } from '../../../shared/last-read'
import type { SourceId } from '../../../shared/sources'
import { nameKey } from '../../../shared/title-key'
import type { Library, Series } from '../../../shared/types'
import { isShelved, nameFromUrl } from '../../../shared/web-series'
import { namesOf } from '../library/work-facts'

export interface OwnWork {
  /** The series' id, or the page of a work that is only followed. */
  key: string
  title: string
  names: string[]
  /** AniList's number. Null = not known yet, or it knows no such work. */
  id: number | null
  series: Series | null
  thumbnail: string | null
  /** On the shelf or followed. False = it was only opened once: a search finds it, "Yours" leaves it out. */
  kept: boolean
  /** The site it is read on. */
  site: { id: SourceId; url: string } | null
  /** New chapters of it are looked for there: it is kept, and its page is still to be had. Then the chapter itself is what counts (placesOf). */
  watched: boolean
  /** Its own page. */
  route: { name: 'shelf'; seriesId: string } | { name: 'source-manga'; sourceId: SourceId; url: string }
}

/**
 * The library and the followed works, without novels: those have no days, and the names of their manga. `named`: works the
 * library has no AniList entry for, and what a look at AniList found. `isThere`: is this page of a site still to be had?
 */
export function ownWorks(library: Pick<Library, 'series' | 'followed'>, named: ReadonlyMap<string, number | null> = new Map(), isThere: (site: SourceId, page: string) => boolean = () => true): OwnWork[] {
  const works = library.series.filter((series) => !isNovel(series)).map((series): OwnWork => {
    const { id, title, web } = series
    const kept = isShelved(series)
    return {
      key: id, title, names: namesOf(series), id: series.anilist?.id ?? named.get(id) ?? null, series, thumbnail: web?.thumbnail ?? null, kept, site: web ? { id: web.sourceId, url: web.url } : null,
      watched: !!web && kept && isThere(web.sourceId, web.url),
      route: web && !kept ? { name: 'source-manga', sourceId: web.sourceId, url: web.url } : { name: 'shelf', seriesId: id }
    }
  })
  const pages = new Map(works.flatMap((work) => (work.site ? [[work.site.url, work] as const] : [])))
  for (const { url, sourceId, title, thumbnail, kind } of library.followed) {
    const known = pages.get(url)
    if (known) { known.kept = true; known.watched = isThere(sourceId, url); continue }
    if (kind === 'novel') continue
    works.push({
      key: url, title, names: [title, nameFromUrl(url)].filter((name): name is string => !!name), id: named.get(url) ?? null, series: null,
      thumbnail, kept: true, site: { id: sourceId, url }, watched: isThere(sourceId, url), route: { name: 'source-manga', sourceId, url }
    })
  }
  return works
}

/**
 * The pages on sites where new chapters of this work are looked for. A bell waits for them, and the calendar says that it
 * does: both ask here, so that neither promises what the other does not know. `page`: the one the bell was switched on
 * with. It counts as long as nobody says that another work is read there.
 */
export const placesOf = (own: readonly OwnWork[], id: number, page?: string): OwnWork[] =>
  own.filter((work) => work.watched && (work.id === id || (work.id === null && work.site!.url === page)))

/** Where the chapters of a work with a bell are waited for, the page it was read on last first. */
export function pagesFor({ id, site }: Pick<Reminder, 'id' | 'site'>, own: readonly OwnWork[], { progress }: Pick<Library, 'progress'>): OwnWork[] {
  const readAt = ({ series }: OwnWork): number => (series && progress[series.id]?.updatedAt) || 0
  return placesOf(own, id, site).sort((a, b) => lastReadFirst(readAt(a), readAt(b)) || Number(b.site!.url === site) - Number(a.site!.url === site))
}

/** What the library itself knows of a work from AniList: enough for one that is finished, without asking anybody. */
export const fromMetadata = (info: AniListMetadata): CalendarWork => ({
  id: info.id, title: info.title, romaji: info.romaji, native: info.native, names: info.synonyms, country: info.more?.country ?? null, status: info.status, chapters: info.chapters,
  begins: info.startYear ? String(info.startYear) : null, cover: info.coverUrl, popularity: 0, page: info.siteUrl
})

const byNames = new WeakMap<readonly CalendarWork[], Map<string, number>>()
/** Works of the calendar by every name they have. Put together once for each list. */
function byName(works: readonly CalendarWork[]): Map<string, number> {
  let names = byNames.get(works)
  if (!names) {
    byNames.set(works, (names = new Map()))
    for (const work of works) for (const name of allNames(work)) { const key = nameKey(name); if (key && !names.has(key)) names.set(key, work.id) }
  }
  return names
}
/** The same works. Those the library has no number for get the one of the calendar's work that is called like them. */
export function identified(works: readonly OwnWork[], known: readonly CalendarWork[]): OwnWork[] {
  const names = byName(known)
  return works.map((work) => {
    const id = work.id ?? work.names.map((name) => names.get(nameKey(name))).find((found) => found !== undefined)
    return id === undefined || id === work.id ? work : { ...work, id }
  })
}

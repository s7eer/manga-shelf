/** The person's own works as the calendar sees them: all their names, the site they are read on, and where a press on one leads. Pure, no React. */
import type { AniListMetadata } from '../../../shared/anilist'
import { allNames, type CalendarWork } from '../../../shared/calendar/work'
import { isNovel } from '../../../shared/kinds'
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
  /** The site it is read on: there the chapter itself is what counts. */
  site: { id: SourceId; url: string } | null
  /** Its own page. */
  route: { name: 'shelf'; seriesId: string } | { name: 'source-manga'; sourceId: SourceId; url: string }
}

/**
 * The library and the followed works, without novels: those have no days, and the names of their manga. `named`: works
 * the library has no AniList entry for, and what a look at AniList found.
 */
export function ownWorks(library: Pick<Library, 'series' | 'followed'>, named: ReadonlyMap<string, number | null> = new Map()): OwnWork[] {
  const works = library.series.filter((series) => !isNovel(series)).map((series): OwnWork => {
    const { id, title, web } = series
    const kept = isShelved(series)
    return {
      key: id, title, names: namesOf(series), id: series.anilist?.id ?? named.get(id) ?? null, series, thumbnail: web?.thumbnail ?? null, kept, site: web ? { id: web.sourceId, url: web.url } : null,
      route: web && !kept ? { name: 'source-manga', sourceId: web.sourceId, url: web.url } : { name: 'shelf', seriesId: id }
    }
  })
  const pages = new Map(works.flatMap((work) => (work.site ? [[work.site.url, work] as const] : [])))
  for (const { url, sourceId, title, thumbnail, kind } of library.followed) {
    const known = pages.get(url)
    if (known) { known.kept = true; continue }
    if (kind === 'novel') continue
    works.push({
      key: url, title, names: [title, nameFromUrl(url)].filter((name): name is string => !!name), id: named.get(url) ?? null, series: null,
      thumbnail, kept: true, site: { id: sourceId, url }, route: { name: 'source-manga', sourceId, url }
    })
  }
  return works
}

/** What the library itself knows of a work from AniList: enough for one that is finished, without asking anybody. */
export const fromMetadata = (info: AniListMetadata): CalendarWork => ({
  id: info.id, title: info.title, romaji: info.romaji, native: info.native, names: info.synonyms, country: info.more?.country ?? null, status: info.status, chapters: info.chapters,
  begins: info.startYear ? String(info.startYear) : null, cover: info.coverUrl, popularity: 0, page: info.siteUrl
})

/** Works of the calendar by every name they have, for finding one of the person's own among them. */
export function byName(works: readonly CalendarWork[]): Map<string, number> {
  const names = new Map<string, number>()
  for (const work of works) for (const name of allNames(work)) { const key = nameKey(name); if (key && !names.has(key)) names.set(key, work.id) }
  return names
}

/**
 * What goes along when a site gets another address: the works that are followed or read there, their chapters and their
 * news. The path stays, so a place, a mark or a saved chapter is found again. The site keeps its id.
 */
import type { SourceId } from './sources'
import type { Library, Series } from './types'
import { atNewAddress } from './web-series'

export interface SiteMove {
  id: SourceId
  /** Where the site is now. */
  baseUrl: string
  /** Addresses it had before, the last one first. Nobody is asked there any more. */
  former: string[]
}

/** "http://www.site.com" and "https://site.com" are one place. */
const placeOf = (address: string): string => new URL(address).host.replace(/^www\./, '')

/**
 * The same page at the address of today. One that lies at none of the `former` ones stays as it is; without them every page is
 * moved. What stands behind the name of the site keeps every letter: the lists of the site name its works so too.
 */
export function movedUrl(url: string, baseUrl: string, former?: readonly string[]): string {
  // Nearly always it is there already, and a library has a hundred thousand of them.
  if (url.startsWith(`${baseUrl}/`)) return url
  try {
    const { origin } = new URL(baseUrl)
    const stays = new URL(url).origin === origin || (former && !former.some((old) => placeOf(old) === placeOf(url)))
    return stays ? url : url.replace(/^[^/]*\/\/[^/?#]*/, origin)
  } catch {
    return url
  }
}

/** A work that went to another site: its way back leads to where the site before is now. */
function movedBack(series: Series, bySite: ReadonlyMap<string, (url: string) => string>): Series {
  const { web } = series, move = web?.before && bySite.get(web.before.sourceId)
  return move && move(web.before!.url) !== web.before!.url ? atNewAddress(series, web.before!.sourceId, move) : series
}

/** A work with its chapters, where its site is now. */
function movedSeries(series: Series, move: (url: string) => string): Series {
  const web = series.web!
  const url = move(web.url)
  const chapters = series.chapters.map((chapter) => { const file = move(chapter.file); return file === chapter.file ? chapter : { ...chapter, file } })
  return url === web.url && chapters.every((chapter, index) => chapter === series.chapters[index]) ? series : { ...series, rootPath: move(series.rootPath), web: { ...web, url }, chapters }
}

/** A library whose works lie where their sites are now: the very same one when none of them has to move. */
export function withMovedSites(library: Library, moves: readonly SiteMove[]): Library {
  const bySite = new Map(moves.filter(({ former }) => former.length).map(({ id, baseUrl, former }) => [id, (url: string) => movedUrl(url, baseUrl, former)]))
  if (!bySite.size) return library
  const here = new Set(library.series.flatMap((series) => series.web?.url ?? []))
  const series = library.series.map((entry) => movedBack(entry, bySite)).map((entry) => {
    const move = entry.web && bySite.get(entry.web.sourceId)
    // A work that is here twice, at both addresses, stays twice: each has a place of its own.
    return !move || (move(entry.web!.url) !== entry.web!.url && here.has(move(entry.web!.url))) ? entry : movedSeries(entry, move)
  })
  const news = library.news.map((entry) => {
    const move = bySite.get(entry.sourceId)
    const [work, url] = move ? [move(entry.work), move(entry.url)] : [entry.work, entry.url]
    return work === entry.work && url === entry.url ? entry : { ...entry, work, url }
  })
  const followed = new Map<string, Library['followed'][number]>()
  for (const work of library.followed) {
    const url = bySite.get(work.sourceId)?.(work.url) ?? work.url
    if (url === work.url) followed.set(url, work)
    // Its chapters have new addresses too, so what was seen of them is looked at anew. Followed at both addresses, it is one work.
    else if (!followed.has(url)) followed.set(url, { ...work, url, seen: undefined, checkedAt: undefined })
  }
  const same = (before: readonly unknown[], after: readonly unknown[]): boolean => before.length === after.length && before.every((entry, index) => entry === after[index])
  const works = [...followed.values()]
  return same(library.series, series) && same(library.news, news) && same(library.followed, works) ? library : { ...library, series, news, followed: works }
}

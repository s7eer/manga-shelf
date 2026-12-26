/** Where the pages of a work lead once it is read on another site. Pure, no React. */
import type { SourceId } from '../../../shared/sources'

/** What the routes of nav.tsx say of a work. */
interface OfWork {
  name: string
  url?: string
  mangaUrl?: string
  chapterUrl?: string
  seriesId?: string
}

export interface RouteMove {
  /** The work's page before, and now. */
  from: string
  to: { sourceId: SourceId; url: string }
  /** Another series of the library became part of this one. */
  twin?: string
  id?: string
}

/** `urls`: the address each chapter had, and the one it has now. A chapter that is not there leads to the page of the work. */
export function routeAfterMove<R extends OfWork>(route: R, { from, to, twin, id }: RouteMove, urls: ReadonlyMap<string, string>): R | { name: 'source-manga'; sourceId: SourceId; url: string } | { name: 'shelf'; seriesId: string } {
  const page = { name: 'source-manga' as const, sourceId: to.sourceId, url: to.url }
  if (route.name === 'source-manga' && route.url === from) return page
  if (route.name === 'source-reader' && route.mangaUrl === from) {
    const chapterUrl = urls.get(route.chapterUrl ?? '')
    return chapterUrl ? { ...route, sourceId: to.sourceId, mangaUrl: to.url, chapterUrl } : page
  }
  return twin && id && route.seriesId === twin ? { name: 'shelf', seriesId: id } : route
}

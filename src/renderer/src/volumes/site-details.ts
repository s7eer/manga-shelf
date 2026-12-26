/** A work of the library as its site would tell of it: the library knows its chapters, so nobody has to be asked for them. Pure, no React. */
import { kindOf } from '../../../shared/kinds'
import type { SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'
import { siteChapters } from '../../../shared/web-series'

export function siteDetails(series: Series): SourceMangaDetails {
  const { sourceId, url, thumbnail, completed } = series.web!
  return {
    sourceId, url, title: series.title, thumbnail, latestChapter: null, description: null, author: null, artist: null, genres: [],
    status: completed ? 'completed' : 'unknown', chapters: siteChapters(series), kind: kindOf(series)
  }
}

import type { AniListQuery } from '../../../shared/anilist'
import type { Series } from '../../../shared/types'
import { seriesVolumes } from '../../../shared/volumes'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { withCoversHere } from '../pdf/thumbnails'
import { folderNameOf } from './online-pipeline'

/** What AniList is asked about a work: how it is called, how long it is, and which entry and cover it has now. */
export function aniListQuery(series: Series): AniListQuery {
  const { customCovers = {} } = withCoversHere(series)
  const cover = customCovers['1']
  return {
    title: lookupTitle(series),
    folderName: series.downloadSource?.name ?? folderNameOf(series.rootPath),
    seriesId: series.id,
    chapterNumbers: lookupNumbers(series),
    volumeCount: seriesVolumes(series).length,
    hasCustomCovers: Object.keys(customCovers).length > 0,
    ...(series.anilist && cover ? { now: { id: series.anilist.id, cover } } : {})
  }
}

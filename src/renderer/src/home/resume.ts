/** Which work stands in front on Home, and where reading stopped in it. Pure, no React. */
import { lastReadFirst } from '../../../shared/last-read'
import { nextUp } from '../../../shared/next-up'
import type { Chapter, Library, Progress, Series } from '../../../shared/types'
import { seriesVolumes, type Volume } from '../../../shared/volumes'
import { isOffHome, isShelved } from '../../../shared/web-series'

export interface ResumeInfo {
  series: Series
  /** The chapter reading stopped in; when its file is gone, the one reading goes on with. */
  chapter: Chapter
  volume: Volume
  /** Null only for a work nobody has begun. */
  progress: Progress | null
}

/** The work that was read last, or the newest one if nothing was read yet. */
export function currentResume({ series: works, progress, read }: Library): ResumeInfo | null {
  const volumeWith = (series: Series, chapter: Chapter): Volume => seriesVolumes(series).find(({ chapters }) => chapters.includes(chapter))!
  const begun = works.filter((series) => progress[series.id] && !isOffHome(series, progress[series.id])).sort((a, b) => lastReadFirst(progress[a.id].updatedAt, progress[b.id].updatedAt))
  for (const series of begun) {
    const place = progress[series.id]
    // Read chapters are deleted to make room. That does not take a work from its place in front, nor its place in it from any other.
    const chapter = series.chapters.find(({ key }) => key === place.chapterKey) ?? nextUp(series, place, new Set(read[series.id]))?.chapter
    if (chapter) return { series, chapter, volume: volumeWith(series, chapter), progress: place }
  }
  const [newest] = works.filter((series) => isShelved(series) && series.chapters.length && !progress[series.id]).sort((a, b) => b.addedAt - a.addedAt)
  return newest ? { series: newest, chapter: newest.chapters[0], volume: volumeWith(newest, newest.chapters[0]), progress: null } : null
}

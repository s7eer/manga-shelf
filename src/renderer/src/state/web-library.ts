import { useCallback, useEffect, useRef } from 'react'
import type { SourceChapter } from '../../../shared/sources'
import type { Chapter, Series } from '../../../shared/types'
import { webChapterKey } from '../../../shared/web-series'
import type { Route } from './nav'
import { hasBackend, useLibrary } from './library'

/** Works from sites inside the library: opening their chapters, and keeping their chapter lists fresh. */

const STARTUP_DELAY_MS = 8_000
const GAP_MS = 1_500
/** A shelf work is looked at again after this long, or sooner when its page is opened. */
const STALE_MS = 6 * 60 * 60_000
const STALE_ON_OPEN_MS = 10 * 60_000

/** Where a chapter of any series opens: the reader for files, the reader for sites, or the one for novels. */
export function readRoute(series: Series, chapterKey: string, page: number, variant: string | null): Route {
  const chapter = series.chapters.find((entry) => entry.key === chapterKey)
  // By the chapter and not by the work: a novel scanned as pictures is read page by page.
  if (chapter?.kind === 'text') return { name: 'novel', seriesId: series.id, chapterKey, paragraph: page }
  return series.web && chapter
    ? { name: 'source-reader', sourceId: series.web.sourceId, mangaUrl: series.web.url, chapterUrl: chapter.file, page }
    : { name: 'reader', seriesId: series.id, chapterKey, page, variant }
}

/** The library's chapter for a site's chapter (the site may list one number twice). */
export const libraryChapter = (series: Series | undefined, chapter: SourceChapter | undefined): Chapter | undefined =>
  series && chapter && (series.chapters.find((entry) => entry.file === chapter.url)
    ?? series.chapters.find((entry) => entry.key === webChapterKey(chapter)))

/** Fetch a web series' chapter list again. Quiet: a site that is down changes nothing. */
export function useWebRefresh(): (series: Series, force?: boolean) => Promise<number | null> {
  const { saveWebWork } = useLibrary()
  return useCallback(async (series, force = false) => {
    if (!series.web || !hasBackend()) return null
    if (!force && Date.now() - series.web.checkedAt < STALE_ON_OPEN_MS) return 0
    const result = await window.mangaShelf.sourceManga(series.web.sourceId, series.web.url).catch(() => null)
    return result?.ok ? saveWebWork(result.value).added : null
  }, [saveWebWork])
}

/** Once after the start: look for new chapters of the works on the shelf, one site request at a time. */
export function useWebShelfUpdates(): void {
  const { library, ready } = useLibrary()
  const refresh = useWebRefresh()
  const latest = useRef(library)
  latest.current = library
  useEffect(() => {
    if (!ready || !hasBackend()) return
    let stopped = false
    const timer = window.setTimeout(async () => {
      const due = latest.current.series.filter((series) => series.web?.shelved && Date.now() - series.web.checkedAt > STALE_MS)
      for (const series of due) {
        if (stopped) return
        await refresh(series)
        await new Promise((resolve) => window.setTimeout(resolve, GAP_MS))
      }
    }, STARTUP_DELAY_MS)
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [ready, refresh])
}

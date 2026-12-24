import { useCallback, useRef } from 'react'
import type { SourceChapter, SourceMangaDetails } from '../../../shared/sources'
import type { Chapter, Series } from '../../../shared/types'
import { mergeWebChapters } from '../../../shared/web-series'
import { useNav, type Route } from './nav'
import { hasBackend, useLibrary } from './library'

/** Works from sites inside the library: opening their chapters, and keeping their chapter lists fresh (see follow-checks.ts). */

/** A shelf work is looked at again when its page is opened, after this long. */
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

/**
 * Open a chapter from a work's page: pictures in the reader for sites, a novel in
 * its own reader. That one reads from the library, so the work is noted there first.
 */
export function useOpenWebChapter(): (work: SourceMangaDetails, chapterUrl: string, page: number) => void {
  const { library, saveWebWork } = useLibrary()
  const { navigate } = useNav()
  const latest = useRef(library)
  latest.current = library
  return useCallback((work, chapterUrl, page) => {
    if (work.kind !== 'novel') {
      navigate({ name: 'source-reader', sourceId: work.sourceId, mangaUrl: work.url, chapterUrl, page })
      return
    }
    const known = latest.current.series.find((series) => series.web?.url === work.url)
    const here = known?.chapters.find((entry) => entry.file === chapterUrl)
    const chapter = here ?? mergeWebChapters(known?.chapters ?? [], work.chapters, { novel: true }).chapters.find((entry) => entry.file === chapterUrl)
    if (chapter) navigate({ name: 'novel', seriesId: here ? known!.id : saveWebWork(work).id, chapterKey: chapter.key, paragraph: page })
  }, [navigate, saveWebWork])
}

/** The library's chapter for a site's chapter (the site may list one chapter twice, under two addresses). */
export function libraryChapter(series: Series | undefined, chapter: SourceChapter | undefined): Chapter | undefined {
  if (!series || !chapter) return undefined
  const same = series.chapters.find((entry) => entry.file === chapter.url)
  if (same || chapter.number === null) return same
  const numbered = series.chapters.filter((entry) => entry.number === chapter.number)
  return numbered.length === 1 ? numbered[0] : undefined
}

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

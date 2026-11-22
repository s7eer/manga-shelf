import { useEffect, useState } from 'react'
import type { Chapter, Series } from '../../../shared/types'
import { isWide } from '../../../shared/spreads'
import { chapterSourceUrl, friendlyMessage, openSource } from '../pdf/sources'
import { getPageSize } from '../pdf/renderer'
import type { ChapterMeta } from '../state/library'

export interface ChapterInfo {
  url: string
  pageCount: number
  wide: Set<number>
  /** False while page sizes after the first visible pages are still loading. */
  complete: boolean
}

export function chapterSource(series: Series, chapter: Chapter, variant: string | null) {
  const v = variant ? chapter.variants.find((item) => item.name === variant) : undefined
  const meta = v ?? chapter
  return {
    url: chapterSourceUrl(series.rootPath, meta.file, meta.kind, 'absolutePath' in meta ? meta.absolutePath : undefined),
    pageCount: meta.pageCount,
    widePages: meta.widePages
  }
}

/**
 * Opens a chapter (PDF, CBZ/ZIP or image folder) and works out its page count and wide pages.
 * Cached metadata makes this instant; otherwise the sizes of the pages up to
 * `firstPage` are read first so the reader can show them, and the rest
 * follow in the background (then get cached in the library).
 */
export function useChapterInfo(
  series: Series | undefined,
  chapter: Chapter | undefined,
  variant: string | null,
  firstPage: number,
  saveMeta: (chapterKey: string, variant: string | null, meta: ChapterMeta) => void
): { info: ChapterInfo | null; error: string | null } {
  const [info, setInfo] = useState<ChapterInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const source = series && chapter ? chapterSource(series, chapter, variant) : null
  const url = source?.url

  useEffect(() => {
    if (!series || !chapter || !source) return
    let cancelled = false
    setError(null)
    if (source.pageCount && source.widePages) {
      setInfo({ url: source.url, pageCount: source.pageCount, wide: new Set(source.widePages), complete: true })
      // Open the document right away so the first render does not wait for it.
      void openSource(source.url).catch((e) => !cancelled && setError(friendlyMessage(e)))
      return () => { cancelled = true }
    }
    setInfo(null)
    ;(async () => {
      const { pageCount } = await openSource(source.url)
      if (cancelled) return
      saveMeta(chapter.key, variant, { pageCount })
      const wide = new Set<number>()
      const target = firstPage < 1 ? pageCount : Math.min(pageCount, firstPage + 1)
      for (let page = 1; page <= target; page++) {
        const size = await getPageSize(source.url, page)
        if (cancelled) return
        if (isWide(size.width, size.height)) wide.add(page)
      }
      setInfo({ url: source.url, pageCount, wide: new Set(wide), complete: target >= pageCount })
      for (let page = target + 1; page <= pageCount; page++) {
        const size = await getPageSize(source.url, page)
        if (cancelled) return
        if (isWide(size.width, size.height)) wide.add(page)
      }
      setInfo({ url: source.url, pageCount, wide: new Set(wide), complete: true })
      saveMeta(chapter.key, variant, { pageCount, widePages: [...wide].sort((a, b) => a - b) })
    })().catch((e) => {
      if (!cancelled) setError(friendlyMessage(e))
    })
    return () => { cancelled = true }
    // Re-run only when the file changes; firstPage is read once per file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])

  return { info: info && info.url === url ? info : null, error }
}

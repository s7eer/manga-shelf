import { useCallback, useEffect, useState } from 'react'
import type { Chapter, Series } from '../../../shared/types'
import { isWide } from '../../../shared/spreads'
import { chapterSourceUrl, friendlyMessage, invalidateSource, openSource } from '../pdf/sources'
import { getPageSize } from '../pdf/renderer'
import type { ChapterMeta } from '../state/library'

export interface ChapterInfo {
  url: string
  pageCount: number
  wide: Set<number>
  /** False while page sizes after the first visible pages are still loading. */
  complete: boolean
  /** True once the chapter file itself opened; progress is never saved before this. */
  opened: boolean
}

/** Chapters that opened in this sitting, by source: one that scrolls in, or is gone back to, is there in the first frame. */
const openedNow = new Map<string, ChapterInfo>()
/** Leaving the reader closes its files. */
export const forgetOpened = (): void => openedNow.clear()

/** The edition last chosen for a chapter, if that chapter still has it; null = main file. */
export function preferredVariant(series: Series | undefined, chapterKey: string): string | null {
  const name = series?.preferredVariants?.[chapterKey]
  const chapter = series?.chapters.find((c) => c.key === chapterKey)
  return name && chapter?.variants.some((v) => v.name === name) ? name : null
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
): { info: ChapterInfo | null; error: string | null; retry: () => void } {
  const [info, setInfo] = useState<ChapterInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const source = series && chapter ? chapterSource(series, chapter, variant) : null
  const url = source?.url

  const retry = useCallback(() => {
    if (!url) return
    // Forget the failed source first, then rerun the effect.
    openedNow.delete(url)
    void invalidateSource(url)
    setError(null)
    setAttempt((value) => value + 1)
  }, [url])

  useEffect(() => {
    if (!info?.opened) return
    openedNow.delete(info.url)
    openedNow.set(info.url, info)
  }, [info])

  useEffect(() => {
    if (!series || !chapter || !source) return
    let cancelled = false
    setError(null)
    const known = openedNow.get(source.url)
    if (known?.complete) { setInfo(known); return }
    if (source.pageCount && source.widePages) {
      // Cached metadata: show the layout, but do not report progress as opened
      // until the file itself has opened successfully (H2).
      setInfo({ url: source.url, pageCount: source.pageCount, wide: new Set(source.widePages), complete: true, opened: false })
      void openSource(source.url)
        .then(() => {
          if (!cancelled) setInfo((old) => (old && old.url === source.url ? { ...old, opened: true } : old))
        })
        .catch((e) => {
          if (!cancelled) setError(friendlyMessage(e))
        })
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
      setInfo({ url: source.url, pageCount, wide: new Set(wide), complete: target >= pageCount, opened: true })
      try {
        for (let page = target + 1; page <= pageCount; page++) {
          const size = await getPageSize(source.url, page)
          if (cancelled) return
          if (isWide(size.width, size.height)) wide.add(page)
        }
        setInfo({ url: source.url, pageCount, wide: new Set(wide), complete: true, opened: true })
        saveMeta(chapter.key, variant, { pageCount, widePages: [...wide].sort((a, b) => a - b) })
      } catch {
        // The first visible pages are already readable. A later background page
        // that fails is reported by the page renderer, not by blanking the chapter.
        return
      }
    })().catch((e) => {
      if (!cancelled) setError(friendlyMessage(e))
    })
    return () => { cancelled = true }
    // Re-run only when the file changes (or Try again); firstPage is read once per file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, attempt])

  return { info: info && info.url === url ? info : (url && openedNow.get(url)) || null, error, retry }
}

import { useCallback, useEffect, useState } from 'react'
import type { Chapter, Series } from '../../../shared/types'
import { pairFacts, stillHolds } from '../../../shared/page-facts'
import { isWide } from '../../../shared/spreads'
import { canGrow, chapterSourceUrl, friendlyMessage, hasOtherPages, imagePages, invalidateSource, isImageSource, openSource } from '../pdf/sources'
import { getFileSize } from '../pdf/renderer'
import type { ChapterMeta } from '../state/library'

export interface ChapterInfo {
  url: string
  pageCount: number
  /** As the file has them, whatever is turned (shared/turned-pages.ts). */
  wide: Set<number>
  /** False while page sizes after the first visible pages are still loading. */
  complete: boolean
  /** True once the chapter file itself opened; progress is never saved before this. */
  opened: boolean
}

/** The next double page tells how the pages before it lie (shared/spreads.ts). It is waited for so long before the first ones are shown. */
const DOUBLE_PAGE_MS = 250

/** Chapters that opened in this sitting, by source: one that scrolls in, or is gone back to, is there in the first frame. */
const openedNow = new Map<string, ChapterInfo>()
/** Leaving the reader closes its files. */
export const forgetOpened = (): void => openedNow.clear()

/** Whoever shows a chapter, told when its file turned out to have other pages. */
const showing = new Set<(url: string) => void>()

/**
 * The last page of a chapter is on screen: runs `finished`, unless that is not its end. A folder is looked into once more:
 * when a downloader has put more pages into it since it was opened, they are shown, and this answers false.
 */
export async function whenWhole(url: string, finished: () => void): Promise<boolean> {
  if (canGrow(url) && await hasOtherPages(url).catch(() => false)) {
    openedNow.delete(url)
    for (const tell of showing) tell(url)
    return false
  }
  finished()
  return true
}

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
    widePages: meta.widePages,
    ...pairFacts(meta)
  }
}

/**
 * Opens a chapter (PDF, CBZ/ZIP or image folder) and works out its page count and wide pages.
 * What the library knows of them makes this instant, and is compared with the file as soon as that has opened:
 * pages can have come or gone since they were counted. Otherwise the sizes of the pages up to
 * the first double page behind `firstPage` are read first so the reader can show them as they lie, and the rest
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
  const [error, setError] = useState<{ url: string; message: string } | null>(null)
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
    if (!url) return
    const lookAgain = (changed: string) => { if (changed === url) setAttempt((value) => value + 1) }
    showing.add(lookAgain)
    return () => { showing.delete(lookAgain) }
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
    // Cached metadata: show the layout, but do not report progress as opened
    // until the file itself has opened successfully (H2).
    const counted: ChapterInfo | null = source.pageCount && source.widePages
      ? { url: source.url, pageCount: source.pageCount, wide: new Set(source.widePages), complete: true, opened: false }
      : null
    setInfo(counted)
    ;(async () => {
      const { pageCount } = await openSource(source.url)
      const pages = counted && isImageSource(source.url) ? await imagePages(source.url) : []
      if (cancelled) return
      if (counted && stillHolds(source, pageCount, pages)) { setInfo({ ...counted, opened: true }); return }
      setInfo(null)
      saveMeta(chapter.key, variant, { pageCount })
      const wide = new Set<number>()
      const target = firstPage < 1 ? pageCount : Math.min(pageCount, firstPage + 1)
      const from = performance.now()
      const isTold = (): boolean => performance.now() - from > DOUBLE_PAGE_MS || [...wide].some((page) => page >= firstPage)
      let known = 0
      while (known < target || (known < pageCount && !isTold())) {
        const size = await getFileSize(source.url, ++known)
        if (cancelled) return
        if (isWide(size.width, size.height)) wide.add(known)
      }
      setInfo({ url: source.url, pageCount, wide: new Set(wide), complete: known >= pageCount, opened: true })
      try {
        for (let page = known + 1; page <= pageCount; page++) {
          const size = await getFileSize(source.url, page)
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
      if (!cancelled) setError({ url: source.url, message: friendlyMessage(e) })
    })
    return () => { cancelled = true }
    // Re-run only when the file changes (or Try again); firstPage is read once per file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, attempt])

  return { info: info && info.url === url ? info : (url && openedNow.get(url)) || null, error: error && error.url === url ? error.message : null, retry }
}

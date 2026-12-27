import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { turnAt, turnSize } from '../../../shared/turned-pages'
import type { ImagePage, Series } from '../../../shared/types'
import type { StripAnime } from '../anime/anime-marks'
import { MAX_EDGE, getFileSize, peekFileSize, type PageSize } from '../pdf/renderer'
import { MAX_PIXELS, imagePages, isImageSource } from '../pdf/sources'
import type { ChapterMeta } from '../state/library'
import { usePageTurn, useTurned } from '../state/page-turns'
import { TranslatedLayer } from '../translate/TranslatedLayer'
import { translationStore } from '../translate/store'
import type { StripSlot } from './ChapterStrip'
import { EnhancedLayer } from './EnhancedLayer'
import { PageCanvas, pixelWidth } from './PageCanvas'
import { StripChapterFrame } from './StripChapterFrame'
import type { StripPage } from './strip-math'
import { useFilePicture } from './useFilePicture'
import { useChapterInfo } from './useChapter'

interface PagesOf {
  url: string
  /** As the file has them. */
  sizes: (PageSize | undefined)[]
  /** The pictures themselves; null for a PDF. */
  pictures: ImagePage[] | null
}

/** Sizes read before the strip is laid out again. A PDF tells them one by one. */
const AT_ONCE = 8

/** The sizes of a chapter's pages: all at once for pictures, one after the other for a PDF. */
function usePages(url: string | undefined, count: number): PagesOf | null {
  const [pages, setPages] = useState<PagesOf | null>(null)
  useEffect(() => {
    if (!url) return
    let gone = false
    void (async () => {
      const pictures = isImageSource(url) ? await imagePages(url) : null
      const tell = () => {
        if (!gone) setPages({ url, pictures, sizes: Array.from({ length: count }, (_, index) => peekFileSize(url, index + 1)) })
      }
      await getFileSize(url, 1)
      tell()
      let fresh = 0
      for (let page = 2; page <= count && !gone; page++) {
        if (peekFileSize(url, page)) continue
        await getFileSize(url, page)
        if (++fresh % AT_ONCE === 0) tell()
      }
      if (fresh % AT_ONCE) tell()
    })().catch(() => {
      // A page that cannot be read says so itself; the chapter's own failure comes from useChapterInfo.
    })
    return () => { gone = true }
  }, [url, count])
  return pages && pages.url === url ? pages : null
}

/**
 * A page of a file. Pictures are shown as they are: the browser draws only the part near the window, so one of
 * 1080 x 52,000 is as sharp as a small one. A PDF page is drawn here, and in pieces when it is longer than one
 * bitmap can be.
 */
function FilePage({ url, page, picture, box, near, priority, retryToken, onError }: {
  url: string; page: number; picture: ImagePage | undefined; box: StripPage; near: StripSlot['near']; priority: number; retryToken: number; onError(error: unknown): void
}) {
  const shown = useFilePicture(picture?.url, retryToken), turn = usePageTurn(url, page)
  // A picture that cannot be shown gets the sheet that says so.
  const asPicture = !!picture && !shown.drawn && (picture.width ?? 0) * (picture.height ?? 0) <= MAX_PIXELS
  if (asPicture) {
    return (
      <span className="page-turner" data-turn={turn || undefined}>
        <img key={`${retryToken} ${shown.address}`} className="source-reader-image" src={shown.address} alt="" draggable={false} decoding="async" onLoad={shown.onLoad} onError={shown.onError} />
      </span>
    )
  }
  const of = picture && shown.drawn !== 'pieces' ? 1 : Math.ceil(pixelWidth(box.height) / MAX_EDGE)
  return Array.from({ length: of }, (_, index) => {
    const top = box.top + box.height * index / of
    if (of > 1 && (top > near.bottom || top + box.height / of < near.top)) return null
    return <PageCanvas key={index} url={url} page={page} width={box.width} height={box.height} piece={{ index, of }} priority={priority + index} retryToken={retryToken} onError={onError} onMended={shown.onMended} />
  })
}

interface Props {
  slot: StripSlot
  series: Series
  /** The edition of the chapter, or null for its main file. */
  variant: string | null
  /** The page being read when it is in this chapter: the pages around it are drawn first. */
  reading: number | null
  enhance: boolean
  retryToken: number
  anime?: StripAnime
  saveMeta(chapterKey: string, variant: string | null, meta: ChapterMeta): void
  onPageError(error: unknown): void
}

/** A chapter from the disk in the strip. */
export function FileChapter({ slot, series, variant, reading, enhance, retryToken, anime, saveMeta, onPageError }: Props) {
  const chapter = series.chapters.find((entry) => entry.key === slot.id)
  const { info, error, retry } = useChapterInfo(series, chapter, variant, 1, saveMeta)
  // Only what the file itself says is laid into the strip: with pages that were counted once, a chapter could end too soon and count as read.
  const url = info?.opened ? info.url : undefined
  const count = info?.pageCount ?? 0
  const pages = usePages(url, count)
  const turned = useTurned(url, count)
  const sizes = useMemo(() => pages && (turned ? pages.sizes.map((size, index) => size && turnSize(size, turnAt(turned, index + 1))) : pages.sizes), [pages, turned])
  const { id, report, near } = slot
  useLayoutEffect(() => { if (sizes) report(id, sizes) }, [sizes, id, report])
  const reader = useMemo(() => (url ? { sourceUrl: url, pageCount: count } : null), [url, count])
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  useEffect(() => { if (reader) void translationStore.open(reader, series.title) }, [reader, series.title, language])
  return (
    <StripChapterFrame slot={slot} label={chapter?.label ?? 'Chapter'} error={error} onRetry={retry} anime={anime} rtl={series.readingDirection === 'rtl'}>
      {(page, box) => pages && reader && (
        <>
          <FilePage url={pages.url} page={page} picture={pages.pictures?.[page - 1]} box={box} near={near}
            priority={Math.abs(page - (reading ?? 1))} retryToken={retryToken} onError={onPageError} />
          <EnhancedLayer sourceUrl={pages.url} page={page} enabled={enhance} />
          <TranslatedLayer reader={reader} page={page} />
        </>
      )}
    </StripChapterFrame>
  )
}

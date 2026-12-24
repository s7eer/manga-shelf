import { useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { SourceId } from '../../../shared/sources'
import type { PageSize } from '../pdf/renderer'
import { TranslatedLayer } from '../translate/TranslatedLayer'
import { translationStore } from '../translate/store'
import type { StripSlot } from './ChapterStrip'
import { StripChapterFrame } from './StripChapterFrame'
import { useWebChapter } from './useWebChapter'
import { useWebPageSizes } from './useWebPageSizes'

/** Pages fetched after the ones near the window: enough to read on, without loading a chapter that may be left. */
const AHEAD = 5

interface Props {
  slot: StripSlot
  sourceId: SourceId
  label: string
  /** The shapes of its pictures, as they become known. */
  onSizes(sizes: readonly (PageSize | undefined)[]): void
  /** The picture of one page, given its address. `learn` tells its size once it is there. */
  picture(chapterUrl: string, page: number, imageUrl: string, learn: (page: number, image: HTMLImageElement) => void): ReactNode
}

/** A chapter from a site in the strip. Its pictures say how large they are only when they arrive. */
export function SiteChapter({ slot, sourceId, label, onSizes, picture }: Props) {
  const { id: chapterUrl, report, near, box } = slot
  const { images, error, retry } = useWebChapter(sourceId, chapterUrl)
  const { tick, sizeOf, learn, prefetch } = useWebPageSizes(images)
  // tick: sizes arrive over time (sizeOf reads them live).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sizes = useMemo(() => images && images.map((_, index) => sizeOf(index + 1)), [images, sizeOf, tick])
  useLayoutEffect(() => {
    if (!sizes) return
    report(chapterUrl, sizes)
    onSizes(sizes)
  }, [sizes, chapterUrl, report, onSizes])
  const reader = useMemo(() => images && { sourceUrl: chapterUrl, pageCount: images.length, webImages: images }, [images, chapterUrl])
  useEffect(() => { if (reader) void translationStore.open(reader) }, [reader])

  // The pages near the window first, then the ones after them, then the one before.
  const first = box.pages.findIndex((page) => page.top + page.height > near.top) + 1
  const last = box.pages.findLastIndex((page) => page.top < near.bottom) + 1
  useEffect(() => {
    if (!images || !first) return
    const until = Math.min(images.length, Math.max(first, last) + AHEAD)
    prefetch([...Array.from({ length: until - first + 1 }, (_, index) => first + index), ...(first > 1 ? [first - 1] : [])])
  }, [images, first, last, prefetch])

  return (
    <StripChapterFrame slot={slot} label={label} error={error} onRetry={retry}>
      {(page) => images && reader && (
        <>
          {picture(chapterUrl, page, images[page - 1], learn)}
          <TranslatedLayer reader={reader} page={page} />
        </>
      )}
    </StripChapterFrame>
  )
}

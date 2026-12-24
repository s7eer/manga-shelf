import { useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { SourceId } from '../../../shared/sources'
import type { PageSize } from '../pdf/renderer'
import { TranslatedLayer } from '../translate/TranslatedLayer'
import { translationStore } from '../translate/store'
import type { StripSlot } from './ChapterStrip'
import { StripChapterFrame } from './StripChapterFrame'
import { useWebChapter } from './useWebChapter'
import { useWebPageSizes } from './useWebPageSizes'

/** Windows fetched after the pages that are drawn, and at least and at most so many pages: enough to read on, without loading a chapter that may be left. */
const AHEAD = 6
const FEWEST = 2
const MOST = 8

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
  /** How many of them are in the window goes along: those come before everything else. */
  const fetchAhead: (pages: number[], shown?: number) => void = prefetch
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

  // The pages in the window first, then the ones below them, then the one before.
  const reaches = ({ top, bottom }: typeof near): [first: number, last: number] => [
    box.pages.findIndex((page) => page.top + page.height > top && page.top < bottom) + 1,
    box.pages.findLastIndex((page) => page.top + page.height > top && page.top < bottom) + 1
  ]
  const [first, last] = reaches(near)
  const [from, to] = reaches(slot.shown)
  const [, below] = reaches({ top: near.top, bottom: near.bottom + AHEAD * (slot.shown.bottom - slot.shown.top) })
  // Before the first picture is there all heights are guessed.
  const guessing = !sizes?.some(Boolean)
  const until = Math.min(box.pages.length, Math.max(last + FEWEST, guessing ? 0 : Math.min(last + MOST, below)))
  useEffect(() => {
    if (!images || !first) return
    const start = from || first
    const wanted = [...Array.from({ length: until - start + 1 }, (_, index) => start + index), ...Array.from({ length: start - Math.max(1, first - 1) }, (_, index) => start - 1 - index)]
    fetchAhead(wanted, from ? to - from + 1 : 0)
  }, [images, first, from, to, until, fetchAhead])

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

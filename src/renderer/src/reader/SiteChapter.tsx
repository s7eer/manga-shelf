import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import type { SourceId } from '../../../shared/sources'
import { turnAt, turnSize } from '../../../shared/turned-pages'
import type { StripAnime } from '../anime/anime-marks'
import type { PageSize } from '../pdf/renderer'
import { useSecondTry } from '../sites/missing'
import { useTurned } from '../state/page-turns'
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
  /** The title its names are kept under. */
  work: string
  label: string
  /** Where else it can be read when it does not open. */
  elsewhere: ReactNode
  anime: StripAnime
  rtl: boolean
  /** The shapes of its pictures, as they become certain. */
  onSizes(sizes: readonly (PageSize | undefined)[]): void
  /** The picture of one page, given its address. `learn` tells its size once it is there. */
  picture(chapterUrl: string, page: number, imageUrl: string, learn: (page: number, image: HTMLImageElement) => void): ReactNode
}

/** A chapter from a site in the strip. Its pictures say how large they are only when they arrive. */
export function SiteChapter({ slot, sourceId, work, label, elsewhere, anime, rtl, onSizes, picture }: Props) {
  const { id: chapterUrl, report, near, box } = slot
  const { images, error: trouble, isText, retry } = useWebChapter(sourceId, chapterUrl), again = useSecondTry(sourceId, retry)
  // The reader around it goes over to the one for novels.
  const error = isText ? null : trouble
  const { tick, sizeOf, certain, learn, prefetch } = useWebPageSizes(images, false)
  const turned = useTurned(chapterUrl, images?.length)
  // tick: sizes arrive over time (sizeOf reads them live).
  const [sizes, sure] = useMemo(() => {
    const seen = (size: PageSize | undefined, index: number): PageSize | undefined => size && turnSize(size, turnAt(turned, index + 1))
    return images ? [images.map((_, index) => seen(sizeOf(index + 1), index)), certain().map(seen)] : [null, []]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, sizeOf, certain, turned, tick])
  useLayoutEffect(() => {
    if (!sizes) return
    report(chapterUrl, sizes)
    onSizes(sure)
  }, [sizes, sure, chapterUrl, report, onSizes])
  const reader = useMemo(() => images && { sourceUrl: chapterUrl, pageCount: images.length, webImages: images }, [images, chapterUrl])
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  useEffect(() => { if (reader) void translationStore.open(reader, work) }, [reader, work, language])

  // The pages in the window first (their number goes along), then the ones below them, then the one before.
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
    prefetch(wanted, from ? to - from + 1 : 0)
  }, [images, first, from, to, until, prefetch])

  return (
    <StripChapterFrame slot={slot} label={label} error={error} onRetry={again.run} tryAgain={again.label} elsewhere={elsewhere} anime={anime} rtl={rtl}>
      {(page) => images && reader && (
        <>
          {picture(chapterUrl, page, images[page - 1], learn)}
          <TranslatedLayer reader={reader} page={page} />
        </>
      )}
    </StripChapterFrame>
  )
}

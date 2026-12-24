import { useCallback, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { Series } from '../../../shared/types'
import { useLibrary } from '../state/library'
import type { ColumnControls } from './useColumn'
import type { Flow, Item } from './useFlow'
import type { Spoken } from './speaker'

/** The place is kept when the page has been still for this long, but only so often, and always when the reader is left. */
const REST_MS = 700
const EVERY_MS = 8000
/** With more than this share of the window above the first paragraph, there is a picture in view. */
const PICTURE_IN_VIEW = 0.35

interface Options {
  series: Series
  flow: Flow
  column: ColumnControls
  /** The chapter being read. */
  item: Item | undefined
  /** The sentence being read aloud. */
  spoken: Spoken | null
}

/** Keeps the reading place in the library, with what was learned about the chapter: that it was opened, and how long it is. */
export function useKeepPlace({ series, flow, column, item, spoken }: Options): void {
  const { setProgress, markChapterSeen, setChapterMeta } = useLibrary()
  const { reading } = column
  const keep = useCallback((): void => {
    const place = column.place()
    // Never for a chapter that did not open: a book that was moved must not turn page 200 into page 1.
    const laid = flow.laidOf(place.key)
    if (!laid) return
    // Under a picture the paragraph before it is kept: it brings the picture back with it.
    let page = place.gap > window.innerHeight * PICTURE_IN_VIEW && place.n > 1 ? place.n - 1 : place.n
    // The voice may be further down the page.
    if (spoken?.key === place.key && spoken.n > 0) page = spoken.n
    // A chapter whose end was seen is finished: going on begins with the next one.
    else if (reading.key === place.key && reading.percent >= 100) page = laid.paragraphs.length
    setProgress(series.id, { chapterKey: place.key, page: Math.max(1, page), variant: null })
  }, [column, flow, series.id, setProgress, spoken, reading])
  const now = useRef(keep)
  now.current = keep

  const kept = useRef(0)
  useEffect(() => {
    // Every change of the place writes the whole library file, which a weak PC feels: not more often than this.
    const timer = window.setTimeout(() => { kept.current = performance.now(); now.current() }, Math.max(REST_MS, kept.current + EVERY_MS - performance.now()))
    return () => window.clearTimeout(timer)
  }, [reading.key, reading.n, spoken?.n])
  useEffect(() => {
    // Before the library writes itself for the last time.
    const leaving = (): void => flushSync(() => now.current())
    const hidden = (): void => { if (document.hidden) now.current() }
    window.addEventListener('beforeunload', leaving, true)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('beforeunload', leaving, true)
      document.removeEventListener('visibilitychange', hidden)
      now.current()
    }
  }, [])

  const here = item?.laid ? item.chapter.key : null
  useEffect(() => { if (here) markChapterSeen(series.id, here) }, [here, series.id, markChapterSeen])
  const count = item?.laid?.paragraphs.length
  useEffect(() => { if (here && count) setChapterMeta(series.id, here, null, { pageCount: count }) }, [here, count, series.id, setChapterMeta])
}

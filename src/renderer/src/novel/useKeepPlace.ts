import { useCallback, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { Series } from '../../../shared/types'
import { beforeLastSave } from '../state/last-words'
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
  /** The last place in a chapter that is open: it is the one that counts while another is on its way, or cannot be read. */
  const last = useRef<{ chapterKey: string; page: number } | null>(null)
  const note = useCallback((): void => {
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
    last.current = { chapterKey: place.key, page: Math.max(1, page) }
  }, [column, flow, spoken, reading])
  const written = useRef('')
  const keep = useCallback((): void => {
    note()
    const mark = last.current && `${last.current.chapterKey}#${last.current.page}`
    // Written already: whatever became of the place since (the work may have gone to another site) stands.
    if (!mark || mark === written.current) return
    written.current = mark
    setProgress(series.id, { ...last.current!, variant: null })
  }, [note, series.id, setProgress])
  const now = useRef(keep)
  now.current = keep

  useEffect(note, [reading.key, reading.n, reading.percent, spoken?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  const kept = useRef(0)
  useEffect(() => {
    // Every change of the place writes the whole library file, which a weak PC feels: not more often than this.
    const timer = window.setTimeout(() => { kept.current = performance.now(); now.current() }, Math.max(REST_MS, kept.current + EVERY_MS - performance.now()))
    return () => window.clearTimeout(timer)
  }, [reading.key, reading.n, spoken?.n])
  useEffect(() => {
    const closing = beforeLastSave(() => flushSync(() => now.current()))
    const hidden = (): void => { if (document.hidden) now.current() }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      closing()
      document.removeEventListener('visibilitychange', hidden)
      now.current()
    }
  }, [])

  const here = item?.laid ? item.chapter.key : null
  useEffect(() => { if (here) markChapterSeen(series.id, here) }, [here, series.id, markChapterSeen])
  const count = item?.laid?.paragraphs.length
  useEffect(() => { if (here && count) setChapterMeta(series.id, here, null, { pageCount: count }) }, [here, count, series.id, setChapterMeta])
}

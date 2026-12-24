import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { kindOf, readsAsStrip } from '../../../shared/kinds'
import type { Series } from '../../../shared/types'
import { STRIP_WIDTH, clampStripWidth, pageView, stripFromShapes, type PageView, type WorkView } from '../../../shared/work-view'
import { clampZoom } from '../../../shared/gestures'
import type { PageSize } from '../pdf/renderer'
import { useLibrary } from '../state/library'

export interface WorkViewState {
  view: PageView
  /** Keep this with the work. */
  change(patch: WorkView): void
  /** Neither the work nor its kind says whether it is a strip: the shapes of its pictures are wanted. */
  unsure: boolean
  judge(shapes: readonly (PageSize | undefined)[]): void
  /** The person began to read: from now on nobody but them changes how the pages lie. */
  begin(): void
}

/**
 * How the open work is shown. Choices are kept with the work; one that is not in the library yet (its first
 * chapter is just being opened on a site) keeps them here until it is.
 */
export function useWorkView(series: Series | undefined): WorkViewState {
  const { library, updateSeries, learnKind } = useLibrary()
  const [early, setEarly] = useState<WorkView>({})
  const [seen, setSeen] = useState<boolean | null>(null)
  /** What it looked like when the person began to read. */
  const [begun, setBegun] = useState<boolean | null>(null)
  const id = series?.id
  const own = series?.view ?? early
  const byKind = !!series && readsAsStrip(kindOf(series))
  const looksLikeStrip = begun ?? (byKind || seen === true)
  const { readerPrefs } = library
  const view = useMemo(() => pageView(own, readerPrefs, looksLikeStrip), [own, readerPrefs, looksLikeStrip])

  const latest = useRef({ id, own })
  latest.current = { id, own }
  const change = useCallback((patch: WorkView) => {
    const { id, own } = latest.current
    const next = { ...own, ...patch }
    if (id) updateSeries(id, { view: next })
    else setEarly(next)
  }, [updateSeries])
  useEffect(() => {
    if (!id || !Object.keys(early).length) return
    change(early)
    setEarly({})
  }, [id, early, change])

  const judge = useCallback((shapes: readonly (PageSize | undefined)[]) => setSeen((old) => old ?? stripFromShapes(shapes)), [])
  const unsure = seen === null && begun === null && !byKind && own.strip === undefined && (own.mode ?? 'vertical') === 'vertical'

  // Seen once is known from then on: the next time it opens as a strip in the first frame.
  const found = seen === true && begun === null && own.strip === undefined
  const known = !!series?.workKind
  useEffect(() => {
    if (!found || !id) return
    change({ strip: true })
    if (!known) learnKind(id, { kind: 'manhwa', from: 'pages' })
  }, [found, id, known, change, learnKind])

  const mode = view.mode
  const begin = useCallback(() => {
    // Read downwards it may still become a strip: the place stays where it is.
    if (mode !== 'vertical') setBegun((old) => old ?? looksLikeStrip)
  }, [mode, looksLikeStrip])

  return { view, change, unsure, judge, begin }
}

/** The zoom of a view, as the buttons and keys change it. In a strip it is its width, up to that of the window. */
export function zoomOf({ mode, strip, stripWidth, zoom }: PageView, room: number): { zoom: number; most?: number; patch(zoom: number): WorkView } {
  if (mode !== 'vertical' || !strip) return { zoom, patch: (value) => ({ zoom: value }) }
  return {
    zoom: clampZoom(Math.min(stripWidth, room) / STRIP_WIDTH),
    most: clampZoom(room / STRIP_WIDTH),
    patch: (value) => ({ stripWidth: clampStripWidth(value * STRIP_WIDTH) })
  }
}

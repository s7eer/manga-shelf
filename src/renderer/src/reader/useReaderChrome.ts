import { useCallback, useEffect, useRef, useState } from 'react'

/** Distance from the top and bottom edges that calls the controls back. */
const TOP_ZONE = 96
const BOTTOM_ZONE = 120

export interface ReaderChrome {
  /** The controls are out of the way; only the page shows. */
  quiet: boolean
  /** The "Page view" options are open. */
  viewOpen: boolean
  hide(): void
  toggle(): void
  setViewOpen(open: boolean): void
}

/**
 * When the reader's controls show. They leave as soon as a page is turned and
 * come back when the mouse nears the top or bottom edge, on a click in the
 * middle of the page, or with the keyboard (Tab, through :focus-visible in CSS).
 * Options that are open, and errors, keep them on screen.
 */
export function useReaderChrome(pinned: boolean): ReaderChrome {
  const [quiet, setQuiet] = useState(false)
  const [viewOpen, setViewOpen] = useState(false)
  /** Shown only because the mouse is at an edge: leaving the edge hides them again. */
  const peeking = useRef(false)
  const state = useRef({ quiet, viewOpen })
  state.current = { quiet, viewOpen }

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const edge = event.clientY < TOP_ZONE || event.clientY > window.innerHeight - BOTTOM_ZONE
      if (edge && state.current.quiet) { peeking.current = true; setQuiet(false) }
      else if (!edge && peeking.current && !state.current.viewOpen) { peeking.current = false; setQuiet(true) }
    }
    // A tap on a hidden control only brings the controls back.
    const onTouch = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || !state.current.quiet) return
      if (!(event.target as Element | null)?.closest('.reader-chrome, .reader-bottom')) return
      setQuiet(false)
      document.addEventListener('click', (click) => { click.preventDefault(); click.stopPropagation() }, { capture: true, once: true })
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerdown', onTouch, true)
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerdown', onTouch, true)
    }
  }, [])

  const hide = useCallback(() => { peeking.current = false; setViewOpen(false); setQuiet(true) }, [])
  const toggle = useCallback(() => {
    peeking.current = false
    if (state.current.viewOpen) setViewOpen(false)
    else setQuiet((value) => !value)
  }, [])
  return { quiet: quiet && !pinned, viewOpen, hide, toggle, setViewOpen }
}

/** What a click on the page means: its outer thirds turn, the middle one shows or hides the controls. */
export function clickZone(clientX: number, width: number): 'left' | 'middle' | 'right' {
  return clientX < width / 3 ? 'left' : clientX > (width * 2) / 3 ? 'right' : 'middle'
}

import { useCallback, useEffect, useRef, useState } from 'react'

/** Distance from the top and bottom edges that calls the controls back. */
const TOP_ZONE = 96
const BOTTOM_ZONE = 120
/** Scrolled so far in one direction, the controls leave (down) or come back (up). */
const SCROLL_AWAY = 24
const SCROLL_BACK = 90
/** A step of the strip, or a new width, moves the page for less than this. */
const BY_CONTROLS_MS = 500

/** Reading goes on. A button that was used before still has the focus, and with the next key it would bring the bars back (reader.css). */
function leaveButton(): void {
  document.activeElement?.closest<HTMLElement>('.reader-chrome button, .reader-bottom button')?.blur()
}

/** What can be open over the page; only one at a time. */
export type ReaderPanel = 'view' | 'chapters' | 'pages'

export interface ReaderChrome {
  /** The controls are out of the way; only the page shows. */
  quiet: boolean
  /** The "Page view" options, the chapter list or all pages of the chapter. */
  panel: ReaderPanel | null
  hide(): void
  toggle(): void
  setPanel(panel: ReaderPanel | null): void
  /** A strip was scrolled this far, down or up. */
  scrolled(by: number): void
  /** A button or the zoom moves the strip now: that is not reading on, and the controls stay under the mouse. */
  stay(): void
}

/**
 * When the reader's controls show. They leave as soon as a page is turned or a
 * strip is scrolled down, and come back when it is scrolled up, when the mouse
 * nears the top or bottom edge, on a tap in the middle of the screen, or with the
 * keyboard (Tab, through :focus-visible in CSS). A panel that is open, and what is
 * `pinned` (an error, a question about translating), keep them on screen.
 */
export function useReaderChrome(pinned: boolean): ReaderChrome {
  const [quiet, setQuiet] = useState(false)
  const [panel, setPanel] = useState<ReaderPanel | null>(null)
  /** Shown only because the mouse is at an edge: leaving the edge hides them again. */
  const peeking = useRef(false)
  const state = useRef({ quiet, panel })
  state.current = { quiet, panel }
  /** Scrolled in one direction since it last changed. */
  const way = useRef(0)
  // What is asked about translating stands where the options are: they make room for it.
  useEffect(() => { if (pinned) setPanel((open) => (open === 'view' ? null : open)) }, [pinned])

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const edge = event.clientY < TOP_ZONE || event.clientY > window.innerHeight - BOTTOM_ZONE
      if (edge && state.current.quiet) { peeking.current = true; setQuiet(false) }
      else if (!edge && peeking.current && !state.current.panel) { peeking.current = false; leaveButton(); setQuiet(true) }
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

  const hide = useCallback(() => { peeking.current = false; leaveButton(); setPanel(null); setQuiet(true) }, [])
  const toggle = useCallback(() => {
    peeking.current = false
    if (state.current.panel) setPanel(null)
    else setQuiet((value) => !value)
  }, [])
  const steadyUntil = useRef(0)
  const stay = useCallback(() => { steadyUntil.current = performance.now() + BY_CONTROLS_MS }, [])
  const scrolled = useCallback((by: number) => {
    if (performance.now() < steadyUntil.current) return
    way.current = Math.sign(by) === Math.sign(way.current) ? way.current + by : by
    if (way.current > SCROLL_AWAY && !peeking.current) hide()
    else if (way.current < -SCROLL_BACK && state.current.quiet) { peeking.current = false; setQuiet(false) }
  }, [hide])
  return { quiet: quiet && !pinned && !panel, panel, hide, toggle, setPanel, scrolled, stay }
}

/** Many people click everything twice, and mean one page. Whoever clicks quickly from page to page loses only the second click. */
export const isSecondClick = (event: { detail: number }): boolean => event.detail === 2

/** Did a press hit the space around the pages? Beside them, above a shorter one, not the message of an error. */
export const isBesidePages = ({ target, currentTarget }: { target: EventTarget; currentTarget: EventTarget }): boolean =>
  target === currentTarget || (target as Element).id === 'spread'

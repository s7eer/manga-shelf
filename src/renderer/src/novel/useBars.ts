import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

/** Distance from the top and bottom edges that calls the bars back. */
const TOP_ZONE = 96
const BOTTOM_ZONE = 120
/** Read on by so many pixels the bars leave, gone back by so many they return. */
const LEAVE = 24
const RETURN = 90

/** The options that can be open over the bar at the foot. */
export type NovelPanel = 'look' | 'voice'

export interface Bars {
  /** The bars are out of the way; only the text shows. */
  quiet: boolean
  panel: NovelPanel | null
  setPanel(panel: NovelPanel | null): void
  toggle(): void
  /** The text was scrolled by so many pixels, on or back. */
  scrolled(by: number): void
}

/**
 * When the bars show, as in the strip reader: they leave while reading on, and
 * return when going back, when the mouse nears the top or bottom edge, on a press
 * on the text, or with the keyboard (Tab, through :focus-visible in CSS). Options
 * that are open keep them on screen, also while the page follows the voice.
 */
export function useBars(): Bars {
  const [quiet, setQuiet] = useState(false)
  const [panel, setPanel] = useState<NovelPanel | null>(null)
  /** Shown only because the mouse is at an edge: leaving the edge hides them again. */
  const peeking = useRef(false)
  const travel = useRef(0)
  const state = useRef({ quiet, panel })
  state.current = { quiet, panel }

  useEffect(() => {
    const onMove = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return
      const edge = event.clientY < TOP_ZONE || event.clientY > window.innerHeight - BOTTOM_ZONE
      if (edge && state.current.quiet) { peeking.current = true; setQuiet(false) }
      else if (!edge && peeking.current && !state.current.panel) { peeking.current = false; setQuiet(true) }
    }
    // A tap on a hidden bar only brings the bars back.
    const onTouch = (event: PointerEvent): void => {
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

  const toggle = useCallback(() => {
    peeking.current = false
    if (state.current.panel) setPanel(null)
    else setQuiet((now) => !now)
  }, [])
  const scrolled = useCallback((by: number) => {
    travel.current = Math.sign(by) === Math.sign(travel.current) ? travel.current + by : by
    if (travel.current > LEAVE && !state.current.quiet && !state.current.panel && !peeking.current) setQuiet(true)
    else if (travel.current < -RETURN && state.current.quiet) { peeking.current = false; setQuiet(false) }
  }, [])
  return useMemo(() => ({ quiet: quiet && !panel, panel, setPanel, toggle, scrolled }), [quiet, panel, toggle, scrolled])
}

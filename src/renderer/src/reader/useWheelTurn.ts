import { useEffect, useRef, type RefObject } from 'react'

/** Windows counts 120 for one notch of a mouse wheel, whatever the settings scroll by. */
const NOTCH = 120
/** Fingers on a touchpad send a stream of small numbers: after a turn the rest of the swipe is let go by. */
const TOUCHPAD_PAUSE_MS = 450
/** A pause this long begins a new movement. */
const IDLE_MS = 200
/** Lists and options that scroll themselves. */
const OWN = '.chapter-panel, .reader-tools, .translate-note'

interface Options {
  viewport: RefObject<HTMLElement | null>
  /** The wheel turns pages; otherwise it only scrolls. */
  turns: boolean
  /** Turn, or show the rest of a spread that is wider than the window. */
  onTurn(direction: 1 | -1): void
}

/**
 * The wheel turns the page, one for each notch; a page zoomed in further than the window scrolls as before. It
 * works everywhere in the reader: over the controls too, where a mouse that called them comes to rest.
 */
export function useWheelTurn({ viewport, turns, onTurn }: Options): void {
  const latest = useRef(onTurn)
  latest.current = onTurn
  useEffect(() => {
    const element = viewport.current
    const reader = element?.parentElement
    if (!element || !reader) return
    let sum = 0
    let last = -Infinity
    let pausedUntil = -Infinity
    const onWheel = (event: WheelEvent & { wheelDeltaY?: number }) => {
      // Ctrl zooms, and sideways movements belong to useSwipe.
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const target = event.target as Element
      const over = !element.contains(target)
      if (over && target.closest(OWN)) return
      if (!turns || element.scrollHeight > element.clientHeight + 1) {
        if (over) element.scrollBy({ top: event.deltaY })
        return
      }
      event.preventDefault()
      const now = performance.now()
      const by = event.wheelDeltaY ? -event.wheelDeltaY : event.deltaY * 1.2
      if (now - last > IDLE_MS || Math.sign(by) !== Math.sign(sum)) sum = 0
      last = now
      const mouse = by % NOTCH === 0
      if (!mouse && now < pausedUntil) return
      sum += by
      if (Math.abs(sum) < NOTCH) return
      const direction = sum > 0 ? 1 : -1
      sum = 0
      if (!mouse) pausedUntil = now + TOUCHPAD_PAUSE_MS
      latest.current(direction)
    }
    reader.addEventListener('wheel', onWheel, { passive: false })
    return () => reader.removeEventListener('wheel', onWheel)
  }, [viewport, turns])
}

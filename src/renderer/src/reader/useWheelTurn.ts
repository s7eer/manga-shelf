import { useEffect, useRef, type RefObject } from 'react'
import { Strokes, wheelTurns } from '../../../shared/gestures'
import { isLarger } from './layout'

/** What lies over the page has the wheel to itself: the sheet of keys, the list of chapters, a menu, the options and the note. */
const OWN = 'dialog, [role="dialog"], [role="menu"], .reader-tools, .translate-note'

interface Options {
  viewport: RefObject<HTMLElement | null>
  /** The wheel turns pages. Otherwise it only scrolls: in a strip, and over the message of a chapter that did not open. */
  turns: boolean
  /** Turn, or show the rest of a spread that is wider than the window. */
  onTurn(direction: 1 | -1): void
}

/**
 * The wheel turns the page, one for each notch, and so does a stroke of two fingers on a touchpad; a page zoomed in further
 * than the window scrolls as before. It works everywhere in the reader: over the controls too, where a mouse that called
 * them comes to rest.
 */
export function useWheelTurn({ viewport, turns, onTurn }: Options): void {
  const latest = useRef(onTurn)
  latest.current = onTurn
  useEffect(() => {
    const element = viewport.current
    const reader = element?.parentElement
    if (!element || !reader) return
    const strokes = new Strokes()
    const onWheel = (event: WheelEvent & { wheelDeltaY?: number }) => {
      // Ctrl zooms, and sideways movements belong to useSwipe.
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const target = event.target as Element
      const over = !element.contains(target)
      if (over && target.closest(OWN)) return
      if (!turns || isLarger(element, 'Height')) {
        if (over) element.scrollBy({ top: event.deltaY })
        return
      }
      event.preventDefault()
      const by = event.wheelDeltaY ? -event.wheelDeltaY : event.deltaY * 1.2
      const pages = wheelTurns(strokes, by, event.timeStamp)
      for (let left = Math.abs(pages); left > 0; left--) latest.current(pages > 0 ? 1 : -1)
    }
    reader.addEventListener('wheel', onWheel, { passive: false })
    return () => reader.removeEventListener('wheel', onWheel)
  }, [viewport, turns])
}

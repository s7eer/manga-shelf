import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Room } from './strip-rows'

/** As it was the last time: a page that is opened again stands at once. */
let last: Room | null = null
/** The rail (styles/system.css), its distance to the page, and a scroll bar. */
const guess = (): Room => ({ wide: window.innerWidth - (window.innerWidth <= 1000 ? 76 : 88) - 24 - 15, high: window.innerHeight })
/** No window is so small. While one is shown again or changes its screen it can have next to no width for a moment, and nothing is laid out for that. */
const LEAST = 320
const same = (a: Room, b: Room): boolean => Math.abs(a.wide - b.wide) < 1 && a.high === b.high

/**
 * The room for rows of strips: the width of an element without its padding, and the height of the window. It is measured once for a
 * whole page and handed to every row, so nothing else on the page has to be measured.
 */
export function useRoom<T extends HTMLElement>(): [RefObject<T | null>, Room] {
  const ref = useRef<T>(null)
  const [room, setRoom] = useState<Room>(() => (last && same(last, { ...guess(), wide: last.wide }) ? last : guess()))
  useLayoutEffect(() => {
    let wide = 0
    const take = () => {
      if (wide < LEAST) return
      const now = { wide, high: window.innerHeight }
      last = now
      setRoom((before) => (same(before, now) ? before : now))
    }
    const observer = new ResizeObserver(([entry]) => { wide = entry.contentRect.width; take() })
    observer.observe(ref.current!)
    window.addEventListener('resize', take)
    return () => { observer.disconnect(); window.removeEventListener('resize', take) }
  }, [])
  return [ref, room]
}

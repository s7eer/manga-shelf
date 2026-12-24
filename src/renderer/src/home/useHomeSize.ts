import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { clamp } from './day-page'

export interface HomeSize {
  /** The width beside the rail. */
  page: number
  /** How high the first part stands; its book hangs a quarter of that below it. */
  lead: number
}
const sizeOf = (page: number): HomeSize => ({ page, lead: clamp(200, Math.min(page * 0.23, window.innerHeight * 0.41), 620) })

/** The rail (styles/system.css) and a scroll bar. */
const guess = (): HomeSize => sizeOf(window.innerWidth - (window.innerWidth <= 1000 ? 76 : 88) - 15)
let last: HomeSize | null = null

/**
 * The size of Home, known before anything is drawn: from the window, or as it was the last time. Asking the page for it
 * would have everything laid out twice, which a slow PC feels. What the observer says then is only a correction.
 */
export function useHomeSize(): [RefObject<HTMLDivElement | null>, HomeSize] {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(() => (last && Math.abs(last.page - guess().page) < 20 ? sizeOf(last.page) : guess()))
  useLayoutEffect(() => {
    const element = ref.current!
    let page = 0
    const look = () => {
      if (!page) return
      const now = sizeOf(page)
      setSize((before) => (Math.abs(before.page - now.page) < 1 && Math.abs(before.lead - now.lead) < 0.5 ? before : now))
      last = now
    }
    const observer = new ResizeObserver(([entry]) => { page = entry.contentRect.width; look() })
    observer.observe(element)
    window.addEventListener('resize', look)
    return () => { observer.disconnect(); window.removeEventListener('resize', look) }
  }, [])
  return [ref, size]
}

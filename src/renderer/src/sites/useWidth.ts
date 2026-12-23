import { useLayoutEffect, useRef, useState } from 'react'

/** The last width measured, so a page that is opened again is laid out right in its first frame. */
let last = 0

/** The width of an element, kept current. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(last || window.innerWidth - 160)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => { if (element.clientWidth) { last = element.clientWidth; setWidth(last) } }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

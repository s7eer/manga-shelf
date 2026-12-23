import { useLayoutEffect, useState, type RefObject } from 'react'

/** The space pages can fill: the whole reader, which covers the window. Measured without transforms. */
export function useReaderSpace(viewport: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [available, setAvailable] = useState({ width: window.innerWidth, height: window.innerHeight })
  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const measure = () => {
      const width = Math.max(200, element.clientWidth)
      const height = Math.max(220, element.clientHeight)
      setAvailable((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [viewport])
  return available
}

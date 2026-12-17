import { useLayoutEffect, useState, type RefObject } from 'react'

/** Distance from the top of the document to `element`, ignoring CSS transforms on the way. */
function documentTop(element: HTMLElement): number {
  let top = 0
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop
  return top
}

interface Options {
  viewport: RefObject<HTMLElement | null>
  head: RefObject<HTMLElement | null>
  bottom: RefObject<HTMLElement | null>
  fullscreen: boolean
  /** Re-measure when the layout mode changes (the bottom bar can change height). */
  mode: string
}

/**
 * The space pages can fill: the viewport's width and the window height left
 * under the reader's header and above its bottom bar. Re-measured when the
 * window, header or bottom bar resize, and when fullscreen or the mode changes.
 */
export function useReaderSpace({ viewport, head, bottom, fullscreen, mode }: Options): { width: number; height: number } {
  const [available, setAvailable] = useState({ width: 900, height: 640 })
  useLayoutEffect(() => {
    const measure = () => {
      const element = viewport.current
      if (!element) return
      // Layout position, not getBoundingClientRect(): the view's entrance animation moves the
      // reader with a transform, and a measure taken mid-animation would size the pages too small
      // (nothing resizes when the animation ends, so the wrong size would stick).
      const top = documentTop(element)
      const bottomHeight = bottom.current?.offsetHeight ?? 40
      const height = Math.max(220, Math.floor(window.innerHeight - top - bottomHeight - (fullscreen ? 14 : 30)))
      const width = Math.max(200, element.clientWidth)
      setAvailable((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (head.current) observer.observe(head.current)
    if (bottom.current) observer.observe(bottom.current)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [fullscreen, mode, viewport, head, bottom])
  return available
}

import { useLayoutEffect, useState, type RefObject } from 'react'

export interface Space {
  width: number
  height: number
  /** Dots of the screen for each of these: 1.25 at 125 %. It changes when the window goes to another screen. */
  dots: number
}

const dotsNow = (): number => window.devicePixelRatio || 1

/** The space pages can fill: the whole reader, which covers the window. Measured without transforms, and to the dot. */
export function useReaderSpace(viewport: RefObject<HTMLElement | null>): Space {
  const [available, setAvailable] = useState<Space>(() => ({ width: window.innerWidth, height: window.innerHeight, dots: dotsNow() }))
  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const take = (wide: number, high: number) => {
      const dots = dotsNow()
      const width = Math.max(200, wide / dots)
      const height = Math.max(220, high / dots)
      setAvailable((old) => (old.width === width && old.height === height && old.dots === dots ? old : { width, height, dots }))
    }
    // The window went to another screen, or this one got another scale. The question only knows the scale it was asked with.
    let question: MediaQueryList | null = null
    const onScale = () => {
      question?.removeEventListener('change', onScale)
      question = window.matchMedia(`(resolution: ${dotsNow()}dppx)`)
      question.addEventListener('change', onScale)
      // Rounded by the browser to whole pixels of the page; the observer tells the dots themselves.
      take(Math.round(element.clientWidth * dotsNow()), Math.round(element.clientHeight * dotsNow()))
    }
    onScale()
    const observer = new ResizeObserver(([entry]) => {
      const [box] = entry.devicePixelContentBoxSize
      take(box.inlineSize, box.blockSize)
    })
    observer.observe(element, { box: 'device-pixel-content-box' })
    return () => { observer.disconnect(); question?.removeEventListener('change', onScale) }
  }, [viewport])
  return available
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AbortedRender, pageRenderer, type PagePiece } from '../pdf/renderer'
import { RenderingCancelledException } from 'pdfjs-dist'

interface Props {
  url: string
  page: number
  /** CSS width of the box the page is drawn in. */
  width: number
  priority?: number
  /** Only a piece of a long page. */
  piece?: PagePiece
  /** Bump to force a retry after a failed render. */
  retryToken?: number
  onError?: (error: unknown) => void
}

export const pixelWidth = (cssWidth: number): number => cssWidth * (window.devicePixelRatio || 1)

/** Put `next` in the host (or empty it) and free whatever was there if nothing else uses it. */
function show(host: HTMLElement, next: HTMLCanvasElement | null) {
  const previous = host.firstChild
  if (previous === next) return
  if (next) host.replaceChildren(next)
  else host.replaceChildren()
  pageRenderer.releaseIfUnused(previous)
}

/**
 * Shows a page rendered at its display size × devicePixelRatio. While a new
 * size renders, any older rendering of the same page is shown stretched.
 */
export function PageCanvas({ url, page, width, priority = 0, piece, retryToken = 0, onError }: Props) {
  const { index, of } = piece ?? { index: 0, of: 1 }
  const host = useRef<HTMLSpanElement>(null)
  const [settledWidth, setSettledWidth] = useState(width)
  // Keep the callback out of the render effect's dependencies: a parent that
  // sets an error state must not queue the same failing render again forever.
  const onErrorRef = useRef(onError)
  useEffect(() => { onErrorRef.current = onError }, [onError])

  // Debounce size changes (zooming, resizing) when something is already on screen.
  useEffect(() => {
    if (width === settledWidth) return
    const hasPlaceholder = !!host.current?.firstChild
    if (!hasPlaceholder) { setSettledWidth(width); return }
    const id = window.setTimeout(() => setSettledWidth(width), 140)
    return () => window.clearTimeout(id)
  }, [width, settledWidth])

  // Layout effect: a page that is already rendered (the reader renders the next spread before
  // turning) goes on screen before the first paint, so a new spread never shows an empty frame.
  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    let cancelled = false
    const target = pixelWidth(settledWidth)
    const part = of > 1 ? { index, of } : undefined
    const ready = pageRenderer.peek(url, page, target, part)
    if (ready) {
      show(element, ready)
      return
    }
    const placeholder = pageRenderer.peekAny(url, page, part)
    if (placeholder) show(element, placeholder)
    else if (element.firstChild && !(element.firstChild as HTMLCanvasElement).width) show(element, null)
    pageRenderer
      .render(url, page, target, { priority, piece: part })
      .then((canvas) => {
        if (!cancelled) show(element, canvas)
      })
      .catch((error) => {
        if (!cancelled && !(error instanceof AbortedRender) && !(error instanceof RenderingCancelledException)) onErrorRef.current?.(error)
      })
    return () => { cancelled = true }
  }, [url, page, settledWidth, priority, retryToken, index, of])

  // On unmount, detach the canvas and free it unless the cache still holds it.
  useEffect(() => {
    const element = host.current
    return () => { if (element) show(element, null) }
  }, [])

  // Two pieces share one edge, so no line shows between them.
  return <span className="page-host" ref={host} style={of > 1 ? { top: `${index / of * 100}%`, bottom: `${100 - (index + 1) / of * 100}%` } : undefined} />
}

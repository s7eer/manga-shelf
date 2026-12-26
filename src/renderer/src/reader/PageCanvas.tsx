import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { asTurn, type Turn } from '../../../shared/turned-pages'
import { rowsOf } from '../pdf/dots'
import { unfinishedFile, whenChanged } from '../pdf/pictures'
import { AbortedRender, pageRenderer, type PagePiece } from '../pdf/renderer'
import { RenderingCancelledException } from 'pdfjs-dist'
import { usePageTurn } from '../state/page-turns'
import { inDots } from './layout'

interface Props {
  url: string
  page: number
  /** The box the page is drawn in, also for a piece of it: whole dots, see layout.ts. */
  width: number
  height: number
  priority?: number
  /** Only a piece of a long page. */
  piece?: PagePiece
  /** Bump to force a retry after a failed render. */
  retryToken?: number
  onError?: (error: unknown) => void
  /** Its file could not be read, or ended too soon, and is whole now. */
  onMended?: () => void
}

export const pixelWidth = (cssWidth: number): number => cssWidth * (window.devicePixelRatio || 1)

/** A page that was turned a moment ago is turned as it lies there, until it is drawn anew (styles/turned.css). */
function turnShown(host: HTMLElement, turn: Turn) {
  const shown = host.firstChild
  const by = shown instanceof HTMLCanvasElement ? asTurn(turn - Number(shown.dataset.drawnTurned ?? 0)) : 0
  if (by) host.dataset.turn = String(by)
  else delete host.dataset.turn
}

/** Put `next` in the host (or empty it) and free whatever was there if nothing else uses it. */
function show(host: HTMLElement, next: HTMLCanvasElement | null) {
  const previous = host.firstChild
  if (previous === next) return
  if (next) host.replaceChildren(next)
  else host.replaceChildren()
  pageRenderer.releaseIfUnused(previous)
}

/**
 * Shows a page drawn at exactly the dots its box covers. While a new
 * size renders, any older rendering of the same page is shown stretched.
 */
export function PageCanvas({ url, page, width, height, priority = 0, piece, retryToken = 0, onError, onMended }: Props) {
  const { index, of } = piece ?? { index: 0, of: 1 }
  const host = useRef<HTMLSpanElement>(null)
  const turn = usePageTurn(url, page)
  /** In dots, so another screen with another scale is another size as well. */
  const { width: wide, height: high } = inDots({ width, height })
  const [settled, setSettled] = useState({ wide, high, turn })
  // Keep the callback out of the render effect's dependencies: a parent that
  // sets an error state must not queue the same failing render again forever.
  const told = useRef({ onError, onMended })
  useEffect(() => { told.current = { onError, onMended } }, [onError, onMended])
  /** Bumps when another file lies where that of the page could not be read. */
  const [look, setLook] = useState(0)

  // Debounce size changes (zooming, resizing) when something is already on screen.
  useEffect(() => {
    if (wide === settled.wide && high === settled.high && turn === settled.turn) return
    const hasPlaceholder = !!host.current?.firstChild
    if (!hasPlaceholder || turn !== settled.turn) { setSettled({ wide, high, turn }); return }
    const id = window.setTimeout(() => setSettled({ wide, high, turn }), 140)
    return () => window.clearTimeout(id)
  }, [wide, high, turn, settled])
  useLayoutEffect(() => { if (host.current) turnShown(host.current, turn) }, [turn])

  // Layout effect: a page that is already rendered (the reader renders the next spread before
  // turning) goes on screen before the first paint, so a new spread never shows an empty frame.
  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    let cancelled = false
    const target = { width: settled.wide, height: settled.high }
    const part = of > 1 ? { index, of } : undefined
    const ready = pageRenderer.peek(url, page, target, part)
    const placeholder = ready ?? pageRenderer.peekAny(url, page, part)
    if (placeholder) { show(element, placeholder); turnShown(element, settled.turn) }
    else if (element.firstChild && !(element.firstChild as HTMLCanvasElement).width) show(element, null)
    // One whose file could not be read is asked for once more: the renderer looks whether that has changed.
    if (ready && !unfinishedFile(ready)) return
    let stopWatching = (): void => {}
    pageRenderer
      .render(url, page, target, { priority, piece: part })
      .then((canvas) => {
        if (cancelled) return
        const before = element.firstChild
        show(element, canvas)
        turnShown(element, settled.turn)
        const file = unfinishedFile(canvas)
        if (file) stopWatching = whenChanged(file, () => setLook((value) => value + 1))
        else if (before instanceof HTMLCanvasElement && unfinishedFile(before)) told.current.onMended?.()
      })
      .catch((error) => {
        if (!cancelled && !(error instanceof AbortedRender) && !(error instanceof RenderingCancelledException)) told.current.onError?.(error)
      })
    return () => { cancelled = true; stopWatching() }
  }, [url, page, settled, priority, retryToken, look, index, of])

  // On unmount, detach the canvas and free it unless the cache still holds it.
  useEffect(() => {
    const element = host.current
    return () => { if (element) show(element, null) }
  }, [])

  // Two pieces share one edge, on a whole dot, so no line shows between them.
  const [from, to] = rowsOf(high, { index, of })
  return <span className="page-host" ref={host} style={of > 1 ? { top: `${from / high * 100}%`, bottom: `${100 - to / high * 100}%` } : undefined} />
}

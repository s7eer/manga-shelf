import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { clampZoom, wheelZoom } from '../../../shared/gestures'

/** A screen point and where it sat inside some element, as fractions of that element's box. */
interface Anchor {
  zoom: number
  clientX: number
  clientY: number
  element: Element | null
  fx: number
  fy: number
}

interface Options {
  viewport: RefObject<HTMLElement | null>
  zoom: number
  /** As large as it goes: a strip never becomes wider than the window. */
  most?: number
  setZoom(zoom: number): void
}

const CONTENT = ':scope > .reader-stage, :scope > .vertical-pages'

/** The pieces of one movement of the fingers follow each other this closely. */
const PINCH_REST_MS = 400

/** Fraction of `rect` at a client coordinate. */
const fraction = (value: number, start: number, size: number) => (size > 0 ? (value - start) / size : 0.5)

/**
 * Zoom that keeps the content under a point fixed: Ctrl + wheel anchors at the
 * mouse, `zoomBy`/`zoomTo` without a point anchor at the viewport centre.
 * The anchor is measured against the old layout, and the scroll position is
 * corrected in a layout effect once the new zoom has rendered.
 */
export function useAnchoredZoom({ viewport, zoom, most = Infinity, setZoom }: Options) {
  const pending = useRef<Anchor | null>(null)
  const current = useRef(zoom)
  current.current = zoom

  const record = useCallback((target: number, clientX: number, clientY: number): Anchor | null => {
    const root = viewport.current
    if (!root) return null
    // Prefer the page box under the point (stable across zoom), then the content wrapper.
    const hit = document.elementFromPoint(clientX, clientY)
    const page = hit && root.contains(hit) ? hit.closest('.page-button') : null
    const element = page ?? root.querySelector(CONTENT)
    if (element) {
      const rect = element.getBoundingClientRect()
      return { zoom: target, clientX, clientY, element, fx: fraction(clientX, rect.left, rect.width), fy: fraction(clientY, rect.top, rect.height) }
    }
    const rect = root.getBoundingClientRect()
    return {
      zoom: target, clientX, clientY, element: null,
      fx: fraction(root.scrollLeft + clientX - rect.left, 0, root.scrollWidth),
      fy: fraction(root.scrollTop + clientY - rect.top, 0, root.scrollHeight)
    }
  }, [viewport])

  const zoomTo = useCallback((value: number, point?: { clientX: number; clientY: number }) => {
    const next = clampZoom(Math.min(value, most))
    const from = pending.current?.zoom ?? current.current
    if (next === from) return
    const root = viewport.current
    let clientX = point?.clientX
    let clientY = point?.clientY
    if (root && (clientX === undefined || clientY === undefined)) {
      const rect = root.getBoundingClientRect()
      clientX = rect.left + root.clientWidth / 2
      clientY = rect.top + root.clientHeight / 2
    }
    pending.current = clientX === undefined || clientY === undefined ? null : record(next, clientX, clientY)
    setZoom(next)
  }, [viewport, record, setZoom, most])

  const zoomBy = useCallback((factor: number, point?: { clientX: number; clientY: number }) => {
    zoomTo((pending.current?.zoom ?? current.current) * factor, point)
  }, [zoomTo])

  // After the new zoom has laid out: scroll so the anchor is back under its point.
  useLayoutEffect(() => {
    const anchor = pending.current
    const root = viewport.current
    if (!anchor || !root || anchor.zoom !== zoom) return
    pending.current = null
    if (anchor.element && anchor.element.isConnected && root.contains(anchor.element)) {
      const rect = anchor.element.getBoundingClientRect()
      root.scrollLeft += rect.left + anchor.fx * rect.width - anchor.clientX
      root.scrollTop += rect.top + anchor.fy * rect.height - anchor.clientY
    } else {
      const rect = root.getBoundingClientRect()
      root.scrollLeft = anchor.fx * root.scrollWidth - (anchor.clientX - rect.left)
      root.scrollTop = anchor.fy * root.scrollHeight - (anchor.clientY - rect.top)
    }
  }, [zoom, viewport])

  /** Where the fingers have brought it, not rounded: many pieces of a pinch are too small to show by themselves. `held`: the Ctrl key is down. */
  const pinch = useRef({ exact: 0, last: -Infinity, held: false })
  // Ctrl + wheel (and touchpad pinch, which arrives as Ctrl + wheel) zooms at the mouse.
  useEffect(() => {
    const root = viewport.current
    if (!root) return
    const now = pinch.current
    const onKey = (event: KeyboardEvent | FocusEvent) => { now.held = event instanceof KeyboardEvent && event.ctrlKey }
    const onWheel = (event: WheelEvent & { wheelDeltaY?: number }) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      if (event.deltaY === 0) return
      const shown = pending.current?.zoom ?? current.current
      if (event.timeStamp - now.last > PINCH_REST_MS || clampZoom(now.exact) !== shown) now.exact = shown
      now.last = event.timeStamp
      now.exact = Math.min(5, most, Math.max(0.25, now.exact * wheelZoom({ deltaY: event.deltaY, wheelDeltaY: event.wheelDeltaY ?? 0 }, now.held)))
      zoomTo(now.exact, { clientX: event.clientX, clientY: event.clientY })
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('blur', onKey)
    return () => {
      root.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('blur', onKey)
    }
  }, [viewport, most, zoomTo])

  return { zoomBy, zoomTo }
}

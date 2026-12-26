import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Glide, type Spot } from './glide'
import type { Layout } from './layout'
import { nextStop, spreadStops } from './spread-stops'

interface Options {
  viewport: RefObject<HTMLElement | null>
  /** The spread on screen; null while there is none, and when a chapter is read downwards. */
  layout: Layout | null
  available: { width: number; height: number }
  rtl: boolean
  /** Changes with every new spread. */
  spread: string
}

export interface SpreadWindow {
  /** Show more of a spread that is larger than the window. False when there is no more of it: turn the page. */
  advance(direction: 1 | -1): boolean
  /** Which part the next spread opens on: its end when it is gone back to with Shift and Space. */
  openAt(where: 'start' | 'end'): void
  /** Back to the page that is read first, also when the spread stays the same. */
  toStart(): void
  hold(direction: 1 | -1): void
  release(): void
}

/**
 * The window over a spread that is larger than it. It opens on the page that is read first (the right one in
 * a book from right to left), and goes over the rest of the spread before the page is turned.
 */
export function useSpreadWindow({ viewport, layout, available, rtl, spread }: Options): SpreadWindow {
  const [glide] = useState(() => new Glide(() => viewport.current))
  const widths = layout?.boxes.map((box) => box.width).join() ?? ''
  const height = layout?.height ?? 0
  const stops = useMemo(
    () => (widths ? spreadStops({ widths: widths.split(',').map(Number), height, window: available, rtl }) : []),
    [widths, height, available, rtl]
  )
  /** Where a new spread opens. It stays there, also while its sizes are still coming, until somebody moves it. */
  const pinned = useRef<'start' | 'end' | null>('start')
  const next = useRef<'start' | 'end'>('start')
  const placed = useRef<Spot & { width: number; height: number } | null>(null)
  const seen = useRef('')

  useLayoutEffect(() => {
    const root = viewport.current
    if (!root || !stops.length) return
    if (seen.current !== spread) {
      seen.current = spread
      pinned.current = next.current
      next.current = 'start'
      glide.stop()
    }
    if (!pinned.current) return
    root.scrollTo(pinned.current === 'end' ? stops[stops.length - 1] : stops[0])
    placed.current = { left: root.scrollLeft, top: root.scrollTop, width: root.clientWidth, height: root.clientHeight }
  }, [viewport, stops, spread, glide])

  useEffect(() => {
    const root = viewport.current
    if (!root) return
    const onScroll = () => {
      const at = placed.current
      // A window that changes its size moves the page by itself: it is placed anew in a moment.
      if (!at || at.width !== root.clientWidth || at.height !== root.clientHeight) return
      if (Math.abs(root.scrollLeft - at.left) > 1 || Math.abs(root.scrollTop - at.top) > 1) pinned.current = null
    }
    const takeOver = () => glide.stop()
    root.addEventListener('scroll', onScroll, { passive: true })
    root.addEventListener('wheel', takeOver, { passive: true })
    root.addEventListener('pointerdown', takeOver)
    return () => {
      root.removeEventListener('scroll', onScroll)
      root.removeEventListener('wheel', takeOver)
      root.removeEventListener('pointerdown', takeOver)
      glide.stop()
    }
  }, [viewport, glide])

  const latest = useRef(stops)
  latest.current = stops
  return useMemo(() => ({
    advance(direction) {
      const to = latest.current.length > 1 ? nextStop(latest.current, glide.goal(), direction) : null
      if (to) glide.to(to)
      return !!to
    },
    openAt(where) { next.current = where },
    toStart() {
      next.current = 'start'
      const [first] = latest.current
      if (!first) return
      glide.stop()
      pinned.current = 'start'
      const root = viewport.current
      root?.scrollTo(first)
      placed.current = root && { ...first, width: root.clientWidth, height: root.clientHeight }
    },
    hold: (direction) => glide.hold(direction),
    release: () => glide.release()
  }), [viewport, glide])
}

import { useMemo, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import { prefersReducedMotion } from '../state/motion'

/** How far a cover turns towards the pointer, in degrees. */
const TURN_X = 9
const TURN_Y = 21
/** Pixels the mouse may move before a press becomes a drag instead of a click. */
const DRAG_START = 6

/**
 * Turns the cover under the pointer towards it, with a light that follows. Written
 * straight to the element: a render per mouse move would make a long shelf stutter.
 */
export function tiltBook(event: PointerEvent): void {
  if (event.pointerType === 'touch' || prefersReducedMotion()) return
  const book = (event.target as Element).closest<HTMLElement>('.book')
  if (!book) return
  // The button itself never turns, so its box is a steady frame to measure in.
  const box = book.getBoundingClientRect()
  const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
  const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height))
  book.style.setProperty('--turn-y', `${((x - 0.5) * 2 * TURN_Y).toFixed(1)}deg`)
  book.style.setProperty('--turn-x', `${((0.5 - y) * 2 * TURN_X).toFixed(1)}deg`)
  book.style.setProperty('--light-x', `${(x * 100).toFixed(0)}%`)
  book.style.setProperty('--light-y', `${(y * 100).toFixed(0)}%`)
}

/** Lets the mouse pull a sideways scroller along; a plain click still reaches what is under it. */
export function useDragScroll(scroller: RefObject<HTMLElement | null>) {
  return useMemo(() => {
    let from: { x: number; scroll: number } | null = null
    let moved = false
    const end = () => {
      from = null
      scroller.current?.classList.remove('is-dragging')
    }
    return {
      onPointerDown(event: PointerEvent) {
        moved = false
        if (event.pointerType === 'mouse' && event.button === 0 && scroller.current) from = { x: event.clientX, scroll: scroller.current.scrollLeft }
      },
      onPointerMove(event: PointerEvent) {
        const box = scroller.current
        if (!from || !box) return
        // The button was let go outside the window.
        if (!(event.buttons & 1)) return end()
        const distance = event.clientX - from.x
        if (!moved && Math.abs(distance) < DRAG_START) return
        if (!moved) {
          moved = true
          box.setPointerCapture(event.pointerId)
          box.classList.add('is-dragging')
        }
        box.scrollLeft = from.scroll - distance
      },
      onPointerUp: end,
      onPointerCancel: end,
      onClickCapture(event: MouseEvent) {
        // The click that ends a drag chooses nothing. Keyboard clicks have no pointer before them.
        if (moved && event.detail > 0) { event.preventDefault(); event.stopPropagation() }
        moved = false
      }
    }
  }, [scroller])
}

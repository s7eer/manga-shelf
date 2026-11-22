import { useEffect, useRef, type RefObject } from 'react'
import { swipeDelta } from '../../../shared/gestures'

/** A click arriving this soon after a swipe is the swipe's own click and is dropped. */
export const SWIPE_CLICK_GUARD_MS = 350
/** Accumulated touchpad deltaX needed for one turn. */
export const WHEEL_TURN_DISTANCE = 120
/** After a touchpad turn, further horizontal wheel turns are ignored for this long. */
export const WHEEL_COOLDOWN_MS = 450
/** A pause this long between wheel events starts a new touchpad gesture. */
const WHEEL_IDLE_RESET_MS = 200

interface Options {
  /** Element that receives the gestures (the reader viewport). */
  target: RefObject<HTMLElement | null>
  enabled: boolean
  rtl: boolean
  onTurn(delta: 1 | -1): void
}

/**
 * Swipe page turning for the paged reader modes: touch/pen swipes and
 * two-finger horizontal touchpad scrolls. Swallows the click that follows a
 * swipe so the page buttons underneath do not turn a second time.
 */
export function useSwipe({ target, enabled, rtl, onTurn }: Options): void {
  const latest = useRef({ rtl, onTurn })
  useEffect(() => { latest.current = { rtl, onTurn } })

  useEffect(() => {
    const element = target.current
    if (!element || !enabled) return
    let gesture: { id: number; x: number; y: number } | null = null
    let lastSwipe = -Infinity
    let wheelSum = 0
    let lastWheel = -Infinity
    let wheelBlockedUntil = -Infinity

    const turn = (delta: 1 | -1) => latest.current.onTurn(delta)

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.pointerType === 'mouse') return
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }
    const onPointerUp = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.id) return
      const dx = event.clientX - gesture.x
      const dy = event.clientY - gesture.y
      gesture = null
      const delta = swipeDelta(dx, dy, latest.current.rtl)
      if (delta === null) return
      lastSwipe = performance.now()
      turn(delta)
    }
    const onPointerCancel = () => { gesture = null }
    // Capture phase on the viewport runs before React's delegated click handlers.
    const onClick = (event: MouseEvent) => {
      if (event.detail && performance.now() - lastSwipe < SWIPE_CLICK_GUARD_MS) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      // Zoomed in: horizontal scrolling pans the page instead.
      if (element.scrollWidth > element.clientWidth + 1) return
      event.preventDefault()
      const now = performance.now()
      if (now < wheelBlockedUntil) { wheelSum = 0; lastWheel = now; return }
      if (now - lastWheel > WHEEL_IDLE_RESET_MS || Math.sign(event.deltaX) !== Math.sign(wheelSum)) wheelSum = 0
      lastWheel = now
      // Line/page delta modes are rare on touchpads; scale them to pixels.
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1
      wheelSum += event.deltaX * scale
      if (Math.abs(wheelSum) < WHEEL_TURN_DISTANCE) return
      // Fingers moving right scroll content left (negative deltaX): the same
      // finger direction as a touch swipe gives the same turn.
      const delta = swipeDelta(-wheelSum, 0, latest.current.rtl)
      wheelSum = 0
      wheelBlockedUntil = now + WHEEL_COOLDOWN_MS
      if (delta !== null) turn(delta)
    }

    element.addEventListener('pointerdown', onPointerDown)
    element.addEventListener('pointerup', onPointerUp)
    element.addEventListener('pointercancel', onPointerCancel)
    element.addEventListener('click', onClick, true)
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('pointerup', onPointerUp)
      element.removeEventListener('pointercancel', onPointerCancel)
      element.removeEventListener('click', onClick, true)
      element.removeEventListener('wheel', onWheel)
    }
  }, [target, enabled])
}

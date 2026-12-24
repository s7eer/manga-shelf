import { useSyncExternalStore } from 'react'
import { isLight } from './light'

const query = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

/** The person asked Windows for less movement, or the PC has little to spare for it. */
export const prefersReducedMotion = (): boolean => !!query?.matches || isLight()

/** For scrolling to something. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth')

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (listener) => {
      query?.addEventListener('change', listener)
      return () => query?.removeEventListener('change', listener)
    },
    prefersReducedMotion
  )
}

export const DOOR = { duration: 420, easing: 'cubic-bezier(.2,.75,.22,1)' }

const running = new Set<Animation>()

/** Element.animate that is tracked so every running animation can be cancelled at once. */
export function play(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation {
  const animation = element.animate(frames, options)
  running.add(animation)
  const done = () => running.delete(animation)
  animation.finished.then(done, done)
  return animation
}

export function clearMotion(): void {
  for (const animation of running) animation.cancel()
  running.clear()
}

query?.addEventListener('change', (event) => {
  if (event.matches) clearMotion()
})

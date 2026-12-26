/** Things that change their place glide there. Where they come from is worked out by whoever moves them, so nothing has to be measured. */
import { play, prefersReducedMotion } from '../state/motion'

/** --move and --ease in styles/system.css. */
const MOVE = { duration: 350, easing: 'cubic-bezier(.2, .8, .2, 1)' }
export function glide(element: Element | null | undefined, { x = 0, y = 0 }: { x?: number; y?: number }): void {
  if (element && (x || y) && !prefersReducedMotion()) play(element, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], MOVE)
}

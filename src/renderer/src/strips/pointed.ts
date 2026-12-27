/**
 * The strip the mouse rests on: `data-pointed`, for everything that opens there (styles/lean-strip.css). :hover would also follow a
 * page that scrolls under a resting mouse: each strip on its way opens and closes, and the window is drawn anew in every frame.
 */
import { movesFor, whenStill } from '../state/page-moves'

let over: HTMLElement | null = null
let pointed: HTMLElement | null = null
let waits = false
let onRest: ((strip: HTMLElement) => void) | null = null

function leave(): void {
  pointed?.removeAttribute('data-pointed')
  pointed = null
}
function settle(): void {
  waits = false
  if (over === pointed || !over?.isConnected) return
  leave()
  pointed = over
  pointed.setAttribute('data-pointed', '')
  onRest?.(pointed)
}
function enter({ target, pointerType }: PointerEvent): void {
  // A finger that scrolls presses on what it touches, and does not point. The place of a strip that is on its way is no button.
  const next = pointerType === 'touch' || !(target instanceof Element) ? null : target.closest<HTMLElement>('button.lean')
  if (next === over) return
  over = next
  again()
}
/** Nothing is pointed at until the page stands still. */
function again(): void {
  leave()
  if (waits) return
  waits = true
  whenStill(settle)
}

/** Begins once, with the first strip. `rested` is called for each strip the mouse comes to rest on. */
export function watchPointing(rested: (strip: HTMLElement) => void): void {
  if (onRest) return
  onRest = rested
  // Asked once, so that a scroll is known there before it is heard here.
  movesFor()
  document.addEventListener('pointerover', enter, { passive: true })
  document.documentElement.addEventListener('pointerleave', () => { over = null; leave() })
  window.addEventListener('scroll', again, { capture: true, passive: true })
}

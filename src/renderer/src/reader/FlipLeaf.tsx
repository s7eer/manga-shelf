import { useLayoutEffect, useRef } from 'react'
import { play } from '../state/motion'
import { composeHalf, type Layout, type Printed, type Side } from './layout'

/** Everything a page turn shows over the new spread, which is already in place under it. */
export interface FlipSpec {
  id: number
  /** Which half of the spread lifts: the left half swings right, and vice versa. */
  side: Side
  /** The page that lifts. */
  front: HTMLCanvasElement
  /** The next page, printed on its back. */
  back: HTMLCanvasElement
  /** The old page on the other half. It stays until the leaf lands on it. */
  still: HTMLCanvasElement
  /** The two spreads clearly differ in size, so the leaf does not cover all of the old page when it lands. */
  uneven: boolean
  /** Where the fold is on the new spread, and the size of one side of it. */
  spine: number
  top: number
  width: number
  height: number
}

/** Scans of one chapter differ by a few pixels; only this much more is another size of page. */
const OTHER_SIZE = 0.06
const differs = (a: number, b: number): boolean => Math.abs(a - b) > Math.max(a, b) * OTHER_SIZE

/** Take the pictures for a turn from one spread to another. Each side is large enough for both of them. */
export function makeFlip(id: number, side: Side, from: { layout: Layout } & Printed, to: { layout: Layout } & Printed): FlipSpec {
  const other: Side = side === 'left' ? 'right' : 'left'
  const size = { width: Math.max(from.layout.width, to.layout.width) / 2, height: Math.max(from.layout.height, to.layout.height) }
  return {
    id, side, ...size,
    uneven: differs(from.layout.width, to.layout.width) || differs(from.layout.height, to.layout.height),
    spine: to.layout.width / 2,
    top: (to.layout.height - size.height) / 2,
    front: composeHalf(from.layout, side, size, from),
    still: composeHalf(from.layout, other, size, from),
    back: composeHalf(to.layout, other, size, to)
  }
}

/** The leaf stands upright after a quarter of the time: long enough to see it lift, and the next page to come over. */
const TURN: KeyframeAnimationOptions = { duration: 360, easing: 'cubic-bezier(.3,.35,.2,1)', fill: 'forwards' }

/** One leaf turning over (360 ms), as in a book: the next page is on its back. */
export function FlipLeaf({ spec, onDone }: { spec: FlipSpec; onDone: () => void }) {
  const leaf = useRef<HTMLDivElement>(null)
  const front = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)
  const still = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!leaf.current || !front.current || !back.current || !still.current) return
    front.current.replaceChildren(spec.front)
    back.current.replaceChildren(spec.back)
    still.current.replaceChildren(spec.still)
    const animations = [
      // Only the angle may change here. A filter, opacity or overflow on the leaf would flatten it, and then
      // its back shows the front from behind instead of the next page.
      // fill: 'forwards' keeps the leaf at 180° once it lands. Without it the leaf snaps back to 0° (showing
      // the previous page) for a frame or two until React removes it: a visible flash.
      play(leaf.current, [{ transform: 'rotateY(0deg)' }, { transform: `rotateY(${spec.side === 'left' ? 180 : -180}deg)` }], TURN),
      // While the leaf stands up there is a shadow in the fold and around it; the paper itself stays white.
      play(front.current, [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }], { ...TURN, pseudoElement: '::after' }),
      play(back.current, [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { ...TURN, pseudoElement: '::after' })
    ]
    if (spec.uneven) animations.push(play(still.current, [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], TURN))
    const finish = () => {
      for (const element of [leaf.current, still.current]) if (element) element.style.visibility = 'hidden'
      onDone()
    }
    animations[0].finished.then(finish, finish)
    return () => {
      for (const animation of animations) animation.cancel()
      // The snapshots are full-size bitmaps; free them now rather than at the next GC.
      for (const canvas of [spec.front, spec.back, spec.still]) {
        canvas.remove()
        canvas.width = 0
        canvas.height = 0
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.id])

  const { spine, top, width, height } = spec
  const left = { left: spine - width, top, width, height }
  const right = { left: spine, top, width, height }
  return (
    <>
      <div ref={still} className="flip-still" aria-hidden="true" style={spec.side === 'left' ? right : left} />
      <div ref={leaf} className={`flip-leaf from-${spec.side}${spec.uneven ? ' is-uneven' : ''}`} aria-hidden="true" style={spec.side === 'left' ? left : right}>
        <div ref={front} className="flip-face is-front" />
        <div ref={back} className="flip-face is-back" />
      </div>
    </>
  )
}

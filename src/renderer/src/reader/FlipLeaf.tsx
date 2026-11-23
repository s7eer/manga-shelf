import { useLayoutEffect, useRef } from 'react'
import { DOOR, play } from '../state/motion'

export interface FlipSpec {
  id: number
  /** Which half of the spread lifts: the left half swings right, and vice versa. */
  side: 'left' | 'right'
  front: HTMLCanvasElement
  back: HTMLCanvasElement
  left: number
  top: number
  width: number
  height: number
}

/** The prototype's 3D page turn (360 ms), generalised to any spread layout. */
export function FlipLeaf({ spec, onDone }: { spec: FlipSpec; onDone: () => void }) {
  const leaf = useRef<HTMLDivElement>(null)
  const front = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!leaf.current || !front.current || !back.current) return
    front.current.replaceChildren(spec.front)
    back.current.replaceChildren(spec.back)
    const degrees = spec.side === 'left' ? 180 : -180
    const animation = play(leaf.current, [
      { transform: 'rotateY(0deg)', filter: 'brightness(1)' },
      { filter: 'brightness(.74)', offset: 0.55 },
      { transform: `rotateY(${degrees}deg)`, filter: 'brightness(1)' }
    // fill: 'forwards' keeps the leaf at 180° once it lands. Without it the leaf snaps back to
    // 0° (showing the previous page) for a frame or two until React removes it: a visible flash.
    ], { ...DOOR, duration: 360, fill: 'forwards' })
    const finish = () => {
      if (leaf.current) leaf.current.style.visibility = 'hidden'
      onDone()
    }
    animation.finished.then(finish, finish)
    return () => {
      animation.cancel()
      // The two snapshots are full-size bitmaps; free them now rather than at the next GC.
      for (const canvas of [spec.front, spec.back]) {
        canvas.remove()
        canvas.width = 0
        canvas.height = 0
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.id])

  return (
    <div
      ref={leaf}
      className={`flip-leaf ${spec.side === 'left' ? 'forward' : 'backward'}`}
      aria-hidden="true"
      style={{
        left: spec.left,
        top: spec.top,
        width: spec.width,
        height: spec.height,
        transformOrigin: spec.side === 'left' ? 'right center' : 'left center'
      }}
    >
      <div ref={front} className="page-button flip-face front" />
      <div ref={back} className="page-button flip-face reverse" />
    </div>
  )
}

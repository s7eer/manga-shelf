import { useCallback, useRef, useState } from 'react'

/** A turn that waits longer than this says so. */
const SAY_SO_MS = 150

export interface Wait {
  /** The reader is still where the turn began. */
  still(): boolean
  end(): void
}

export interface WaitingTurn {
  /** A turn from here is waiting for its pages. */
  busy(): boolean
  /** It has waited long enough to say so. */
  pending: boolean
  startWaiting(): Wait
}

/**
 * A turn that waits for its pages belongs to the place it began at. Whoever goes somewhere else meanwhile (the slider,
 * Home, another chapter, another view) stays there: that turn is dropped, and the next one need not wait for it.
 * `place` is different after everything that moves the reader.
 */
export function useWaitingTurn(place: string): WaitingTurn {
  /** Counted, because somebody may be back at the same place while the turn still waits. */
  const moves = useRef({ place, count: 0 })
  if (moves.current.place !== place) moves.current = { place, count: moves.current.count + 1 }
  /** How often the reader had moved when the turn that waits began. */
  const waiting = useRef<number | null>(null)
  const [slow, setSlow] = useState<number | null>(null)

  const busy = useCallback(() => waiting.current === moves.current.count, [])
  const startWaiting = useCallback((): Wait => {
    const from = moves.current.count
    waiting.current = from
    const timer = window.setTimeout(() => setSlow(from), SAY_SO_MS)
    return {
      still: () => moves.current.count === from,
      end() {
        window.clearTimeout(timer)
        if (waiting.current === from) waiting.current = null
        setSlow((value) => (value === from ? null : value))
      }
    }
  }, [])
  return { busy, pending: slow === moves.current.count, startWaiting }
}

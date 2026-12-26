import { useCallback, useEffect, useRef, useState } from 'react'

/** A turn that waits longer than this says so. */
const SAY_SO_MS = 150
/** Somebody who leafs quickly is a few presses ahead of the pages. More than these are not made up for. */
const MOST = 4
/** Presses that came later into a wait were impatience, and those made up for later than this would be a surprise. */
const SOON_MS = 500
const LATEST_MS = 1500

export interface Wait {
  /** The reader is still where the turn began. */
  still(): boolean
  /** `made`: the reader goes on to the new place with the same render. */
  end(made: boolean): void
}

/** How the reader turns from where it is. */
export interface Ways {
  turn(delta: 1 | -1, keepControls?: boolean, atEnd?: boolean): Promise<void>
  /** Space and the wheel: the rest of what is on screen first. */
  advance(delta: 1 | -1): void
}

export interface WaitingTurn {
  /** A turn from here is waiting for its pages. */
  busy(): boolean
  /** It has waited long enough to say so. */
  pending: boolean
  startWaiting(): Wait
  /** A press that came while the reader was busy. It is made up for after the turn, from the place the reader is at then. */
  keep(press: (ways: Ways) => void): void
  /** Told with every render. */
  follow(ways: Ways): void
}

/**
 * A turn that waits for its pages belongs to the place it began at. Whoever goes somewhere else meanwhile (the slider,
 * Home, another chapter, another view) stays there: that turn is dropped with the presses that came after it, and the next
 * one need not wait. Otherwise those presses are made up for, one after the other. `place` is different after everything
 * that moves the reader.
 */
export function useWaitingTurn(place: string): WaitingTurn {
  const [made, setMade] = useState(0)
  const kept = useRef<{ press(ways: Ways): void; at: number }[]>([])
  /** Counted, because somebody may be back at the same place while the turn still waits. */
  const moves = useRef({ place, made, count: 0 })
  if (moves.current.place !== place || moves.current.made !== made) {
    if (moves.current.made === made) kept.current = []
    moves.current = { place, made, count: moves.current.count + 1 }
  }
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
      end(isMade) {
        window.clearTimeout(timer)
        if (isMade) setMade((count) => count + 1)
        else if (waiting.current === from) waiting.current = null
        setSlow((value) => (value === from ? null : value))
      }
    }
  }, [])

  const keep = useCallback((press: (ways: Ways) => void) => {
    const at = performance.now()
    const [first] = kept.current
    if (first && at - first.at > LATEST_MS) kept.current = []
    else if (first && (at - first.at > SOON_MS || kept.current.length >= MOST)) return
    kept.current.push({ press, at })
  }, [])
  const ways = useRef<Ways | null>(null)
  const follow = useCallback((now: Ways) => { ways.current = now }, [])
  // After every render: one of them brings the reader to the new place.
  useEffect(() => {
    while (kept.current.length && !busy()) {
      const { press, at } = kept.current.shift()!
      if (ways.current && performance.now() - at < LATEST_MS) press(ways.current)
    }
  })
  return { busy, pending: slow === moves.current.count, startWaiting, keep, follow }
}

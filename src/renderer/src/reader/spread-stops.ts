/**
 * Where the window stops on a spread that is larger than it, in the order the pages are read. A spread opens
 * on the first of them, and Space goes from one to the next before it turns the page. Pure numbers.
 */

export interface Stop {
  left: number
  top: number
}

interface Sheet {
  /** Widths from left to right, as they lie on the screen. */
  widths: readonly number[]
  height: number
  window: { width: number; height: number }
  rtl: boolean
}

/** So much of the window goes by with one step; the rest shows where you were. */
const STEP = 0.85
/** Less than this much of the window is not worth a stop of its own. */
const WORTH = 0.08

/** Stops from `from` to `to`, evenly, no further apart than a step. */
function along(from: number, to: number, size: number): number[] {
  const way = Math.abs(to - from)
  if (way < size * WORTH) return [from]
  const steps = Math.ceil(way / (size * STEP))
  return Array.from({ length: steps + 1 }, (_, index) => Math.round(from + (to - from) * index / steps))
}

export function spreadStops({ widths, height, window, rtl }: Sheet): Stop[] {
  const width = widths.reduce((sum, each) => sum + each, 0)
  const right = Math.max(0, width - window.width)
  const tops = along(0, Math.max(0, height - window.height), window.height)
  if (right < 1) return tops.map((top) => ({ left: 0, top }))
  const within = (left: number): number => Math.min(right, Math.max(0, left))
  let x = 0
  const pages = widths.map((each) => {
    const from = x
    x += each
    // A page that fits is shown whole; a wider one is crossed from the side it is read from.
    const [near, far] = rtl ? [x - window.width, from] : [from, x - window.width]
    return along(within(near), each > window.width ? within(far) : within(near), window.width)
  })
  if (rtl) pages.reverse()
  const stops = pages.flatMap((lefts) => tops.flatMap((top) => lefts.map((left) => ({ left, top }))))
  // Two pages that show almost the same are one stop.
  return stops.filter((stop, index) => index === 0 || Math.abs(stop.left - stops[index - 1].left) >= window.width * WORTH || Math.abs(stop.top - stops[index - 1].top) >= 1)
}

/** The stop after (or before) where the window is now; null when there is no more of this spread. */
export function nextStop(stops: readonly Stop[], at: Stop, direction: 1 | -1): Stop | null {
  const apart = (stop: Stop): number => Math.hypot(stop.left - at.left, stop.top - at.top)
  let nearest = 0
  stops.forEach((stop, index) => { if (apart(stop) < apart(stops[nearest])) nearest = index })
  return stops[nearest + direction] ?? null
}

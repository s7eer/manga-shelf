/** Pure gesture and zoom math for the reader (no DOM), shared with the unit tests. */

/** Minimum horizontal travel (px) for a touch/pen swipe. */
export const SWIPE_MIN_DX = 32
/** Horizontal travel must exceed vertical travel by this factor. */
export const SWIPE_RATIO = 1.3

/**
 * Turn direction for a horizontal movement of the finger (dx > 0 = moved right).
 * Right-to-left books: a swipe to the right is NEXT. Left-to-right books mirror it.
 * Returns null when the movement is not a swipe.
 */
export function swipeDelta(dx: number, dy: number, rtl: boolean): 1 | -1 | null {
  if (Math.abs(dx) < SWIPE_MIN_DX || Math.abs(dx) < SWIPE_RATIO * Math.abs(dy)) return null
  return (dx > 0) === rtl ? 1 : -1
}

/** Reader zoom: 0.25 to 5, two decimals. */
export const clampZoom = (zoom: number) => Math.round(Math.min(5, Math.max(0.25, zoom)) * 100) / 100

/* ---------- the wheel and the touchpad ---------- */

/** Windows counts 120 for one notch of a mouse wheel, whatever the settings scroll by. */
const NOTCH = 120

/** One notch of the wheel with Ctrl. */
const ZOOM_STEP = 1.1
/** So far (px) one notch scrolls at least, with "one line" set in Windows. No piece of a pinch says as much. */
const LEAST_NOTCH = 33

/**
 * How much larger one event of the wheel with Ctrl makes a page. A pinch on a touchpad comes as the same event, in many small
 * pieces, and the browser calls each of them a whole notch. How much further the fingers went apart is only in `deltaY`, as
 * 100 times its logarithm: with all pieces the page grows as much as they did. `held`: the Ctrl key is really down.
 */
export function wheelZoom({ deltaY, wheelDeltaY }: { deltaY: number; wheelDeltaY: number }, held: boolean): number {
  const isPinch = !held && Math.abs(deltaY) < LEAST_NOTCH
  return isPinch ? Math.exp(-deltaY / 100) : ZOOM_STEP ** (wheelDeltaY / NOTCH)
}

/** So far two fingers go for one page. */
const STROKE = 120
/** Nothing for this long: the fingers rest, or were lifted and what ran on after them is over. */
const REST_MS = 200
/** The speed is taken over so long: single events come early or late. */
const SPAN_MS = 80
/** A stroke that slowed down to this share of its fastest, and is so many times faster again, is another one. */
const SLOWED = 0.5
const FASTER = 2.5
/** Slower than this (px in a millisecond) nothing begins anew: what runs on is never quite even. */
const LEAST = 0.4
/** So far back is a stroke back, and not the fingers coming off. */
const BACK = 30

/**
 * Tells the strokes of two fingers on a touchpad apart. One stroke turns one page, however fast it was and however long it
 * runs on after the fingers were lifted; the next one counts at once, also into the run-out of the first.
 */
export class Strokes {
  private pieces: { by: number; at: number }[] = []
  private sum = 0
  /** The page was turned; everything until the end of this stroke is let go by. */
  private turned: 1 | -1 | null = null
  private fastest = 0
  private slowest = Infinity
  private back = 0

  /** A stroke is under way: what comes now is a piece of it. */
  runs(at: number): boolean {
    const last = this.pieces.at(-1)
    return !!last && at - last.at <= REST_MS
  }

  /** A piece of a stroke: how far, and when (ms). Answers with its direction at the moment it has gone far enough. */
  push(by: number, at: number): 1 | -1 | null {
    if (!by) return null
    if (!this.runs(at)) this.begin()
    this.pieces = [...this.pieces.filter((piece) => at - piece.at < SPAN_MS), { by, at }]
    if (this.turned) {
      this.back = Math.sign(by) === this.turned ? 0 : this.back + by
      if (!this.isAnother()) return null
      this.begin(this.back && this.back - by)
      this.pieces = [{ by, at }]
    }
    if (Math.sign(by) !== Math.sign(this.sum)) this.sum = 0
    this.sum += by
    if (Math.abs(this.sum) < STROKE) return null
    this.turned = this.sum > 0 ? 1 : -1
    return this.turned
  }

  private isAnother(): boolean {
    if (Math.abs(this.back) >= BACK) return true
    const speed = this.pieces.reduce((sum, piece) => sum + Math.abs(piece.by), 0) / SPAN_MS
    this.fastest = Math.max(this.fastest, speed)
    if (speed < this.fastest * SLOWED) this.slowest = Math.min(this.slowest, speed)
    return speed > Math.max(LEAST, this.slowest * FASTER)
  }

  private begin(from = 0): void {
    this.pieces = []
    this.sum = from
    this.turned = null
    this.fastest = this.back = 0
    this.slowest = Infinity
  }
}

/**
 * How many pages an event of the wheel turns, and which way. A mouse says whole notches, several at once when the window was
 * busy. Fingers on a touchpad, and very fine wheels, say many small numbers: one of them can be as large as a notch by chance.
 */
export function wheelTurns(strokes: Strokes, by: number, at: number): number {
  if (by && by % NOTCH === 0 && !strokes.runs(at)) return by / NOTCH
  return strokes.push(by, at) ?? 0
}

/** Whoever presses in the middle of the screen wants to go on: so far past it a press still does. */
const PAST_THE_MIDDLE = 0.05

/**
 * What a press at `x` of a window `width` wide asks for: the next pages (1), the ones before (-1) or the controls. The side of
 * the screen decides, on a page and beside it, so it is the same however large the pages of a chapter lie there. The mouse calls
 * the controls at the edges of the window. With `middle` the middle third is theirs: for a finger, which has no such edge, and
 * around a message, where a press may have missed its button.
 */
export function pressMeans(x: number, width: number, rtl: boolean, middle = false): 1 | -1 | 'controls' {
  /** 0 at the side that goes back, 1 at the side that goes on. */
  const along = rtl ? 1 - x / width : x / width
  if (middle) return along > 2 / 3 ? 1 : along < 1 / 3 ? -1 : 'controls'
  return along >= 0.5 - PAST_THE_MIDDLE ? 1 : -1
}

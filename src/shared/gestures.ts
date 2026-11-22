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

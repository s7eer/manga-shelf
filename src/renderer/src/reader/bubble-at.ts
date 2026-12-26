import type { Box, TranslatedLine } from '../../../shared/translate'

/** Which bubble somebody means who points at a page. */

/** So far beside the words is still in their bubble: in pixels of the screen, and no more than this share of the width of the page. */
const ROOM = 44
const ROOM_SHARE = 0.07

export interface OnPage {
  line: TranslatedLine
  /** Where its words stand now, when they are lettered already. */
  words?: Box
}

/** How far a point is from a place, in pixels; 0 inside. */
const from = (x: number, y: number, [l, t, r, b]: Box, width: number, height: number): number => Math.hypot(Math.max(l - x, 0, x - r) * width, Math.max(t - y, 0, y - b) * height)

/** The line nearest to a point, given as shares of a page `width` by `height` pixels on the screen; null when none is near. `anyway`: however far it is. */
export function bubbleAt(lines: readonly OnPage[], x: number, y: number, width: number, height: number, anyway = false): { line: TranslatedLine; away: number } | null {
  const room = anyway ? Infinity : Math.min(ROOM, ROOM_SHARE * width)
  let best: { line: TranslatedLine; away: number; middle: number } | null = null
  for (const { line, words } of lines) {
    const places = [line.box, ...words ? [words] : []], away = Math.min(...places.map((box) => from(x, y, box, width, height)))
    if (away > room) continue
    // Inside two of them the one whose middle is nearer counts.
    const middle = Math.min(...places.map(([l, t, r, b]) => Math.hypot(((l + r) / 2 - x) * width, ((t + b) / 2 - y) * height)))
    if (!best || away < best.away || (away === best.away && middle < best.middle)) best = { line, away, middle }
  }
  return best && { line: best.line, away: best.away }
}

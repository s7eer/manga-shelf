import type { Lettering } from '../../../shared/translate-prefs'
import type { Placement } from './bubbles'
import type { Rect } from './cutout'
import { FACES, fontOf, setWords, sizeFor, type Letters, type Words } from './fit'

/** Sizes are measured with letters this large: a font only grows, its shapes stay the same. */
const MEASURED = 100
/** Below this share of the usual size nobody can read a line on a screen. */
const READABLE = 0.5

export interface Lettered extends Words {
  placement: Placement
  /** Everything that is drawn: the words with their rim. */
  box: Rect
  rim: number
}

/** How the letters of these words are measured. The context is left with another font. */
function lettersOf(ctx: CanvasRenderingContext2D, lettering: Lettering, text: string): Letters {
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = fontOf(lettering.font, MEASURED)
  const { actualBoundingBoxAscent, actualBoundingBoxDescent } = ctx.measureText(text)
  return {
    width: (words) => ctx.measureText(words).width / MEASURED, line: FACES[lettering.font].line,
    up: Math.max(0.3, actualBoundingBoxAscent / MEASURED), down: Math.max(0.3, actualBoundingBoxDescent / MEASURED)
  }
}

/** Finds the size, the rows and their places for a line; null when the old lettering stays. `unit` is the page's (see pageUnit). */
export function setLine(ctx: CanvasRenderingContext2D, placement: Placement, lettering: Lettering, unit: number): Lettered | null {
  if (placement.stays) return null
  const { text, room, tall } = placement, letters = lettersOf(ctx, lettering, text), usual = sizeFor(lettering, unit), [l, t, r, b] = room.block
  // Loud is as large as it was, but no larger than its place holds: several letters that hang together look like one tall one.
  const holds = (placement.rim ? 0.8 : 1.15) * Math.sqrt((r - l) * (b - t) / (letters.width(text) * letters.line))
  const largest = Math.min(sizeFor(lettering, unit, tall), Math.max(usual, holds))
  const words = setWords(text, room, letters, { largest, smallest: Math.min(largest, usual * READABLE), keep: placement.rim })
  // Over a drawing it has to hold against the drawing; over the edge of a bubble it should hide little of the outline.
  const rim = placement.rim ? Math.max(1.5, Math.min(8 * unit, words.size * 0.18)) : words.fits ? 0 : Math.max(1.5, Math.min(6 * unit, words.size * 0.14))
  // What is drawn can reach further than the words are wide: a swung letter, a mark above.
  ctx.font = fontOf(lettering.font, words.size)
  const box: Rect = [Infinity, Infinity, -Infinity, -Infinity], more = rim + 1.5
  for (const row of words.rows) {
    const ink = ctx.measureText(row.text)
    box[0] = Math.min(box[0], row.x - ink.actualBoundingBoxLeft - more); box[1] = Math.min(box[1], row.y - ink.actualBoundingBoxAscent - more)
    box[2] = Math.max(box[2], row.x + ink.actualBoundingBoxRight + more); box[3] = Math.max(box[3], row.y + ink.actualBoundingBoxDescent + more)
  }
  return { ...words, placement, rim, box }
}

/** Draws the cleaned piece of the page and the words on it. The context is already scaled to page pixels. */
export function drawPlacement(ctx: CanvasRenderingContext2D, { placement: { light, patch }, rows, size, rim }: Lettered, { font }: Lettering): void {
  if (patch) {
    const small = document.createElement('canvas')
    small.width = patch.width
    small.height = patch.height
    small.getContext('2d')!.putImageData(new ImageData(patch.data, patch.width, patch.height), 0, 0)
    ctx.drawImage(small, patch.x, patch.y)
    small.width = 0
  }
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = fontOf(font, size)
  if (rim) {
    ctx.lineJoin = 'round'
    ctx.lineWidth = rim * 2
    ctx.strokeStyle = light ? '#111' : '#fff'
    for (const { text, x, y } of rows) ctx.strokeText(text, x, y)
  }
  ctx.fillStyle = light ? '#fff' : '#111'
  for (const { text, x, y } of rows) ctx.fillText(text, x, y)
}

/** Load the font before anything is measured with it. */
export const loadLettering = (lettering: Lettering): Promise<unknown> => document.fonts.load(fontOf(lettering.font, 20), 'ابت1a')

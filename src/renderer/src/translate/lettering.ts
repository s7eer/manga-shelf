import { languageOf, type LanguageId } from '../../../shared/languages/index'
import type { Lettering } from '../../../shared/translate-prefs'
import type { Placement } from './bubbles'
import type { Rect } from './cutout'
import { LOUD, faceOf, fontOf, setWords, sizeFor, sizeOfOld, type Letters, type Words } from './fit'

/** Sizes are measured with letters this large: a font only grows, its shapes stay the same. */
const MEASURED = 100
/** Below this share of the usual size nobody can read a line on a screen. */
const READABLE = 0.5
/** Below this share it is hard to read. The old letters can have been as small. */
const SMALL = 0.62
/** Over a drawing the letters may be so much larger than usual to cover the place of the old ones. */
const COVERS = 1.2
/** From this shape of the old lettering on a cry goes down the page. */
const TALL_PLACE = 1.3
/** It ends with an exclamation mark, or one of its letters is drawn out. */
const SHOUTED = /!$|(\p{L})\1{2,}/u
/** Letters of a cry are drawn up to so much taller than they are, when their word is too long to be as tall as the old one. */
const TALLEST = 1.6

export interface Lettered extends Words {
  placement: Placement
  /** Everything that is drawn: the words with their rim. */
  box: Rect
  rim: number
  /** How much taller than usual the letters are drawn: 1 but in a cry. */
  taller: number
}

/** How the letters of these words are measured. The context is left with another font. */
function lettersOf(ctx: CanvasRenderingContext2D, lettering: Lettering, text: string): Letters {
  const row = languageOf(lettering.language)
  ctx.direction = row.direction
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = fontOf(lettering.font, MEASURED, row.id)
  const { actualBoundingBoxAscent, actualBoundingBoxDescent } = ctx.measureText(text)
  return {
    width: (words) => ctx.measureText(words).width / MEASURED, line: faceOf(lettering.font, row.id).line,
    up: Math.max(0.3, actualBoundingBoxAscent / MEASURED), down: Math.max(0.3, actualBoundingBoxDescent / MEASURED)
  }
}

/** The words of a cry set again with taller letters, as tall as there is room and as the old ones were. */
function setTaller(text: string, placement: Placement, letters: Letters, words: Words, old: number, language: LanguageId, names: readonly string[]): { words: Words; taller: number } {
  for (const taller of [1, 0.75, 0.5, 0.25].map((share) => 1 + (Math.min(TALLEST, old / words.size) - 1) * share)) {
    const { up, down, line } = letters, again = setWords(text, placement.room, { ...letters, up: up * taller, down: down * taller, line: line * taller }, { largest: words.size, smallest: words.size * 0.9, keep: placement.rim, parted: 'cry', language, names, usual: words.size })
    if (again.fits) return { words: again, taller }
  }
  return { words, taller: 1 }
}

/**
 * Finds the size, the rows and their places for a line; null when the old lettering stays. `unit` is the page's (see pageUnit). `whole`: no word goes
 * on in the next row, and none is drawn taller, as in a text field. `names`: the names book, whose names are never parted.
 */
export function setLine(ctx: CanvasRenderingContext2D, placement: Placement, lettering: Lettering, unit: number, whole = false, names: readonly string[] = []): Lettered | null {
  if (placement.stays) return null
  const row = languageOf(lettering.language), language = row.id
  const text = row.capitals ? placement.text.toUpperCase() : placement.text
  const { room, tall } = placement, letters = lettersOf(ctx, lettering, text), usual = sizeFor(lettering, unit), [l, t, r, b] = room.block
  // Loud is as large as it was, but no larger than its place holds: several letters that hang together look like one tall one.
  const holds = (placement.rim ? 0.9 : 1.15) * Math.sqrt((r - l) * (b - t) / (letters.width(text) * letters.line)), old = sizeOfOld(lettering, tall), isLoud = old > usual * LOUD
  const wanted = sizeFor(lettering, unit, tall), largest = Math.min(placement.rim ? Math.max(wanted, usual * COVERS) : wanted, Math.max(usual, holds))
  const small = Math.min(largest, usual * SMALL, old ? Math.max(old, usual * READABLE) : Infinity)
  const set = setWords(text, room, letters, { largest, smallest: Math.min(largest, usual * READABLE), small, keep: placement.rim, parted: whole ? 'none' : isLoud || b - t > (r - l) * TALL_PLACE ? 'cry' : 'marks', language, names, usual })
  const { words, taller } = !whole && isLoud && SHOUTED.test(text) && set.fits && set.size < old * 0.75 && set.rows.length < 3 ? setTaller(text, placement, letters, set, old, language, names) : { words: set, taller: 1 }
  // Over a drawing it has to hold against the drawing; over the edge of a bubble it should hide little of the outline.
  const rim = placement.rim ? Math.max(1.5, Math.min(8 * unit, words.size * 0.18)) : words.fits ? 0 : Math.max(1.5, Math.min(6 * unit, words.size * 0.14))
  // What is drawn can reach further than the words are wide: a swung letter, a mark above.
  ctx.direction = row.direction
  ctx.font = fontOf(lettering.font, words.size, language)
  const box: Rect = [Infinity, Infinity, -Infinity, -Infinity], more = rim + 1.5
  for (const row of words.rows) {
    const ink = ctx.measureText(row.text)
    box[0] = Math.min(box[0], row.x - ink.actualBoundingBoxLeft - more); box[1] = Math.min(box[1], row.y - (ink.actualBoundingBoxAscent + more) * taller)
    box[2] = Math.max(box[2], row.x + ink.actualBoundingBoxRight + more); box[3] = Math.max(box[3], row.y + (ink.actualBoundingBoxDescent + more) * taller)
  }
  return { ...words, placement, rim, box, taller }
}

/** The words as they stand on the page, as a rim of this width round them or, without one, themselves. */
function write(ctx: CanvasRenderingContext2D, { placement: { light }, rows, size, taller }: Lettered, font: Lettering['font'], language: LanguageId, rim = 0): void {
  ctx.save()
  ctx.direction = languageOf(language).direction
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = fontOf(font, size, language)
  ctx.scale(1, taller)
  ctx.lineJoin = 'round'
  ctx.lineWidth = rim * 2
  ctx.strokeStyle = light ? '#111' : '#fff'
  ctx.fillStyle = light ? '#fff' : '#111'
  for (const { text, x, y } of rows) if (rim) ctx.strokeText(text, x, y / taller); else ctx.fillText(text, x, y / taller)
  ctx.restore()
}

/** Draws the cleaned piece of the page and the words on it. The context is already scaled to page pixels. */
export function drawPlacement(ctx: CanvasRenderingContext2D, line: Lettered, { font, language = 'ar' }: Lettering): void {
  const { placement: { patch }, rim } = line
  if (patch) {
    const small = document.createElement('canvas')
    small.width = patch.width
    small.height = patch.height
    small.getContext('2d')!.putImageData(new ImageData(patch.data, patch.width, patch.height), 0, 0)
    ctx.drawImage(small, patch.x, patch.y)
    small.width = 0
  }
  if (rim) write(ctx, line, font, language, rim)
  write(ctx, line, font, language)
}

/** Load the font before anything is measured with it. */
export const loadLettering = (lettering: Lettering): Promise<unknown> => {
  const row = languageOf(lettering.language)
  return document.fonts.load(fontOf(lettering.font, 20, row.id), row.fontProbe)
}

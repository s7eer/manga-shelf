import type { Lettering, LetteringFont, LetteringSize } from '../../../shared/translate-prefs'
import { TALL } from './pages'

/** Choosing the size and line breaks of the lettering. No drawing here, so tests can use it. */

export interface Face {
  family: string
  weight: number
  /** Size next to the others, so every font looks equally large. */
  scale: number
  /** Line height, as a share of the size. */
  line: number
}

export const FACES: Record<LetteringFont, Face> = {
  baloo: { family: 'Baloo Bhaijaan 2', weight: 600, scale: 1.08, line: 1.25 },
  readex: { family: 'Readex Pro', weight: 500, scale: 1, line: 1.32 },
  playpen: { family: 'Playpen Sans Arabic', weight: 500, scale: 0.98, line: 1.5 },
  vazirmatn: { family: 'Vazirmatn', weight: 500, scale: 1, line: 1.4 },
  plex: { family: 'IBM Plex Sans Arabic', weight: 500, scale: 1, line: 1.4 }
}

const SIZES: Record<LetteringSize, number> = { small: 0.88, medium: 1, large: 1.16 }
/** The largest lettering on a page 1600 pixels tall. */
const LARGEST = 27
const SMALLEST = 9
/** Room kept free around the text, so it never touches its bubble. */
const ROOM_X = 0.92
const ROOM_Y = 0.94

/** How large a page's own pixels are next to a page 1600 tall. Sites differ: the same page can be 1087 or 1600. */
export const pageUnit = (width: number, height: number): number => (height > width * TALL ? width / 900 : height / 1600)

export const largestFor = ({ font, size }: Lettering, unit: number): number => LARGEST * FACES[font].scale * SIZES[size] * unit

export const fontOf = (font: LetteringFont, size: number): string =>
  `${FACES[font].weight} ${size}px "${FACES[font].family}", "Readex Pro", "Segoe UI", sans-serif`

/** Break text into lines no wider than `width`; null when a single word does not fit. */
export function wrap(text: string, width: number, measure: (part: string) => number): string[] | null {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word
    if (measure(longer) <= width) { line = longer; continue }
    if (!line || measure(word) > width) return null
    lines.push(line)
    line = word
  }
  if (line) lines.push(line)
  return lines
}

/**
 * The line breaks that keep the text furthest from the sides of its room: a wide
 * room gets few long lines, a tall one more short lines. Null when it does not fit.
 */
export function breakLines(text: string, width: number, height: number, lineHeight: number, measure: (part: string) => number): string[] | null {
  const widest = wrap(text, width, measure)
  if (!widest || widest.length * lineHeight > height) return null
  const longestWord = Math.max(...text.split(' ').map(measure))
  let best = widest
  let least = Infinity
  for (let count = widest.length; count * lineHeight <= height && count <= widest.length + 6; count++) {
    // The narrowest that still takes this many lines, which also evens them out.
    let narrow = longestWord
    let wide = width
    let lines = widest
    for (let step = 0; step < 8; step++) {
      const middle = (narrow + wide) / 2
      const tried = wrap(text, middle, measure)
      if (tried && tried.length <= count) { wide = middle; lines = tried } else narrow = middle
    }
    const filled = Math.max(Math.max(...lines.map(measure)) / width, (lines.length * lineHeight) / height)
    if (filled < least - 0.02) { least = filled; best = lines }

  }
  return best
}

/** The largest size, up to `largest`, at which the text fits its rectangle, and its lines there. */
export function fit(
  text: string, width: number, height: number, largest: number, line: number,
  measureAt: (size: number) => (part: string) => number
): { size: number; lines: string[] } {
  const roomX = width * ROOM_X
  const roomY = height * ROOM_Y
  for (let size = Math.max(largest, SMALLEST); size > SMALLEST; size -= 0.5) {
    const lines = size * line > roomY ? null : breakLines(text, roomX, roomY, size * line, measureAt(size))
    if (lines) return { size, lines }
  }
  return { size: SMALLEST, lines: wrap(text, width * 1.4, measureAt(SMALLEST)) ?? [text] }
}

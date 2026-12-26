/**
 * A number that is cut out of the black, so that one looks through it into a picture: how large it stands, and how much
 * light it needs to be read. A number is only as good as its darkest corner. Pure, no React.
 */
import { clamp, widthOf } from '../home/day-page'
import { asBright, type Light } from '../home/number-light'
import type { Box } from './strip-picture'

/** The height of its line, in its own size: digits have no tails. */
export const LINE = 0.8
const SMALLEST = 18, LARGEST = 100
/** The one that leads its row, next to the others. */
const LEADS = 1.5

/** The digits of a whole row: as large as its strips allow, with a gap that keeps two numbers from being read as one. */
export const digitsOf = (high: number, narrowest: number): number => clamp(SMALLEST, Math.min(high * 0.17, narrowest * 0.35), 72)
/** One number of that row. A long one is smaller, so that it ends before the next strip begins. */
export const numberSize = (text: string, wide: number, digits: number, leads = false): number =>
  clamp(SMALLEST, Math.min(leads ? digits * LEADS : digits, wide * 0.8 / Math.max(0.1, widthOf(text))), LARGEST)

/** Every number is on the whole this bright, and its darkest corner at least so bright that it stands out from the black page. */
const BRIGHT = 0.6, READABLE = 0.42
/** The map of the light is coarse. This much is laid over every picture, for black that is finer than one of its squares. */
const LEAST = 0.33, MOST = 0.5
/** Dark pictures get up to this many times their light. */
const TIMES = 2.4

/** The two layers of light for a number over its part of a picture: `raise` is laid over it (screen), `dodge` makes all of it brighter, in per cent. */
export function lightOver(light: Light, picture: Box, part: Box): { raise: string; dodge: number } {
  const rows = Math.round(light.squares.length / light.across)
  // Pieces as wide as the stroke of a digit, in three rows.
  const across = clamp(6, Math.round(part.wide / Math.max(8, part.high * 0.3)), 60), step = Math.max(2, part.high / 24)
  let sum = 0, darkest = 1
  for (let piece = 0; piece < across; piece++) for (let row = 0; row < 3; row++) {
    let own = 0, count = 0
    for (let x = part.left + piece * part.wide / across + 1; x < part.left + (piece + 1) * part.wide / across; x += step) for (let y = part.top + row * part.high / 3 + 1; y < part.top + (row + 1) * part.high / 3; y += step) {
      const column = clamp(0, Math.floor((x - picture.left) / picture.wide * light.across), light.across - 1), line = clamp(0, Math.floor((y - picture.top) / picture.high * rows), rows - 1)
      own += parseInt(light.squares[line * light.across + column], 36) / 35; count++
    }
    own /= Math.max(1, count); sum += own; darkest = Math.min(darkest, own)
  }
  const times = clamp(1, BRIGHT / Math.max(0.05, sum / across / 3), TIMES)
  const raise = clamp(LEAST, 1 - (1 - READABLE / times) / Math.max(0.05, 1 - darkest), MOST)
  return { raise: asBright(light.own, raise), dodge: Math.round((1 - 1 / times) * 100) }
}

/**
 * The light in a number that is cut out of the black. One looks through it into the picture, so it is as dark as the
 * picture is just there: a number over a night sky would be gone. Here it is worked out how much light each one needs,
 * from what lies under it and not from the picture as a whole. Pure, no React.
 */
import { clamp } from './day-page'
import type { Side } from './framing'
import { pictureIn } from './framing'

/** What is remembered of a picture's light: a small map of it, and one light colour of its own. */
export interface Light {
  /** So many squares in a row; each is one letter, from 0 (black) to z (white). */
  across: number
  squares: string
  own: string
}
/** The squares of a picture, whatever its shape. In the large tile one is half as wide as the stroke of a digit. */
const SQUARES = 300
const brightness = (r: number, g: number, b: number): number => (0.299 * r + 0.587 * g + 0.114 * b) / 255

export function lightOf(data: Uint8ClampedArray, width: number, height: number): Light {
  const across = clamp(1, Math.round(Math.sqrt(SQUARES * width / height)), width), rows = clamp(1, Math.round(across * height / width), height)
  const sums = new Float64Array(across * rows), counts = new Float64Array(across * rows), own = [0, 0, 0, 0]
  for (let i = 0, p = 0; p < data.length; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2], square = Math.floor(Math.floor(i / width) * rows / height) * across + Math.floor(i % width * across / width)
    sums[square] += brightness(r, g, b); counts[square]++
    const most = Math.max(r, g, b)
    // Weighed by how much colour there is in it, so that grey and black say nothing.
    const weight = most > 90 ? (most - Math.min(r, g, b)) / most : 0
    own[0] += r * weight; own[1] += g * weight; own[2] += b * weight; own[3] += weight
  }
  const colour = own[3] / (data.length / 4) > 0.02 ? own.slice(0, 3).map((part) => Math.round(part / own[3])) : [185, 190, 200]
  return { across, squares: Array.from(sums, (sum, i) => Math.round(sum / Math.max(1, counts[i]) * 35).toString(36)).join(''), own: `rgb(${colour.join(' ')})` }
}

/** A colour as bright as `wanted`: made lighter as it is, and with white where that is not enough. */
export function asBright(colour: string, wanted: number): string {
  const own = (colour.match(/\d+/g) ?? ['185', '190', '200']).map(Number), times = wanted / Math.max(0.05, brightness(own[0], own[1], own[2]))
  const lit = own.map((part) => Math.min(255, part * times)), missing = Math.max(0, wanted - brightness(lit[0], lit[1], lit[2]))
  return `rgb(${lit.map((part) => Math.round(part + (255 - part) * missing / Math.max(0.05, 1 - brightness(lit[0], lit[1], lit[2])))).join(' ')})`
}

/** The darkest piece of a number has to be this bright to stand out from the black page. */
const READABLE = 0.34
/** Every number takes a little of the work's own colour, so that black in it is never the black of the page. Much more would hide the picture. */
const LEAST = 0.13, MOST = 0.36
/** Dark pictures get up to twice as much light. */
const BRIGHT = 0.42

/** The two layers of light for one number: `raise` is laid over the picture (screen), `dodge` makes all of it brighter, in per cent. */
export function lightFor(light: Light, ratio: number, side: Side, wide: number, high: number, black: number, digits: { count: number; wide: number; high: number }): { raise: string; dodge: number } {
  const { left, top, full, tall } = pictureIn(ratio, side, wide, high, black), rows = Math.round(light.squares.length / light.across)
  const from = side.flip ? wide - digits.wide : 0, step = Math.max(0.01, digits.wide / (digits.count * 8))
  // Half a digit at a time: a number is only as good as its darkest piece.
  const pieces: number[] = []
  let all = 0
  for (let piece = 0; piece < digits.count * 2; piece++) {
    let sum = 0, count = 0
    for (let x = from + piece * digits.wide / digits.count / 2 + step / 2; x < from + (piece + 1) * digits.wide / digits.count / 2; x += step) for (let y = high - digits.high + step / 2; y < high; y += step) {
      const column = clamp(0, Math.floor((x - left) / full * light.across), light.across - 1), row = clamp(0, Math.floor((y - top) / tall * rows), rows - 1)
      sum += parseInt(light.squares[row * light.across + column], 36) / 35; count++
    }
    pieces.push(sum / Math.max(1, count)); all += pieces[piece] / digits.count / 2
  }
  const times = clamp(1, BRIGHT / Math.max(0.05, all), 2), darkest = Math.min(...pieces)
  const raise = clamp(LEAST, 1 - (1 - READABLE / times) / Math.max(0.05, 1 - darkest), MOST)
  return { raise: asBright(light.own, raise), dodge: Math.round((1 - 1 / times) * 100) }
}

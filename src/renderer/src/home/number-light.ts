/**
 * The light in a number that is cut out of the black. One looks through it into the picture, so it is as dark as the
 * picture is just there: a number over a night sky would be gone. Here it is worked out how much light each one needs,
 * from what lies under it and not from the picture as a whole. On a light page it is the other way round: there a number
 * over a white sky would be gone, and gets as much shade. Pure, no React.
 */
import { hexOf, luminance } from '../../../shared/look/colour'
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

/** The same colour with as little light as a grey of this brightness has, once both got `times` as much shade: green and yellow are lighter than they count. */
export function asDark(colour: string, wanted: number, times = 1): string {
  const lightOf = (parts: number[]): number => luminance(hexOf(parts.map((part) => 255 - (255 - part) * times)))
  const most = lightOf([wanted * 255, wanted * 255, wanted * 255])
  // Half of it is grey: orange laid over orange would be red.
  let parts = asBright(colour, wanted).match(/\d+/g)!.map((part) => (Number(part) + wanted * 255) / 2)
  while (lightOf(parts) > most) parts = parts.map((part) => Math.floor(part * 0.97))
  return `rgb(${parts.map(Math.floor).join(' ')})`
}

/** The layers of light for a number, for both kinds of ground: styles/home.css and lean-strip.css take the two that fit. */
export interface NumberLight {
  /** On a dark page: a colour laid over the picture (screen), and how much brighter all of it gets, in per cent. */
  raise: string
  dodge: number
  /** On a light one: a colour laid over it (multiply), and how much darker all of it gets. */
  sink: string
  burn: number
}
export interface Rule {
  /** How far the least piece of a number has to stand off the page, how much of the work's own colour is laid over it, and how strong the whole is. */
  readable: number; least: number; most: number; whole: number; times: number
}
/**
 * On white and on paper a grey of 0.54 still stands out by 3 : 1; what is this much away from white is a little darker. More
 * shade from the whole than this would turn a soft orange into a loud one, so most of it comes from the work's own colour,
 * and a little of that lies over every picture, for a white line that is finer than a square of the map.
 */
export const ON_LIGHT: Rule = { readable: 0.5, least: 0.28, most: 0.53, whole: 0.45, times: 1.25 }

/** `pieces`: how bright the picture is under each part of the number, 0 to 1. */
export function lightOn(pieces: readonly number[], own: string, onDark: Rule, onLight: Rule): NumberLight {
  const work = (values: readonly number[], { readable, least, most, whole, times: limit }: Rule): { raise: number; dodge: number; times: number } => {
    const times = clamp(1, whole / Math.max(0.05, values.reduce((sum, value) => sum + value, 0) / values.length), limit)
    const raise = clamp(least, 1 - (1 - readable / times) / Math.max(0.05, 1 - Math.min(...values)), most)
    return { raise, dodge: Math.round((1 - 1 / times) * 100), times }
  }
  const dark = work(pieces, onDark), light = work(pieces.map((value) => 1 - value), onLight)
  return { raise: asBright(own, dark.raise), dodge: dark.dodge, sink: asDark(own, 1 - light.raise, light.times), burn: light.dodge }
}

/** The darkest piece of a number has to be this bright to stand out from the black page. */
const READABLE = 0.34
/** Every number takes a little of the work's own colour, so that black in it is never the black of the page. Much more would hide the picture. */
const LEAST = 0.13, MOST = 0.36
/** Dark pictures get up to twice as much light. */
const BRIGHT = 0.42
const ON_BLACK: Rule = { readable: READABLE, least: LEAST, most: MOST, whole: BRIGHT, times: 2 }

/** The light for one number of Home and the calendar. */
export function lightFor(light: Light, ratio: number, side: Side, wide: number, high: number, black: number, digits: { count: number; wide: number; high: number }): NumberLight {
  const { left, top, full, tall } = pictureIn(ratio, side, wide, high, black), rows = Math.round(light.squares.length / light.across)
  const from = side.flip ? wide - digits.wide : 0, step = Math.max(0.01, digits.wide / (digits.count * 8))
  // Half a digit at a time: a number is only as good as its darkest piece.
  const pieces: number[] = []
  for (let piece = 0; piece < digits.count * 2; piece++) {
    let sum = 0, count = 0
    for (let x = from + piece * digits.wide / digits.count / 2 + step / 2; x < from + (piece + 1) * digits.wide / digits.count / 2; x += step) for (let y = high - digits.high + step / 2; y < high; y += step) {
      const column = clamp(0, Math.floor((x - left) / full * light.across), light.across - 1), row = clamp(0, Math.floor((y - top) / tall * rows), rows - 1)
      sum += parseInt(light.squares[row * light.across + column], 36) / 35; count++
    }
    pieces.push(sum / Math.max(1, count))
  }
  return lightOn(pieces, light.own, ON_BLACK, ON_LIGHT)
}

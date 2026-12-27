import type { LanguageId } from '../../../shared/languages/index'
import type { TranslatedLine } from '../../../shared/translate'
import type { Colour, Pixels, Rect } from './cutout'
import type { Room } from './fit'
import { findLetters, noLetters, type OldLetters } from './old-letters'
import { rimOnTone, withGlow, withRim } from './letter-rims'
import { fieldRound } from './over-drawing'
import { groundOf, isOpen, takeOffDrawing, takeOffPaper, type Patch } from './take-off'
import { isLeftAlone, reachOf } from './sounds'
import { titlesOf } from './titles'

/**
 * Making room for the translation: the old lettering is taken off the page, letter by letter, so the outline of the bubble and the drawing
 * around it stay, and what is left is the room for the new one. Pure pixel work on one page image.
 */

export interface Placement {
  text: string
  room: Room
  /** How tall a capital of the old lettering is, 0 when unknown. */
  tall: number
  /** Light lettering on a dark ground, or with a dark rim. */
  light: boolean
  /** Written over a drawing: the letters get a rim. */
  rim: boolean
  /** The part of the page that was painted over, everything else see-through. */
  patch: Patch | null
  /** Only dots or an exclamation mark, and so was the old lettering, or the title on a cover: it stays as it is. */
  stays: boolean
}

const lightness = ([r, g, b]: Colour): number => r * 0.3 + g * 0.59 + b * 0.11

/** Wider and taller than this share of the width of the page is only a text with a letter for every `PLACE` × `PLACE` pixels, a letter or a list. */
const LARGE = 0.6
const PLACE = 100

/** No more letters than these stand in the small bubble of a sound, where a neighbour can look like a tone. */
const FEW = 10

/** Such a box says nothing about where the letters are. Half the drawing would be taken for them. */
const isNowhere = ([l, t, r, b]: Rect, text: string, page: Pixels, unit: number): boolean =>
  Math.min(r - l, b - t) > page.width * LARGE && (r - l) * (b - t) > text.length * (PLACE * unit) ** 2

/** The box of a line in pixels of the page, on the page and the right way round also when the translator gave it otherwise. */
function pageBox([l, t, r, b]: TranslatedLine['box'], page: Pixels): Rect {
  const across = (one: number, other: number, size: number): [number, number] => {
    const a = Number.isFinite(one) ? Math.floor(one * size) - 1 : 0, c = Number.isFinite(other) ? Math.ceil(other * size) + 1 : 0
    return [Math.max(0, Math.min(size, Math.min(a, c))), Math.max(0, Math.min(size, Math.max(a, c)))]
  }
  const [left, right] = across(l, r, page.width), [top, bottom] = across(t, b, page.height)
  return [left, top, right, bottom]
}

/** Clean a page image in place and say where each line goes. `hasTitles`: it can be a cover or a title page (see titles.ts). `language`: that of the lines. */
export function preparePage(page: Pixels, lines: TranslatedLine[], unit: number, hasTitles = false, language: LanguageId = 'ar'): Placement[] {
  const boxes = lines.map(({ box }) => pageBox(box, page))
  const found = boxes.map((box, index) => (isNowhere(box, lines[index].text, page, unit) ? noLetters(page, box) : findLetters(page, box, boxes.filter((_, other) => other !== index), unit)))
  const onPage = ({ cut, block: [l, t, r, b] }: OldLetters): Rect => [l + cut.x, t + cut.y, r + cut.x, b + cut.y], wide = found.map(onPage)
  /** Letters with a rim can stand on plain paper as well: what is round them has one colour, and so has the place where they stood. */
  const fields = found.map((letters, index) => (letters.overDrawing && letters.list.length ? fieldRound(page, letters, wide.filter((_, other) => other !== index), unit) : null))
  // Asked before anything is taken off: letters without a rim are given back to the drawing then.
  const titles = hasTitles ? titlesOf(page, found.map((letters, index) => ({ text: lines[index].text, box: boxes[index], letters, field: fields[index], isMended: !!lines[index].mended })), unit, language) : []
  const grounds = found.map((letters) => (letters.overDrawing ? null : groundOf(page, letters)))
  /** Letters on a tone with a rim of their own stand on a drawing, too. */
  const toned = found.map((letters, index) => {
    const near = grounds[index]?.near
    return !near || (letters.list.length <= FEW && !isOpen(letters)) ? 0 : rimOnTone(page, letters, near, unit)
  })
  for (const [index, letters] of found.entries()) if (toned[index] || grounds[index]?.isDrawn) letters.overDrawing = true
  /** What goes with the letters over a drawing. */
  const holes = found.map((letters, index) => {
    if (!letters.overDrawing || titles[index]) return null
    const [l, t, r, b] = boxes[index], { x, y } = letters.cut
    return letters.isBare ? withGlow(page, letters, unit) : withRim(page, letters, fields[index] ? null : [l - x, t - y, r - x, b - y], unit, toned[index])
  })
  const blocks = found.map(onPage)
  /** Every old letter of the page, so that none is taken for a piece of a drawing. */
  let gone: Uint8Array | null = null
  const lettersGone = (): Uint8Array => {
    if (!gone) {
      gone = new Uint8Array(page.width * page.height)
      for (const { cut, mask } of found) for (let at = 0; at < mask.length; at++) if (mask[at]) gone[(((at / cut.width) | 0) + cut.y) * page.width + at % cut.width + cut.x] = 1
    }
    return gone
  }
  return found.map((letters, index) => {
    const { text } = lines[index], { colour, tall } = letters
    const hole = holes[index], stays = titles[index] || (!lines[index].mended && ((!hole && isOnlyMarks(text, letters, unit)) || isLeftAlone(text, letters, boxes[index], language)))
    const patch = stays ? null : hole ? takeOffDrawing(page, letters, hole, lettersGone(), fields[index]) : takeOffPaper(page, letters, grounds[index]!.isUneven ? lettersGone() : null, grounds[index]!)
    const room = roomFor(letters, blocks[index], blocks.filter((_, other) => other !== index), !!hole, unit, isOpen(letters) ? reachOf(text, letters, unit, language) : Infinity)
    return { text, room, tall, light: lightness(colour) < 120, rim: !!hole, patch, stays }
  })
}

/** Dots and exclamation marks are the same in every language. */
function isOnlyMarks(text: string, { list, tall }: OldLetters, unit: number): boolean {
  const marks = text.replace(/\s/g, '')
  if (!/^[.…!]+$/.test(marks) || !list.length) return false
  if (/!/.test(marks)) return list.length <= marks.length * 2 + 2 && list.filter(([, t, , b]) => b - t > tall * 0.7).length <= marks.length
  return list.every(([l, t, r, b]) => Math.max(r - l, b - t) < Math.min(r - l, b - t) * 3.4 && Math.min(r - l, b - t) < 22 * unit)
}

/** Between two lines on the same paper so many pixels stay free, or less where the old ones stood closer together. */
const BETWEEN = 14

/**
 * Where the new lettering may stand: the paper of the bubble, or the place of the old lettering over a drawing. What is nearer to another line is
 * that one's. `farthest`: no further than this from the old lettering.
 */
function roomFor({ cut, paper, block }: OldLetters, own: Rect, others: Rect[], rim: boolean, unit: number, farthest: number): Room {
  const { x, y, width, height } = cut, free = new Uint8Array(width * height)
  const away = ([l, t, r, b]: Rect, px: number, py: number): number => Math.max(l - px, px - r, t - py, py - b, 0)
  // The middle between two lines can lie in this cutout, and the other line beyond it.
  const reach = Math.max(own[0] - x, own[1] - y, x + width - own[2], y + height - own[3])
  const close = others.filter((other) => other[0] < x + width + reach && other[2] > x - reach && other[1] < y + height + reach && other[3] > y - reach)
    .map((other) => ({ other, between: Math.min(BETWEEN * unit, 0.4 * Math.max(other[0] - own[2], own[0] - other[2], other[1] - own[3], own[1] - other[3], 0)) }))
  if (!rim && !close.length && farthest === Infinity) return { x, y, width, height, free: paper, block }
  const [bl, bt, br, bb] = block, across = Math.max(30 * unit, (br - bl) * 0.3), along = Math.max(8 * unit, (bb - bt) * 0.15)
  for (let row = 0, at = 0; row < height; row++) for (let column = 0; column < width; column++, at++) {
    if (rim ? column < bl - across || column > br + across || row < bt - along || row > bb + along : !paper[at]) continue
    if (away(block, column, row) > farthest) continue
    const px = column + x, py = row + y
    if (close.length) { const mine = away(own, px, py); if (mine && close.some(({ other, between }) => away(other, px, py) < mine + between)) continue }
    free[at] = 1
  }
  return { x, y, width, height, free, block }
}

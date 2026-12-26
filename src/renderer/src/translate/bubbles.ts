import type { TranslatedLine } from '../../../shared/translate'
import { INK, cropped, cutOut, distances, grown, mark, partsOf, type Colour, type Pixels, type Rect } from './cutout'
import { fillLike, smooth } from './fill'
import type { Room } from './fit'
import { findLetters, noLetters, type OldLetters } from './old-letters'
import { fieldRound, glowOf, rimOf } from './over-drawing'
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
  patch: { x: number; y: number; width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> } | null
  /** Only dots or an exclamation mark, and so was the old lettering, or the title on a cover: it stays as it is. */
  stays: boolean
}

/** Paper this uneven has a grain, or a drawing looks through it; `RUN`: its colour runs from one into another. As steps of its light. */
const GRAIN = 9
const RUN = 1.5

const lightness = ([r, g, b]: Colour): number => r * 0.3 + g * 0.59 + b * 0.11

/** Wider and taller than this share of the width of the page is only a text with a letter for every `PLACE` × `PLACE` pixels, a letter or a list. */
const LARGE = 0.6
const PLACE = 100

/** Such a box says nothing about where the letters are. Half the drawing would be taken for them. */
const isNowhere = ([l, t, r, b]: Rect, text: string, page: Pixels, unit: number): boolean =>
  Math.min(r - l, b - t) > page.width * LARGE && (r - l) * (b - t) > text.length * (PLACE * unit) ** 2

/** Clean a page image in place and say where each line goes. `hasTitles`: it can be a cover or a title page (see titles.ts). */
export function preparePage(page: Pixels, lines: TranslatedLine[], unit: number, hasTitles = false): Placement[] {
  const boxes = lines.map(({ box }): Rect => [
    Math.max(0, Math.floor(box[0] * page.width) - 1), Math.max(0, Math.floor(box[1] * page.height) - 1),
    Math.min(page.width, Math.ceil(box[2] * page.width) + 1), Math.min(page.height, Math.ceil(box[3] * page.height) + 1)
  ])
  const found = boxes.map((box, index) => (isNowhere(box, lines[index].text, page, unit) ? noLetters(page, box) : findLetters(page, box, boxes.filter((_, other) => other !== index), unit)))
  const blocks = found.map(({ cut, block: [l, t, r, b] }): Rect => [l + cut.x, t + cut.y, r + cut.x, b + cut.y])
  /** Every old letter of the page, so that none is taken for a piece of a drawing. */
  const gone = new Uint8Array(page.width * page.height)
  for (const { cut, mask } of found) for (let at = 0; at < mask.length; at++) if (mask[at]) gone[(((at / cut.width) | 0) + cut.y) * page.width + at % cut.width + cut.x] = 1
  /** Letters with a rim can stand on plain paper as well: what is round them has one colour, and so has the place where they stood. */
  const fields = found.map((letters, index) => (letters.overDrawing ? fieldRound(page, letters, blocks.filter((_, other) => other !== index), unit) : null))
  const titles = hasTitles ? titlesOf(page, found.map((letters, index) => ({ text: lines[index].text, box: boxes[index], letters, field: fields[index], isMended: !!lines[index].mended })), unit) : []
  return found.map((letters, index) => {
    const { text } = lines[index], { colour, tall } = letters
    const rim = letters.overDrawing, stays = titles[index] || (!rim && !lines[index].mended && isOnlyMarks(text, letters, unit))
    const patch = stays ? null : rim ? takeOffDrawing(page, letters, gone, fields[index], unit) : takeOffPaper(page, letters, gone)
    const room = roomFor(letters, blocks[index], blocks.filter((_, other) => other !== index), rim, unit)
    return { text, room, tall, light: lightness(colour) < 120, rim, patch, stays }
  })
}

/** Dots and exclamation marks are the same in every language. */
function isOnlyMarks(text: string, { list, tall }: OldLetters, unit: number): boolean {
  const marks = text.replace(/\s/g, '')
  if (!/^[.…!]+$/.test(marks) || !list.length) return false
  if (/!/.test(marks)) return list.length <= marks.length * 2 + 2 && list.filter(([, t, , b]) => b - t > tall * 0.7).length <= marks.length
  return list.every(([l, t, r, b]) => Math.max(r - l, b - t) < Math.min(r - l, b - t) * 3.4 && Math.min(r - l, b - t) < 22 * unit)
}

/** The letters are painted over with the colour of their paper, with their soft edge, but never the edge of the outline. */
function takeOffPaper(page: Pixels, letters: OldLetters, gone: Uint8Array): Placement['patch'] {
  const { cut, colour, mask, stays, paper, beyond } = letters, { x, y, width, height, far } = cut, near = distances(mask, width, height), { data } = page
  const touchesInk = (at: number, reach: number): boolean => {
    const row = (at / width) | 0, column = at - row * width
    for (let ny = Math.max(0, row - reach); ny <= Math.min(height - 1, row + reach); ny++) for (let nx = Math.max(0, column - reach); nx <= Math.min(width - 1, column + reach); nx++) if (stays[ny * width + nx]) return true
    return false
  }
  // The paper right round the letters: a tint of the bubble is met, and a run of colour or grain shows.
  const sum = [0, 0, 0]
  let count = 0, light = 0, squares = 0, steps = 0, pairs = 0, last = -2
  for (let at = 0; at < near.length; at++) if (near[at] >= 4 && near[at] <= 6 && paper[at] && !touchesInk(at, 3)) {
    const from = ((((at / width) | 0) + y) * page.width + at % width + x) * 4
    for (let part = 0; part < 3; part++) sum[part] += data[from + part]
    light += data[from + 1]
    squares += data[from + 1] ** 2
    if (last === at - 1) { steps += Math.abs(data[from + 1] - data[from - 3]); pairs++ }
    last = at
    count++
  }
  const painted = new Uint8Array(near.length)
  for (let at = 0; at < near.length; at++) {
    if (near[at] > 4 || stays[at]) continue
    if (near[at] === 0 || (near[at] <= 2 ? !touchesInk(at, 1) : far[at] > 10 && !touchesInk(at, 2))) painted[at] = 1
  }
  const uneven = count > 60 ? Math.sqrt(Math.max(0, squares / count - (light / count) ** 2)) : 0
  if (uneven > GRAIN && fillFromAround(page, cut, painted, gone, distances(beyond, width, height))) return patchOf(page, cut, painted)
  if (uneven > RUN && steps / pairs < uneven * 0.35) { runOn(page, letters, painted); return patchOf(page, cut, painted) }
  return patchOf(page, cut, painted, count > 20 ? sum.map((part) => Math.round(part / count)) : colour)
}

/** The paper runs from one colour into another, and does so where the letters stood. */
function runOn(page: Pixels, { cut: { x, y, width, height }, paper, block }: OldLetters, painted: Uint8Array): void {
  const place = grown(block, 10, width, height), [l, t, r, b] = place, w = r - l, h = b - t, hole = cropped(painted, width, place), known = cropped(paper, width, place)
  // Neither do the outline and the drawing say anything about the paper.
  const unknown = hole.map((one, at) => (one || !known[at] ? 1 : 0)), layer = new Float32Array(w * h), on = (at: number): number => ((((at / w) | 0) + t + y) * page.width + at % w + l + x) * 4
  for (let part = 0; part < 3; part++) {
    for (let at = 0; at < layer.length; at++) layer[at] = page.data[on(at) + part]
    const run = smooth(layer, unknown, w, h)
    for (let at = 0; at < layer.length; at++) if (hole[at]) page.data[on(at) + part] = run[at]
  }
}

/** The letters go with their rim, and the drawing goes on where they stood. What looks through between them stays: it is no rim. `field`: the colour of a plain ground. */
function takeOffDrawing(page: Pixels, letters: OldLetters, gone: Uint8Array, field: Colour | null, unit: number): Placement['patch'] {
  const { cut, cut: { width, height }, mask, colour } = letters, far = distances(mask, width, height), rim = letters.isBare ? glowOf(page, letters, far, unit) : rimOf(letters, far, unit)
  const hole = new Uint8Array(far.length), own = letters.isBare ? far : distances(far.map((step, at) => (step <= rim && (!step || cut.far[at] <= INK) ? 1 : 0)), width, height)
  for (let at = 0; at < far.length; at++) if (far[at] <= rim + 2 && (letters.isBare || own[at] <= 2)) hole[at] = 1
  if (field) withCutOff(page, letters, hole, field)
  return patchOf(page, cut, hole, field ?? (fillFromAround(page, cut, hole, gone) ? undefined : colour))
}

/** On a plain ground an ornament goes with its title: what is left of it, where the hole cuts through, is in the hole as well. */
function withCutOff(page: Pixels, { cut, block: [l, t, r, b] }: OldLetters, hole: Uint8Array, field: Colour): void {
  const { width, height } = cut, { far } = cutOut(page, [cut.x, cut.y, cut.x + width, cut.y + height], field), rest = far.map((step, at) => (step > GRAIN * 2 && !hole[at] ? 1 : 0)), parts = partsOf(rest, width, height), most = (b - t) / 2
  for (const part of parts.list) {
    if (!part.ink || part.open || part.bottom - part.top > most || part.right - part.left > most || part.right < l - most || part.left > r + most || part.bottom < t - most || part.top > b + most) continue
    let isCut = false
    for (let row = part.from; row < part.to && !isCut; row += 2) for (let at = parts.rows[row]; at < parts.rows[row + 1] && !isCut; at++) isCut = [at - 1, at + 1, at - width, at + width].some((next) => hole[next] === 1)
    if (isCut) mark(parts, part, hole)
  }
}

/** Fills a hole of the page with what goes on around it. `ink` says how far each pixel is from ink that has nothing to do with it. */
function fillFromAround(page: Pixels, { x, y, width, height }: OldLetters['cut'], hole: Uint8Array, gone: Uint8Array, ink?: Uint8Array): boolean {
  const part: Pixels = { data: new Uint8ClampedArray(width * height * 4), width, height }, banned = new Uint8Array(hole.length)
  for (let row = 0; row < height; row++) {
    const from = (row + y) * page.width + x
    part.data.set(page.data.subarray(from * 4, (from + width) * 4), row * width * 4)
    banned.set(gone.subarray(from, from + width), row * width)
  }
  if (ink) for (let at = 0; at < banned.length; at++) if (ink[at] <= 2) banned[at] = 1
  if (!fillLike(part, hole, banned)) return false
  for (let at = 0; at < hole.length; at++) if (hole[at]) page.data.set(part.data.subarray(at * 4, at * 4 + 3), ((((at / width) | 0) + y) * page.width + at % width + x) * 4)
  return true
}

/** The marked pixels of a cutout as a picture of their own. With a `colour` they are painted on the page first. */
function patchOf(page: Pixels, { x, y, width, height }: OldLetters['cut'], marked: Uint8Array, colour?: number[]): Placement['patch'] {
  let l = width, t = height, r = 0, b = 0
  for (let at = 0; at < marked.length; at++) if (marked[at]) {
    const row = (at / width) | 0, column = at - row * width
    if (column < l) l = column
    if (column >= r) r = column + 1
    if (row < t) t = row
    if (row >= b) b = row + 1
  }
  if (r <= l || b <= t) return null
  const out = { x: x + l, y: y + t, width: r - l, height: b - t, data: new Uint8ClampedArray((r - l) * (b - t) * 4) }
  for (let row = t; row < b; row++) for (let column = l; column < r; column++) {
    if (!marked[row * width + column]) continue
    const on = ((row + y) * page.width + column + x) * 4, to = ((row - t) * (r - l) + column - l) * 4
    for (let part = 0; part < 3; part++) {
      if (colour) page.data[on + part] = colour[part]
      out.data[to + part] = page.data[on + part]
    }
    out.data[to + 3] = 255
  }
  return out
}

/** Between two lines on the same paper so many pixels stay free, or less where the old ones stood closer together. */
const BETWEEN = 14

/**
 * Where the new lettering may stand: the paper of the bubble, or the place of the old lettering over a drawing. What is nearer to another line is
 * that one's.
 */
function roomFor({ cut, paper, block }: OldLetters, own: Rect, others: Rect[], rim: boolean, unit: number): Room {
  const { x, y, width, height } = cut, free = new Uint8Array(width * height)
  const away = ([l, t, r, b]: Rect, px: number, py: number): number => Math.max(l - px, px - r, t - py, py - b, 0)
  // The middle between two lines can lie in this cutout, and the other line beyond it.
  const reach = Math.max(own[0] - x, own[1] - y, x + width - own[2], y + height - own[3])
  const close = others.filter((other) => other[0] < x + width + reach && other[2] > x - reach && other[1] < y + height + reach && other[3] > y - reach)
    .map((other) => ({ other, between: Math.min(BETWEEN * unit, 0.4 * Math.max(other[0] - own[2], own[0] - other[2], other[1] - own[3], own[1] - other[3], 0)) }))
  const [bl, bt, br, bb] = block, across = Math.max(30 * unit, (br - bl) * 0.3), along = Math.max(8 * unit, (bb - bt) * 0.15)
  for (let row = 0, at = 0; row < height; row++) for (let column = 0; column < width; column++, at++) {
    if (rim ? column < bl - across || column > br + across || row < bt - along || row > bb + along : !paper[at]) continue
    const px = column + x, py = row + y
    if (close.length) { const mine = away(own, px, py); if (mine && close.some(({ other, between }) => away(other, px, py) < mine + between)) continue }
    free[at] = 1
  }
  return { x, y, width, height, free, block }
}

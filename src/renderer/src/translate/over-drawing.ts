import { cropped, distances, grown, type Colour, type Cutout, type Pixels, type Rect } from './cutout'
import { CRY } from './letter-parts'
import type { OldLetters } from './old-letters'

/** Lettering that stands on a drawing instead of in a bubble. Mostly it has a rim of another colour, so that it can be read there. */

/** So much of what lies beside the letters is dots where they stand on a tone. */
const TONED = 0.15

/**
 * In a bubble there is nothing but paper between the letters; over a drawing it looks through between the words. Where the words stand close
 * together, their paper is no more than a rim round them, or it goes on between the strokes of a hatching. `block` is where they stand, `tall`
 * the height of a letter, `beyond` marks ink that is larger than any letter, `dots` what is far smaller. Dots on all sides of the letters are the tone of a drawing.
 */
export function isOverDrawing(cut: Cutout, masks: { mask: Uint8Array; paper: Uint8Array; beyond: Uint8Array; dots: Uint8Array }, block: Rect, tall: number, letters: number): boolean {
  if (!letters) return false
  const place = grown(block, Math.round(tall * 2.5), cut.width, cut.height), width = place[2] - place[0], height = place[3] - place[1]
  const whole = place[0] === 0 && place[1] === 0 && place[2] === cut.width && place[3] === cut.height
  const [mask, paper, beyond, dots] = whole ? [masks.mask, masks.paper, masks.beyond, masks.dots] : [masks.mask, masks.paper, masks.beyond, masks.dots].map((one) => cropped(one, cut.width, place))
  const near = Math.max(2, Math.round(tall * 0.35)), rim = Math.max(3, tall * 0.35), wide = Math.round(tall * 0.95), far = distances(mask, width, height)
  const hasStrokes = beyond.includes(1), hasDots = dots.includes(1)
  if (!hasStrokes && !hasDots) {
    let around = 0, open = 0, papers = 0, size = 0, ring = 0, light = 0
    for (let at = 0; at < far.length; at++) {
      const step = far[at]
      if (step <= near) around++
      else if (step <= wide) { ring++; if (paper[at]) light++ }
      if (paper[at]) { papers++; if (step > rim) open++ }
      if (mask[at]) size++
    }
    return (letters >= CRY * 1.5 && light < ring * 0.3) || (papers < size * 2.6 && open < around * (letters >= CRY ? 0.3 : 0.15))
  }
  const strokes = hasStrokes ? strokesOn(paper, beyond, width, height, tall * 0.6) : null
  let around = 0, open = 0, papers = 0, size = 0, between = 0, ring = 0, light = 0, hatched = 0
  const l = block[0] - place[0], t = block[1] - place[1], r = block[2] - place[0], b = block[3] - place[1], sides = [0, 0, 0, 0], toned = [0, 0, 0, 0]
  /** Where the last letter stood in each column, and how much drawing was seen since. */
  const above = new Int32Array(width).fill(-1e6), since = new Int32Array(width)
  for (let y = 0, at = 0; y < height; y++) for (let x = 0, last = -1e6, seen = 0; x < width; x++, at++) {
    if (far[at] <= near) around++
    else if (far[at] <= wide) {
      ring++
      if (paper[at]) light++
      if (strokes && strokes[at]) hatched++
      if (hasDots) { const side = y < t ? 0 : y >= b ? 1 : x < l ? 2 : x >= r ? 3 : -1; if (side >= 0) { sides[side]++; if (dots[at]) toned[side]++ } }
    }
    if (paper[at]) { papers++; if (far[at] > rim) open++ }
    if (mask[at]) {
      size++
      if (x - last < tall * 1.6) between += seen
      if (y - above[x] < tall * 1.4) between += since[x]
      last = x
      above[x] = y
      seen = since[x] = 0
    } else if (beyond[at]) { seen++; since[x]++ }
  }
  if (toned.every((count, side) => count > sides[side] * TONED)) return true
  if (between > around * 0.004 || (letters >= CRY && hatched > ring * 0.25) || (letters >= CRY * 1.5 && light < ring * 0.3)) return true
  return papers < size * 2.6 && open < around * (letters >= CRY ? 0.3 : 0.15)
}

/** 1 on ink that lies on the paper: it has paper to both sides, or above and below, no more than `most` pixels apart. */
function strokesOn(paper: Uint8Array, beyond: Uint8Array, width: number, height: number, most: number): Uint8Array {
  const out = new Uint8Array(paper.length)
  const along = (first: number, step: number, count: number): void => {
    for (let one = 1; one < count - 1; one++) {
      if (!beyond[first + one * step] || !paper[first + (one - 1) * step]) continue
      let end = one + 1
      while (end < count && beyond[first + end * step]) end++
      if (end < count && end - one <= most && paper[first + end * step]) for (let at = one; at < end; at++) out[first + at * step] = 1
      one = end
    }
  }
  for (let y = 0; y < height; y++) along(y * width, 1, width)
  for (let x = 0; x < width; x++) along(x, width, height)
  return out
}

/** A ring round the letters, from here to there, on a page 1600 pixels tall; so much of it has one colour on a plain ground. */
const RING = [14, 34] as const
const PLAIN = 0.9

/** The colour of a ground that is plain all round the letters and their rim, or null. What stands near other lines does not count. */
export function fieldRound({ data, width: across }: Pixels, { cut: { x, y, width, height }, mask }: OldLetters, others: readonly Rect[], unit: number): Colour | null {
  const far = distances(mask, width, height), bins = new Map<number, [number, number, number, number]>(), near = RING[0] * unit
  let all = 0
  for (let row = 0, at = 0; row < height; row++) for (let column = 0; column < width; column++, at++) {
    if (far[at] < near || far[at] > RING[1] * unit) continue
    const px = column + x, py = row + y
    if (others.some(([l, t, r, b]) => px > l - near && px < r + near && py > t - near && py < b + near)) continue
    const on = (py * across + px) * 4, key = ((data[on] + 16) >> 5) * 81 + ((data[on + 1] + 16) >> 5) * 9 + ((data[on + 2] + 16) >> 5), bin = bins.get(key) ?? [0, 0, 0, 0]
    bin[0]++
    for (let part = 0; part < 3; part++) bin[part + 1] += data[on + part]
    bins.set(key, bin)
    all++
  }
  const [most, ...sum] = [...bins.values()].reduce((one, other) => (other[0] > one[0] ? other : one), [0, 0, 0, 0])
  return most > all * PLAIN ? sum.map((part) => Math.round(part / most)) as Colour : null
}

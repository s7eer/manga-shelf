import { cropped, distances, grown, type Colour, type Cutout, type Pixels, type Rect } from './cutout'
import { CRY } from './letter-parts'
import type { OldLetters } from './old-letters'

/** Lettering that stands on a drawing instead of in a bubble. Mostly it has a rim of another colour, so that it can be read there. */

/**
 * In a bubble there is nothing but paper between the letters; over a drawing it looks through between the words. Where the words stand close
 * together, their paper is no more than a rim round them, or it goes on between the strokes of a hatching. `block` is where they stand, `tall`
 * the height of a letter, `beyond` marks ink that is larger than any letter.
 */
export function isOverDrawing(cut: Cutout, masks: { mask: Uint8Array; paper: Uint8Array; beyond: Uint8Array }, block: Rect, tall: number, letters: number): boolean {
  if (!letters) return false
  const place = grown(block, Math.round(tall * 2.5), cut.width, cut.height), width = place[2] - place[0], height = place[3] - place[1]
  const [mask, paper, beyond] = [masks.mask, masks.paper, masks.beyond].map((one) => cropped(one, cut.width, place))
  const near = Math.max(2, Math.round(tall * 0.35)), rim = Math.max(3, tall * 0.35), wide = Math.round(tall * 0.95), far = distances(mask, width, height)
  const strokes = strokesOn(paper, beyond, width, height, tall * 0.6)
  let around = 0, open = 0, papers = 0, size = 0, between = 0, ring = 0, light = 0, hatched = 0
  /** Where the last letter stood in each column, and how much drawing was seen since. */
  const above = new Int32Array(width).fill(-1e6), since = new Int32Array(width)
  for (let y = 0, at = 0; y < height; y++) for (let x = 0, last = -1e6, seen = 0; x < width; x++, at++) {
    if (far[at] <= near) around++
    else if (far[at] <= wide) { ring++; if (paper[at]) light++; if (strokes[at]) hatched++ }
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

/** How thick the rim round the letters is: where the paper round them ends. On light drawing it does not end, so only the places where it does are asked. */
export function rimOf({ cut: { width, height }, mask, paper, tall }: OldLetters, far: Uint8Array, unit: number): number {
  const most = Math.max(3, Math.min(14, Math.round((tall || 14 * unit) * 0.4))), ends = new Float64Array(most + 1)
  for (let y = 1, at = width + 1; y < height - 1; y++, at += 2) for (let x = 1; x < width - 1; x++, at++) {
    const step = far[at]
    if (!step || step > most || paper[at] || mask[at]) continue
    if ([at - 1, at + 1, at - width, at + width].some((next) => far[next] === step - 1 && (step === 1 || paper[next]))) ends[step]++
  }
  const all = ends.reduce((sum, one) => sum + one, 0)
  let seen = 0
  for (let step = 1; step <= most; step++) { seen += ends[step]; if (seen > all * 0.6) return step }
  return 3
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

const OUTWARDS = [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, 3], [3, -3], [-3, -3]]

/** The same for letters without a rim: how far they glow or throw a shadow. As far as that goes, nearly every pixel changes in the same way on the way out. */
export function glowOf({ data, width: across }: Pixels, { cut: { x, y, width, height } }: OldLetters, far: Uint8Array, unit: number): number {
  const most = Math.max(4, Math.round(14 * unit)), count = new Int32Array(most + 1), lighter = new Int32Array((most + 1) * 3), darker = new Int32Array(lighter.length)
  for (let row = 0, at = 0; row < height; row++) for (let column = 0; column < width; column++, at++) {
    const step = far[at]
    if (!step || step > most) continue
    const out = OUTWARDS.find(([dx, dy]) => column + dx >= 0 && column + dx < width && row + dy >= 0 && row + dy < height && far[at + dy * width + dx] === step + 3)
    if (!out) continue
    const here = ((row + y) * across + column + x) * 4, there = here + (out[1] * across + out[0]) * 4
    count[step]++
    for (let part = 0; part < 3; part++) { const more = data[there + part] - data[here + part]; if (more > 3) lighter[step * 3 + part]++; else if (more < -3) darker[step * 3 + part]++ }
  }
  for (let step = most; step > 2; step--) for (let part = step * 3; part < step * 3 + 3; part++) if (Math.max(lighter[part], darker[part]) > count[step] * 0.6) return step
  return 2
}

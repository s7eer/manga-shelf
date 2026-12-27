import { INK, distances, grown, mark, partsOf, straightDistances, type Part, type Pixels, type Rect } from './cutout'
import { apart, blockOf, high, sharedRow, wide, within } from './letter-parts'
import type { OldLetters } from './old-letters'

/** What goes with letters that stand on a drawing: their rim or their glow, and nothing of the drawing beside them. */

/** Beyond the end of a rim or a glow one pixel more has something of its colour. */
const SOFT = 1.5

/**
 * How thick the rim round the letters is. It ends where the share of paper round them falls most from one step outwards to the next: all of a rim has
 * one colour, and of the drawing beyond it only a part has.
 */
function rimOf({ cut: { far }, tall }: OldLetters, away: Float32Array, unit: number): number {
  const most = Math.max(3, Math.min(14, Math.round((tall || 14 * unit) * 0.4))), all = new Float64Array(most + 2), light = new Float64Array(most + 2)
  for (let at = 0; at < away.length; at++) { const step = Math.round(away[at]); if (step <= most + 1) { all[step]++; if (far[at] <= INK) light[step]++ } }
  let rim = Math.min(3, most), largest = 0.04
  for (let step = 1; step <= most; step++) { const fall = light[step] / Math.max(1, all[step]) - light[step + 1] / Math.max(1, all[step + 1]); if (fall > largest) { largest = fall; rim = step } }
  return rim
}

/** A rim is at least so much lighter or darker than the ground, and nearly all round the letters. */
const TONED = 12.5
/** A ground is a tone and not half white, half drawing, where it differs from its mean by no more than this. */
const MIXED = 20
const ROUND = 0.8

/**
 * How thick the rim is where it stands on a tone so light that both count as paper, 0 where there is none. Such letters look as if they stood in a grey
 * bubble, and their rim would stay. `near`: how far each pixel is from them.
 */
export function rimOnTone({ data, width: across }: Pixels, { cut: { x, y, width, height }, paper, tall }: OldLetters, near: Uint8Array, unit: number): number {
  const most = Math.max(3, Math.min(14, Math.round((tall || 14 * unit) * 0.4))), sum = new Float64Array(most + 7), count = new Float64Array(most + 7)
  for (let row = 0, at = 0; row < height; row++) for (let column = 0, source = ((row + y) * across + x) * 4 + 1; column < width; column++, at++, source += 4) {
    const step = near[at]
    if (step && step < most + 7 && paper[at]) { sum[step] += data[source]; count[step]++ }
  }
  let ground = 0, all = 0
  for (let step = most + 1; step < most + 7; step++) { ground += sum[step]; all += count[step] }
  if (all < 60) return 0
  ground /= all
  const off = (step: number): number => sum[step] / Math.max(1, count[step]) - ground, first = off(2)
  if (Math.abs(first) < TONED) return 0
  let uneven = 0
  for (let row = 0, at = 0; row < height; row++) for (let column = 0, source = ((row + y) * across + x) * 4 + 1; column < width; column++, at++, source += 4) {
    if (near[at] > most && near[at] < most + 7 && paper[at]) uneven += (data[source] - ground) ** 2
  }
  // Half on white and half on a drawing, a weak difference is no rim.
  if (Math.abs(first) < TONED * 1.6 && uneven > all * MIXED ** 2) return 0
  let like = 0
  for (let row = 0, at = 0; row < height; row++) for (let column = 0, source = ((row + y) * across + x) * 4 + 1; column < width; column++, at++, source += 4) {
    if (near[at] === 2 && paper[at] && (data[source] - ground) / first > 0.5) like++
  }
  if (like < count[2] * ROUND) return 0
  let rim = 2
  while (rim < most && off(rim + 1) / first > 0.5) rim++
  // White that runs into the tone little by little is a light behind the letters, and stays.
  return off(rim + 2) / first > 0.5 ? 0 : rim
}

/** So much of what is next to a letter is its rim. Of one that is as tall as the others and stands in its place it can be less: a line of the drawing may touch it. */
const RIMMED = 0.94
const TOUCHED = 0.72

/**
 * The letters with their rim, 1 on each of their pixels. What stands between two rims is no part of them. Nor is a stroke of the drawing that was taken for a letter:
 * it has no rim, and gives its place back (`mask`, `stays`, `paper`, `list` and `block` are changed). `box` is the one of the translator, null on a plain ground,
 * where every stroke belongs to the letters. `known`: how thick the rim is, when that has been found out.
 */
export function withRim(page: Pixels, letters: OldLetters, box: Rect | null, unit: number, known = 0): Uint8Array {
  const { cut: { width, height }, mask } = letters
  if (!mask.includes(1)) return new Uint8Array(mask.length)
  let away = straightDistances(mask, width, height), rim = known || rimOf(letters, away, unit)
  if (box) {
    giveBack(letters, box, Math.max(1, rim - 1))
    away = straightDistances(mask, width, height)
    rim = known || rimOf(letters, away, unit)
  }
  const hole = Uint8Array.from(away, (step) => (step <= rim + SOFT ? 1 : 0))
  withTrace(page, letters, away, rim, hole)
  withCorners(letters, away, rim, hole)
  return hole
}

/**
 * The corners of a rim reach further than it is thick, and where rims meet a spot between them is left. A small piece of their colour that hangs on the
 * hole is one of these.
 */
function withCorners({ cut: { far, width, height }, block }: OldLetters, away: Float32Array, rim: number, hole: Uint8Array): void {
  const place = grown(block, rim * 5, width, height), [l, t, r, b] = place, w = r - l, on = (at: number): number => (((at / w) | 0) + t) * width + at % w + l
  const left = new Uint8Array(w * (b - t))
  for (let at = 0; at < left.length; at++) { const there = on(at); if (!hole[there] && far[there] <= INK) left[at] = 1 }
  const parts = partsOf(left, w, b - t)
  for (const part of parts.list) {
    if (!part.ink || part.open || part.size > rim * rim * 0.6 + 12 || Math.max(high(part), wide(part)) > rim * 5) continue
    let least = Infinity, most = 0
    for (let row = part.from; row < part.to; row += 2) for (let at = on(parts.rows[row]), end = at + parts.rows[row + 1] - parts.rows[row]; at < end; at++) { least = Math.min(least, away[at]); most = Math.max(most, away[at]) }
    if (least > rim + SOFT + 1 || most > rim * 1.5 + SOFT + 1) continue
    for (let row = part.from; row < part.to; row += 2) for (const down of [-width, 0, width]) {
      const from = on(parts.rows[row]) + down - 1, to = from + parts.rows[row + 1] - parts.rows[row] + 2
      for (let at = from; at < to; at++) if (away[at] <= rim * 1.5 + SOFT) hole[at] = 1
    }
  }
}

/** On a ground this even, in steps of grey, a trace of a rim so much stronger than the ground can be seen. */
const EVEN = 10
const TRACE = 5

/** Pictures are packed so that a sharp edge leaves traces some pixels beyond it. On an even ground, like black hair, they would show where the letters stood. */
function withTrace({ data, width: across }: Pixels, { cut: { x, y, width, height }, colour }: OldLetters, away: Float32Array, rim: number, hole: Uint8Array): void {
  const light = (at: number): number => data[((((at / width) | 0) + y) * across + at % width + x) * 4 + 1]
  // One pixel more is still somewhat of the colour of the rim, next to the one beyond it.
  const paper = colour[1], soft: number[] = []
  for (let at = width; at < away.length - width; at++) {
    if (hole[at] || away[at] > rim + SOFT + 1.2) continue
    const own = Math.abs(light(at) - paper)
    if ([at - 1, at + 1, at - width, at + width].some((next) => away[next] > away[at] && Math.abs(light(next) - paper) > own + TRACE)) soft.push(at)
  }
  for (const at of soft) hole[at] = 1
  for (let at = 0; at < away.length; at++) {
    if (hole[at] || away[at] > rim + SOFT + 3) continue
    const row = (at / width) | 0, column = at - row * width
    let from = Infinity, to = -Infinity, seen = 0
    for (const [dx, dy] of OUTWARDS) for (const far of [1, 2]) {
      const px = column + dx * far, py = row + dy * far, there = py * width + px
      if (px < 0 || py < 0 || px >= width || py >= height || away[there] <= rim + SOFT + 3) continue
      const value = light(there)
      from = Math.min(from, value); to = Math.max(to, value); seen++
    }
    if (seen > 2 && to - from <= EVEN && Math.abs(light(at) - (from + to) / 2) > TRACE) hole[at] = 1
  }
}

const isRound = (part: Part): boolean => wide(part) < high(part) * 1.4 && high(part) < wide(part) * 1.4 && part.size > wide(part) * high(part) * 0.6

/** Takes what has no rim off the letters. `reach`: so far away from a letter all has to be paper. */
function giveBack(letters: OldLetters, box: Rect, reach: number): void {
  const { cut: { far, width, height }, mask, stays, paper, tall } = letters, parts = partsOf(mask, width, height), all = parts.list.filter((part) => part.ink), taken = new Set<Part>()
  /** A crumb is so small that it goes with the rim of a letter, or it is none. */
  const isCrumb = (part: Part): boolean => Math.max(high(part), wide(part)) <= tall * 0.12, large = new Uint8Array(mask.length)
  for (const part of all) if (!isCrumb(part)) mark(parts, part, large)
  /** How much of what is next to a part is paper, or a letter. */
  const rimmed = (part: Part): number => {
    const [l, t, r, b] = grown([part.left, part.top, part.right, part.bottom], reach + 1, width, height), w = r - l, own = new Uint8Array(w * (b - t))
    for (let one = 0; one < own.length; one++) if (parts.of[(((one / w) | 0) + t) * width + one % w + l] === part.number) own[one] = 1
    const away = straightDistances(own, w, b - t)
    let count = 0, light = 0
    for (let one = 0; one < own.length; one++) {
      const step = Math.round(away[one]), at = (((one / w) | 0) + t) * width + one % w + l
      if (step && step <= reach) { count++; if (far[at] <= INK || large[at]) light++ }
    }
    return light / Math.max(1, count)
  }
  // Where words are turned to go down the page, each letter is as wide as it was tall.
  const isDown = letters.block[3] - letters.block[1] > (letters.block[2] - letters.block[0]) * 2, isLike = (size: number): boolean => size > tall * (isDown ? 0.45 : 0.7) && size < tall * 1.4
  const isTall = (part: Part): boolean => isLike(high(part)) || (isDown && isLike(wide(part)))
  for (const part of all) if (isTall(part) && within(parts, part, width, box) > 0.5 && rimmed(part) >= TOUCHED) taken.add(part)
  // The box can be too narrow. Then the words go on beside it.
  let rest = all.filter((part) => isTall(part) && !taken.has(part) && rimmed(part) >= RIMMED)
  for (let more = true; more;) {
    more = false
    rest = rest.filter((part) => { if (![...taken].some((one) => apart(one, part) < tall)) return true; taken.add(part); return !(more = true) })
  }
  // With hardly any letter left, these have another rim than was thought, and nothing says which of them are strokes.
  const size = (parts: Iterable<Part>): number => [...parts].reduce((sum, part) => sum + part.size, 0)
  if (size(taken) < size(all.filter((part) => isTall(part) && within(parts, part, width, box) > 0.5)) * 0.4) return
  const [l, t, r, b] = blockOf([...taken], box), hasNone = !taken.size
  // Dots, commas and dashes stand among the letters, or in a row with other dots, or in the box with nothing at all of the drawing beside them.
  for (const part of all) if (high(part) > tall * 0.3 && within(parts, part, width, box) > 0.9 && rimmed(part) > 0.98) taken.add(part)
  // Three of one size are a pause, also when they stand one below the other.
  const dots = all.filter((part) => !taken.has(part) && !isCrumb(part) && isRound(part) && within(parts, part, width, box) > 0.9 && rimmed(part) >= TOUCHED)
  for (const part of dots) if (dots.filter((one) => Math.abs(high(one) - high(part)) <= Math.max(2, high(part) * 0.25)).length > 2) taken.add(part)
  rest = all.filter((part) => {
    if (taken.has(part)) return false
    const x = (part.left + part.right) / 2, y = (part.top + part.bottom) / 2
    return !isTall(part) && !isCrumb(part) && x > l - tall && x < r + tall * 2 && y > t - tall * 0.25 && y < b + tall * 0.25 && rimmed(part) >= RIMMED
  })
  for (let more = true; more;) {
    more = false
    rest = rest.filter((part) => {
      if (!hasNone && ![...taken].some((one) => apart(one, part) < tall * 0.8 && (isTall(one) || sharedRow(one, part) > high(part) * 0.7))) return true
      taken.add(part)
      return !(more = true)
    })
  }
  letters.isPartial = all.some((part) => !taken.has(part) && high(part) > tall * 0.4 && within(parts, part, width, box) > 0.7)
  for (const part of all) if (!taken.has(part)) {
    mark(parts, part, mask, 0)
    mark(parts, part, stays)
    mark(parts, part, paper, 0)
  }
  letters.list = [...taken].map(({ left, top, right, bottom }): Rect => [left, top, right, bottom])
  // The rim belongs to their place.
  if (taken.size) letters.block = grown(blockOf([...taken], letters.block), reach + 1, width, height)
}

const OUTWARDS = [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, 3], [3, -3], [-3, -3]]

/** The same for letters without a rim, with their glow or shadow. As far as that goes, nearly every pixel changes in the same way on the way out. */
export function withGlow({ data, width: across }: Pixels, { cut: { x, y, width, height }, mask }: OldLetters, unit: number): Uint8Array {
  if (!mask.includes(1)) return new Uint8Array(mask.length)
  const far = distances(mask, width, height), most = Math.max(4, Math.round(14 * unit)), count = new Int32Array(most + 1), lighter = new Int32Array((most + 1) * 3), darker = new Int32Array(lighter.length)
  const upTo = (reach: number): Uint8Array => Uint8Array.from(far, (step) => (step <= reach ? 1 : 0))
  for (let row = 0, at = 0; row < height; row++) for (let column = 0; column < width; column++, at++) {
    const step = far[at]
    if (!step || step > most) continue
    const out = OUTWARDS.find(([dx, dy]) => column + dx >= 0 && column + dx < width && row + dy >= 0 && row + dy < height && far[at + dy * width + dx] === step + 3)
    if (!out) continue
    const here = ((row + y) * across + column + x) * 4, there = here + (out[1] * across + out[0]) * 4
    count[step]++
    for (let part = 0; part < 3; part++) { const more = data[there + part] - data[here + part]; if (more > 3) lighter[step * 3 + part]++; else if (more < -3) darker[step * 3 + part]++ }
  }
  for (let step = most; step > 2; step--) for (let part = step * 3; part < step * 3 + 3; part++) if (Math.max(lighter[part], darker[part]) > count[step] * 0.6) return upTo(step + 2)
  return upTo(4)
}

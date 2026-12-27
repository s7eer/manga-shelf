import { cropped, cutOut, distances, grown, mark, partsOf, straightDistances, type Colour, type Pixels } from './cutout'
import { fillLike, smooth } from './fill'
import { banOtherPanels } from './other-panels'
import type { OldLetters } from './old-letters'

/** Taking the old letters of one line off the page: in a bubble with the colour of its paper, over a drawing with what goes on around them. */

/** The part of the page that was painted over, everything else see-through. */
export interface Patch { x: number; y: number; width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }

/** Paper this uneven has a grain, or a drawing looks through it; `RUN`: its colour runs from one into another. As steps of its light. */
const GRAIN = 9
const RUN = 1.5

/** The paper right round the letters of a line. */
export interface Ground {
  /** Its mean colour, null where there is too little of it. */
  colour: Colour | null
  /** It is even, and the letters fade into it. */
  isFading: boolean
  /** It has a grain. */
  isUneven: boolean
  /** And it goes on beyond what was looked at: it is no bubble, but a light part of a drawing. */
  isDrawn: boolean
  /** Its colour runs from one into another. */
  isRun: boolean
  /** How far each pixel is from the letters. */
  near: Uint8Array
}

/** Some ink that stays is no further from a pixel than this. */
const touches = ({ cut: { width, height }, stays }: OldLetters, at: number, reach: number): boolean => {
  const row = (at / width) | 0, column = at - row * width
  for (let ny = Math.max(0, row - reach); ny <= Math.min(height - 1, row + reach); ny++) for (let nx = Math.max(0, column - reach); nx <= Math.min(width - 1, column + reach); nx++) if (stays[ny * width + nx]) return true
  return false
}

/** A tint of the bubble is met by it, and a run of colour or grain shows. */
export function groundOf({ data, width: across }: Pixels, letters: OldLetters): Ground {
  const { cut: { x, y, width, height }, mask, paper } = letters, near = distances(mask, width, height)
  const sum = [0, 0, 0]
  let count = 0, light = 0, squares = 0, steps = 0, pairs = 0, last = -2
  for (let row = 0, at = 0; row < height; row++) for (let column = 0, from = ((row + y) * across + x) * 4; column < width; column++, at++, from += 4) {
    if (near[at] < 4 || near[at] > 6 || !paper[at] || touches(letters, at, 3)) continue
    for (let part = 0; part < 3; part++) sum[part] += data[from + part]
    light += data[from + 1]
    squares += data[from + 1] ** 2
    if (last === at - 1) { steps += Math.abs(data[from + 1] - data[from - 3]); pairs++ }
    last = at
    count++
  }
  const uneven = count > 60 ? Math.sqrt(Math.max(0, squares / count - (light / count) ** 2)) : 0
  const isFading = uneven > GRAIN && fadesOut(letters), isUneven = uneven > GRAIN && !isFading
  return { colour: count > 20 ? sum.map((part) => Math.round(part / count)) as Colour : null, isFading, isUneven, isDrawn: isUneven && isOpen(letters), isRun: uneven > RUN && steps / pairs < uneven * 0.35, near }
}

/** The paper reaches the edge of the cutout, on more than a few pixels. */
export function isOpen({ cut: { width, height }, paper }: OldLetters): boolean {
  let count = 0
  for (let x = 0; x < width; x++) count += paper[x] + paper[(height - 1) * width + x]
  for (let y = 0; y < height; y++) count += paper[y * width] + paper[(y + 1) * width - 1]
  return count > (width + height) * 0.05
}

/** The letters are painted over with the colour of their paper, with their soft edge, but never the edge of the outline. */
export function takeOffPaper(page: Pixels, letters: OldLetters, gone: Uint8Array | null, { colour, isFading, isUneven, isRun, near }: Ground): Patch | null {
  const { cut, cut: { far }, stays } = letters, painted = new Uint8Array(near.length)
  for (let at = 0; at < near.length; at++) {
    if (near[at] > 4 || stays[at]) continue
    if (near[at] === 0 || (near[at] <= 2 ? !touches(letters, at, 1) : far[at] > 10 && !touches(letters, at, 2))) painted[at] = 1
  }
  // The grain goes on, taken from nowhere but the paper itself.
  if (isUneven && fillFromAround(page, cut, painted, gone!, letters.paper)) return patchOf(page, cut, painted)
  if (isFading) { withRest(letters, painted); return patchOf(page, cut, painted, letters.colour) }
  const ink = colour ?? letters.colour
  if (isRun) runOn(page, letters, painted)
  if (letters.isStuck) {
    if (!isRun) paint(page, cut, painted, ink)
    drawRules(page, letters, painted)
    return patchOf(page, cut, painted)
  }
  return isRun ? patchOf(page, cut, painted) : patchOf(page, cut, painted, ink)
}

/** Paints the marked pixels of a cutout on the page. */
function paint(page: Pixels, { x, y, width }: OldLetters['cut'], marked: Uint8Array, colour: number[]): void {
  for (let at = 0; at < marked.length; at++) if (marked[at]) for (let part = 0; part < 3; part++) page.data[((((at / width) | 0) + y) * page.width + at % width + x) * 4 + part] = colour[part]
}

/** A rule is so long on both sides of what was painted over, and no thicker. */
const LONG = 14
const THICK = 6

/** A straight rule that letters stood on, like the lower edge of a panel that cuts them off, goes on where it went with them. */
function drawRules(page: Pixels, { cut: { x, y, width, height, far }, stays }: OldLetters, painted: Uint8Array): void {
  const on = (at: number): number => ((((at / width) | 0) + y) * page.width + at % width + x) * 4
  // A thin rule is grey where it lies between two rows of pixels.
  const isInk = (at: number): boolean => stays[at] === 1 || (far[at] > 30 && !painted[at])
  /** From this place on there is a thin line that way. Its first pixels can have gone with the letters. */
  const rule = (at: number, step: number, aside: number, left: number): number => {
    let first = 0
    while (first < 4 && first < left && !isInk(at + first * step)) first++
    if (first + LONG > left) return -1
    for (let one = first; one < first + LONG; one++) if (!isInk(at + one * step)) return -1
    // It is as thick at its end as where it begins, and lies on the same pixels: a slanting stroke is no rule.
    const reach = (from: number, way: number): number => { let long = 0; for (let there = from + way; long <= THICK && there >= 0 && there < far.length && isInk(there); there += way) long++; return long }
    const near = at + (first + 2) * step, end = at + (first + LONG - 1) * step, over = reach(near, aside), under = reach(near, -aside)
    return over + under >= THICK || Math.abs(over - reach(end, aside)) > 1 || Math.abs(under - reach(end, -aside)) > 1 ? -1 : near
  }
  const along = (start: number, step: number, aside: number, count: number): void => {
    for (let from = 1; from < count; from++) {
      if (!painted[start + from * step] || painted[start + (from - 1) * step]) continue
      let end = from
      for (let to = from; to < count && to - end < 6; to++) if (painted[start + to * step]) end = to + 1
      const a = rule(start + (from - 1) * step, -step, aside, from), b = a < 0 ? -1 : rule(start + end * step, step, aside, count - end)
      if (b >= 0) for (let one = from; one < end; one++) if (painted[start + one * step]) for (let part = 0; part < 3; part++) {
        const share = (one - from + 1) / (end - from + 1)
        page.data[on(start + one * step) + part] = page.data[on(a) + part] * (1 - share) + page.data[on(b) + part] * share
      }
      from = end
    }
  }
  for (let row = 0; row < height; row++) along(row * width, 1, width, width)
  for (let column = 0; column < width; column++) along(column, width, 1, height)
}

/** So little beside the colour of the paper is nothing, and so much of the paper round the letters is nothing but paper where it is even. */
const FAINT = 6
const EVEN = 0.97
/** Letters fade away within this share of their height. */
const FADING = 0.6

/** Further away the paper is even: what is uneven right round the letters is what they fade into. */
function fadesOut({ cut: { far, width, height }, mask, tall, stays }: OldLetters): boolean {
  const away = straightDistances(mask, width, height)
  let all = 0, even = 0
  for (let at = 0; at < away.length; at++) if (away[at] > tall * FADING && away[at] < tall * (FADING + 0.3) && !stays[at]) { all++; if (far[at] <= FAINT) even++ }
  return all >= 60 && even >= all * EVEN
}

/** On even paper what is left of letters that fade away goes with them. */
function withRest({ cut: { far, width, height }, mask, stays, tall }: OldLetters, painted: Uint8Array): void {
  const away = straightDistances(mask, width, height)
  const next: number[] = []
  for (let at = 0; at < painted.length; at++) if (painted[at]) next.push(at)
  while (next.length) {
    const at = next.pop()!, x = at % width
    for (const other of [x ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width < painted.length ? at + width : -1]) {
      if (other < 0 || painted[other] || stays[other] || far[other] <= FAINT || away[other] > tall * FADING) continue
      painted[other] = 1
      next.push(other)
    }
  }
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

/** The letters go with their rim (`hole`), and the drawing goes on where they stood. `field`: the colour of a plain ground. */
export function takeOffDrawing(page: Pixels, letters: OldLetters, hole: Uint8Array, gone: Uint8Array, field: Colour | null): Patch | null {
  if (!hole.includes(1)) return null
  if (field) withCutOff(page, letters, hole, field)
  return patchOf(page, letters.cut, hole, field ?? (fillFromAround(page, letters.cut, hole, gone) ? undefined : letters.colour))
}

/** On a plain ground an ornament goes with its title: what is left of it, where the hole cuts through, is in the hole as well. */
function withCutOff(page: Pixels, { cut, block: [l, t, r, b] }: OldLetters, hole: Uint8Array, field: Colour): void {
  const { width, height } = cut, { far } = cutOut(page, [cut.x, cut.y, cut.x + width, cut.y + height], field), rest = far.map((step, at) => (step > GRAIN * 2 && !hole[at] ? 1 : 0)), parts = partsOf(rest, width, height), most = (b - t) / 2
  for (const part of parts.list) {
    if (!part.ink || part.open || part.bottom - part.top > most || part.right - part.left > most * 2 || part.right < l - most || part.left > r + most || part.bottom < t - most || part.top > b + most) continue
    let isCut = false
    for (let row = part.from; row < part.to && !isCut; row += 2) for (let at = parts.rows[row]; at < parts.rows[row + 1] && !isCut; at++) isCut = [at - 1, at + 1, at - width, at + width].some((next) => hole[next] === 1)
    if (isCut) mark(parts, part, hole)
  }
}

/** Fills a hole of the page with what goes on around it, or only with what is marked in `only`. */
function fillFromAround(page: Pixels, { x, y, width, height }: OldLetters['cut'], hole: Uint8Array, gone: Uint8Array, only?: Uint8Array): boolean {
  const part: Pixels = { data: new Uint8ClampedArray(width * height * 4), width, height }, banned = new Uint8Array(hole.length)
  for (let row = 0; row < height; row++) {
    const from = (row + y) * page.width + x
    part.data.set(page.data.subarray(from * 4, (from + width) * 4), row * width * 4)
    banned.set(gone.subarray(from, from + width), row * width)
  }
  if (only) for (let at = 0; at < banned.length; at++) if (!only[at]) banned[at] = 1
  const near = Uint8Array.from(banned)
  banOtherPanels(part, hole, near)
  // A panel can be no larger than the letters in it. Then what stands beside it is better than nothing.
  if (!fillLike(part, hole, near) && !fillLike(part, hole, banned)) return false
  for (let at = 0; at < hole.length; at++) if (hole[at]) page.data.set(part.data.subarray(at * 4, at * 4 + 3), ((((at / width) | 0) + y) * page.width + at % width + x) * 4)
  return true
}

/**
 * The marked pixels of a cutout as a picture of their own. With a `colour` they are painted on the page first. The pixels right beside them go along as
 * they are: the picture is laid over the page at other sizes, and at its edge the old letters would shine through.
 */
function patchOf(page: Pixels, cut: OldLetters['cut'], marked: Uint8Array, colour?: number[]): Patch | null {
  const { x, y, width, height } = cut, wide = new Uint8Array(marked.length)
  let l = width, t = height, r = 0, b = 0
  for (let row = 0, at = 0; row < height; row++) for (let column = 0; column < width; column++, at++) {
    if (!marked[at]) continue
    if (colour) { const on = ((row + y) * page.width + column + x) * 4; page.data[on] = colour[0]; page.data[on + 1] = colour[1]; page.data[on + 2] = colour[2] }
    if (column < l) l = column
    if (column >= r) r = column + 1
    if (row < t) t = row
    b = row + 1
    wide[at] = 1
    // Only at the edge of what is marked something is added.
    if (marked[at - 1] && marked[at + 1] && marked[at - width] && marked[at + width]) continue
    const left = column > 0 ? column - 1 : column, right = column + 1 < width ? column + 1 : column
    for (let there = (row > 0 ? row - 1 : row) * width, end = (row + 1 < height ? row + 1 : row) * width; there <= end; there += width) {
      wide[there + left] = 1
      if (left < column) wide[there + column] = 1
      if (right > column) wide[there + right] = 1
    }
  }
  if (r <= l || b <= t) return null
  l = Math.max(0, l - 1); t = Math.max(0, t - 1); r = Math.min(width, r + 1); b = Math.min(height, b + 1)
  const across = r - l, out = { x: x + l, y: y + t, width: across, height: b - t, data: new Uint8ClampedArray(across * (b - t) * 4) }
  for (let row = t; row < b; row++) for (let column = l; column < r; column++) {
    if (!wide[row * width + column]) continue
    const on = ((row + y) * page.width + column + x) * 4, to = ((row - t) * across + column - l) * 4
    out.data[to] = page.data[on]; out.data[to + 1] = page.data[on + 1]; out.data[to + 2] = page.data[on + 2]; out.data[to + 3] = 255
  }
  return out
}

import type { Pixels } from './cutout'

/**
 * A hole in a field of lines: speed lines, straight hatching, rain. They run through it from end to end. It is one where what stands at both ends of the
 * ways through the hole is alike, and not so when one end is moved a little aside.
 */

/** So far aside the ends are compared as well, in pixels. */
const ASIDE = [-4, -2, 2, 4]
/** Half the side of the square in which it has to be so. */
const ROUND = 5
/** The ends are so unlike when they are moved aside, in steps of grey, or there is no line. And no more than this share of that when they are not. */
const CONTRAST = 14
const ALIKE = 0.5
/** So much of the hole has to be like that. In other drawings it is hardly ever more than a few hundredths. */
const FIELD = 0.25
/** Bricks and tiles have lines both ways. Where this share of what lies round the hole is a stroke across the lines, it is no field of them. */
const CROSSED = 0.035
/** Such a stroke is so long, and this much darker or lighter than what is beside it. The drawing is looked at so far from the hole. */
const STROKE = 7
const SEEN = 30
const AROUND = 24
/** Ends less unlike than this run into each other. */
const SAME = 50
/** Between the lines there can be a tone. A drawing that changes no more than this from step to step beyond an end is one: so many pixels of it are repeated. */
const TONE = 30
const REPEATED = 8
/** One that changes less is plain. */
const PLAIN = 6

/** Fills the hole where it lies in a field of lines, and says whether it did. */
export function drawLines(picture: Pixels, grey: Float32Array, hole: Uint8Array, banned: Uint8Array): boolean {
  const { data, width, height } = picture, inside: number[] = []
  for (let at = 0; at < hole.length; at++) if (hole[at]) inside.push(at)
  let best: Ways | null = null
  for (const way of directions(grey, hole, width, height)) {
    const ways = waysThrough(picture, inside, grey, hole, banned, way)
    if (ways.share > (best?.share ?? FIELD) && crossings(grey, hole, width, height, way) < CROSSED) best = ways
  }
  if (!best || !isAlong(best)) return false
  const colours = new Uint8ClampedArray(data)
  for (const [number, at] of inside.entries()) {
    const a = best.one[number], b = best.two[number], [x, y] = a < 0 ? [b, b] : b < 0 ? [a, a] : [a, b]
    if (x < 0) continue
    const one = best.steady(x, x === a ? 1 : -1), two = best.steady(y, y === b ? -1 : 1), far = best.part[number]
    // Of two that differ the one counts beyond which the lines go on: hair or a frame can stand at the other end.
    // A tone thins out from its end to the other, dot by dot.
    const share = Math.abs(grey[x] - grey[y]) >= SAME ? (one > two ? 1 : 0) : Math.max(one, two) < PLAIN ? far : far > scattered(at) ? 1 : 0
    const from = best.beyond(x, x === a ? 1 : -1, one, number) * 4, to = best.beyond(y, y === b ? -1 : 1, two, number) * 4
    for (let part = 0; part < 3; part++) data[at * 4 + part] = colours[from + part] * (1 - share) + colours[to + part] * share
  }
  for (const [number, at] of inside.entries()) if (best.one[number] >= 0 || best.two[number] >= 0) hole[at] = 0
  return true
}

/** Beyond one of its ends nearly every way goes on as it is there: a line does, the dots of a coarse tone do not. At the other end hair or a frame can stand. */
function isAlong({ one, two, steady }: Ways): boolean {
  const step = Math.max(1, (one.length / 200) | 0)
  let all = 0, along = 0
  for (let number = 0; number < one.length; number += step) {
    if (one[number] < 0 && two[number] < 0) continue
    all++
    if ((one[number] >= 0 && steady(one[number], 1) <= TONE) || (two[number] >= 0 && steady(two[number], -1) <= TONE)) along++
  }
  return along > all * 0.6
}

interface Ways {
  /** For each place in the hole what is known at both ends of its way, -1 when nothing is, and how far along it lies. */
  one: Int32Array
  two: Int32Array
  part: Float32Array
  /** In how much of the hole a line goes on. */
  share: number
  /** How much the drawing changes on the way on from an end: little along a line. */
  steady(end: number, way: number): number
  /** What is taken from an end: itself, or where there is a tone a pixel beyond it, so that its raster goes on. */
  beyond(end: number, way: number, steady: number, number: number): number
}

function waysThrough({ width, height }: Pixels, inside: number[], grey: Float32Array, hole: Uint8Array, banned: Uint8Array, [ux, uy]: [number, number]): Ways {
  const size = width * height, one = new Int32Array(inside.length).fill(-1), two = new Int32Array(inside.length).fill(-1), part = new Float32Array(inside.length), place = new Int32Array(size), steps = new Uint16Array(inside.length * 2)
  for (const [number, at] of inside.entries()) place[at] = number + 1
  // Every way of this direction once, from edge to edge and back: the last known pixel is one end of what lies in the hole behind it.
  const isFlat = Math.abs(ux) >= Math.abs(uy), slope = isFlat ? uy / ux : ux / uy, long = isFlat ? width : height, wide = isFlat ? height : width, turn = (isFlat ? ux : uy) > 0 ? 1 : -1
  const lean = Int32Array.from({ length: long }, (_, along) => Math.round(along * slope)), first = Math.min(0, -lean[long - 1]), last = wide + Math.max(0, -lean[long - 1])
  for (let line = first; line < last; line++) for (const way of [1, -1]) {
    const ends = way === turn ? two : one, side = way === turn ? 1 : 0
    let known = -1, before = -1, step = 0
    for (let along = way > 0 ? 0 : long - 1; along >= 0 && along < long; along += way) {
      const across = line + lean[along]
      if (across < 0 || across >= wide) continue
      const at = isFlat ? across * width + along : along * width + across
      if (!hole[at]) { before = known; known = banned[at] ? -1 : at; step = 0; continue }
      const number = place[at] - 1
      // Right beside the hole a pixel can still have something of the rim.
      ends[number] = before >= 0 ? before : known
      steps[number * 2 + side] = ++step
    }
  }
  for (let number = 0; number < part.length; number++) part[number] = steps[number * 2] / (steps[number * 2] + steps[number * 2 + 1])
  const alike = new Float32Array(size), aside = new Float32Array(size), seen = new Uint8Array(size)
  for (const [number, at] of inside.entries()) {
    const a = one[number], b = two[number]
    if (a < 0 || b < 0) continue
    let sum = 0, count = 0
    for (const step of ASIDE) {
      const other = place[at + Math.round(-uy * step) + Math.round(ux * step) * width]
      if (!other || two[other - 1] < 0) continue
      sum += Math.abs(grey[a] - grey[two[other - 1]])
      count++
    }
    if (!count) continue
    seen[at] = 1
    alike[at] = Math.abs(grey[a] - grey[b])
    aside[at] = sum / count
  }
  const [near, far, many] = [alike, aside, seen].map((layer) => sums(layer, width, height))
  let count = 0
  for (const at of inside) {
    const y = (at / width) | 0, x = at - y * width, unlike = within(far, x, y, width, height)
    if (seen[at] && unlike >= CONTRAST * within(many, x, y, width, height) && within(near, x, y, width, height) < unlike * ALIKE) count++
  }
  const known = new Map<number, number>()
  const steady = (end: number, way: number): number => {
    const before = known.get(end * way)
    if (before !== undefined) return before
    let sum = 0
    for (let row = -3; row <= 3; row++) for (let step = 1; step < 9; step++) {
      const from = end + Math.round(-uy * row) + Math.round(ux * row) * width, to = from + Math.round(ux * way * step) + Math.round(uy * way * step) * width
      if (from >= 0 && to >= 0 && from < size && to < size) sum += Math.abs(grey[to] - grey[from])
    }
    known.set(end * way, sum / 56)
    return sum / 56
  }
  const beyond = (end: number, way: number, off: number, number: number): number => {
    if (off < PLAIN || off > TONE) return end
    const step = (way > 0 ? steps[number * 2] : steps[number * 2 + 1]) % REPEATED, there = end + Math.round(ux * way * step) + Math.round(uy * way * step) * width
    return there >= 0 && there < size && !hole[there] && !banned[there] ? there : end
  }
  return { one, two, part, steady, beyond, share: count / Math.max(1, inside.length) }
}

/** How much of what lies round the hole is a stroke that runs across this direction. */
function crossings(grey: Float32Array, hole: Uint8Array, width: number, height: number, [ux, uy]: [number, number]): number {
  let l = width, t = height, r = 0, b = 0
  for (let at = 0; at < hole.length; at++) if (hole[at]) { const y = (at / width) | 0, x = at - y * width; l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1) }
  let all = 0, crossed = 0
  const margin = STROKE + 3
  for (let y = Math.max(margin, t - AROUND); y < Math.min(height - margin, b + AROUND); y++) for (let x = Math.max(margin, l - AROUND); x < Math.min(width - margin, r + AROUND); x++) {
    if (hole[y * width + x]) continue
    all++
    let sign = 0, isStroke = true
    for (let step = 0; step < STROKE && isStroke; step++) {
      const px = x - uy * step, py = y + ux * step, one = Math.round(py - uy * 2) * width + Math.round(px - ux * 2), two = Math.round(py + uy * 2) * width + Math.round(px + ux * 2)
      const off = grey[two] - grey[one]
      if (hole[one] || hole[two] || Math.abs(off) < SEEN || (sign && Math.sign(off) !== sign)) isStroke = false
      sign = Math.sign(off)
    }
    if (isStroke) crossed++
  }
  return crossed / Math.max(1, all)
}

/** A number from 0 to 1 for each place, the same every time. */
const scattered = (at: number): number => (Math.imul(at ^ (at >>> 7), 0x9e3779b1) >>> 0) / 4_294_967_296

/** Where so much of what changes round the hole changes in one direction, its lines run across that and nowhere else. */
const LEANING = 0.25

/** The way most lines round the hole run, or along the page and down it. */
function directions(grey: Float32Array, hole: Uint8Array, width: number, height: number): [number, number][] {
  let xx = 0, yy = 0, xy = 0
  for (let y = 1; y < height - 1; y++) for (let x = 1, at = y * width + 1; x < width - 1; x++, at++) {
    if (hole[at] || hole[at - 1] || hole[at + 1] || hole[at - width] || hole[at + width]) continue
    const gx = grey[at + 1] - grey[at - 1], gy = grey[at + width] - grey[at - width]
    xx += gx * gx; yy += gy * gy; xy += gx * gy
  }
  if (Math.hypot(xx - yy, 2 * xy) < LEANING * (xx + yy)) return [[1, 0], [0, 1]]
  // Lines run across the direction in which most changes. Nearly straight ones are taken for straight.
  const angle = Math.atan2(2 * xy, xx - yy) / 2 + Math.PI / 2
  return [[Math.abs(Math.cos(angle)) < 0.012 ? 0 : Math.cos(angle), Math.abs(Math.sin(angle)) < 0.012 ? 0 : Math.sin(angle)]]
}

/** Running sums: with them the sum of any rectangle is found at once. */
function sums(layer: Float32Array | Uint8Array, width: number, height: number): Float64Array {
  const out = new Float64Array((width + 1) * (height + 1))
  for (let y = 0, at = 0; y < height; y++) for (let x = 0, row = 0, to = (y + 1) * (width + 1) + 1; x < width; x++, at++, to++) { row += layer[at]; out[to] = out[to - width - 1] + row }
  return out
}

function within(sum: Float64Array, x: number, y: number, width: number, height: number): number {
  const l = Math.max(0, x - ROUND), r = Math.min(width, x + ROUND + 1), t = Math.max(0, y - ROUND) * (width + 1), b = Math.min(height, y + ROUND + 1) * (width + 1)
  return sum[b + r] - sum[b + l] - sum[t + r] + sum[t + l]
}

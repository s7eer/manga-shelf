import type { Pixels } from './cutout'
import { drawLines } from './fill-lines'
import { goOnInRaster } from './fill-raster'

/**
 * Fills a hole in a drawing from what lies around it: hatching goes on as hatching, bricks as bricks. Every small square over the hole looks for the
 * square of the drawing that is most like it, first in a small copy of the picture, then in larger ones, and the hole takes what stands there.
 * The way is known from "PatchMatch" (Barnes and others, 2009) and "Non-Local Patch-Based Image Inpainting" (Newson and others, 2017).
 */

/** Half the side of a square. */
const REACH = 3
const SQUARE = (2 * REACH + 1) ** 2
/** How much the restlessness of the drawing counts beside its pixels: otherwise smooth grey would win everywhere. */
const TEXTURE = 6 * SQUARE
/** How much the edge of the hole counts beside the pixels of a square. */
const GUIDED = 0.25 * SQUARE
/** The first guess compares each pixel with no more places than this. */
const GUESSES = 200

interface Level {
  width: number
  height: number
  /** How light it is, how restless the drawing is along and down, and on a page in colour how far red and blue are from the grey. */
  layers: Float32Array[]
  /** 1 where the picture is not known. */
  hole: Uint8Array
  /** 1 where nothing may be taken from. */
  banned: Uint8Array
}

/** The same numbers every time, so a page looks the same whenever it is made. */
function chance(): () => number {
  let seed = 20_011
  return () => { seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0; return (seed >>> 0) / 4_294_967_296 }
}

/** Half as large in both directions. A pixel is unknown only when all that it is made of is: so the hole gets no larger. */
function halved({ width, height, layers, hole, banned }: Level): Level {
  const w = width >> 1, h = height >> 1, size = w * h
  const out: Level = { width: w, height: h, layers: layers.map(() => new Float32Array(size)), hole: new Uint8Array(size), banned: new Uint8Array(size) }
  for (let y = 0, to = 0; y < h; y++) for (let x = 0; x < w; x++, to++) {
    const a = 2 * y * width + 2 * x, b = a + 1, c = a + width, d = c + 1
    const ka = hole[a] ? 0 : 1, kb = hole[b] ? 0 : 1, kc = hole[c] ? 0 : 1, kd = hole[d] ? 0 : 1, known = ka + kb + kc + kd
    if (known) for (let part = 0; part < layers.length; part++) { const layer = layers[part]; out.layers[part][to] = (layer[a] * ka + layer[b] * kb + layer[c] * kc + layer[d] * kd) / known }
    else out.hole[to] = 1
    if (banned[a] || banned[b] || banned[c] || banned[d]) out.banned[to] = 1
  }
  return out
}

/** How restless the known drawing is around each pixel, along (`step` 1) or down (`step` one row), over `reach` pixels. */
function texture(grey: Float32Array, hole: Uint8Array, width: number, height: number, step: number, reach: number): Float32Array {
  const sum = new Float64Array((width + 1) * (height + 1)), count = new Int32Array(sum.length), out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0, row = 0, seen = 0, at = y * width, to = (y + 1) * (width + 1) + 1; x < width; x++, at++, to++) {
    if ((step === 1 ? x < width - 1 : y < height - 1) && !hole[at] && !hole[at + step]) { row += Math.abs(grey[at + step] - grey[at]); seen++ }
    sum[to] = sum[to - width - 1] + row
    count[to] = count[to - width - 1] + seen
  }
  for (let y = 0, at = 0; y < height; y++) {
    const t = Math.max(0, y - reach) * (width + 1), b = Math.min(height, y + reach + 1) * (width + 1)
    for (let x = 0; x < width; x++, at++) {
      const l = Math.max(0, x - reach), r = Math.min(width, x + reach + 1), many = count[b + r] - count[b + l] - count[t + r] + count[t + l]
      if (many) out[at] = (sum[b + r] - sum[b + l] - sum[t + r] + sum[t + l]) / many
    }
  }
  return out
}

/** The middles of all squares that lie wholly on known drawing. */
function sources({ width, height, hole, banned }: Level): { ok: Uint8Array; places: Int32Array } {
  // A running count of bad pixels says at once whether a square holds any.
  const bad = new Int32Array((width + 1) * (height + 1)), ok = new Uint8Array(width * height), places = new Int32Array(width * height)
  let end = 0
  for (let y = 0, at = 0; y < height; y++) for (let x = 0, row = 0; x < width; x++, at++) {
    if (hole[at] || banned[at]) row++
    bad[(y + 1) * (width + 1) + x + 1] = bad[y * (width + 1) + x + 1] + row
  }
  for (let y = REACH; y < height - REACH; y++) for (let x = REACH; x < width - REACH; x++) {
    const t = (y - REACH) * (width + 1) + x - REACH, b = t + (2 * REACH + 1) * (width + 1), wide = 2 * REACH + 1
    if (bad[b + wide] - bad[b] - bad[t + wide] + bad[t] === 0) { ok[y * width + x] = 1; places[end++] = y * width + x }
  }
  return { ok, places: places.subarray(0, end) }
}

/** How unlike two squares are, as far as the first one is inside the picture. It stops counting when they are more unlike than `most`. */
function unlike(level: Level, at: number, other: number, most: number): number {
  const { width, height, layers } = level, grey = layers[0], along = layers[1], down = layers[2]
  const a = along[at] - along[other], d = down[at] - down[other]
  let sum = (a * a + d * d) * 2 * TEXTURE
  if (sum >= most) return sum
  const y = (at / width) | 0, x = at - y * width
  const l = x < REACH ? -x : -REACH, r = x > width - 1 - REACH ? width - 1 - x : REACH, t = y < REACH ? -y : -REACH, b = y > height - 1 - REACH ? height - 1 - y : REACH
  const coloured = layers.length > 3, red = layers[3], blue = layers[4]
  for (let row = t; row <= b; row++) {
    for (let one = at + row * width + l, two = other + row * width + l, end = at + row * width + r; one <= end; one++, two++) {
      const off = grey[one] - grey[two]
      sum += off * off
      if (coloured) { const warm = red[one] - red[two], cold = blue[one] - blue[two]; sum += warm * warm + cold * cold }
    }
    if (sum >= most) return sum
  }
  return sum
}

/** The same where a part of the first square is still unknown (`left`): only what is known counts. */
function unlikeKnown({ width, height, layers }: Level, at: number, other: number, most: number, left: Uint8Array): number {
  const y = (at / width) | 0, x = at - y * width
  let sum = 0
  for (let dy = Math.max(-REACH, -y); dy <= REACH && y + dy < height; dy++) for (let dx = Math.max(-REACH, -x); dx <= REACH && x + dx < width; dx++) {
    const step = dy * width + dx
    if (left[at + step]) continue
    for (let part = 0; part < layers.length; part++) {
      const off = layers[part][at + step] - layers[part][other + step]
      sum += off * off * (part === 1 || part === 2 ? TEXTURE / 12 : 1)
    }
    if (sum >= most) return sum
  }
  return sum
}

/** What the hole would be if its colours only ran smoothly from edge to edge. */
export function smooth(layer: Float32Array, hole: Uint8Array, width: number, height: number): Float32Array {
  const out = Float32Array.from(layer), inside: number[] = []
  let sum = 0
  for (let at = 0; at < hole.length; at++) if (hole[at]) inside.push(at); else sum += layer[at]
  for (const at of inside) out[at] = sum / Math.max(1, hole.length - inside.length)
  const back = [...inside].reverse()
  // Each pixel becomes the mean of its neighbours, and a little more: that way it is there much sooner.
  for (let round = 0; round < 40; round++) for (const at of round % 2 ? inside : back) {
    const y = (at / width) | 0, x = at - y * width
    out[at] += 1.6 * ((out[x > 0 ? at - 1 : at + 1] + out[x < width - 1 ? at + 1 : at - 1] + out[y > 0 ? at - width : at + width] + out[y < height - 1 ? at + width : at - width]) / 4 - out[at])
  }
  return out
}

/** What is seen from a place in the hole when one looks for its edge that way. */
const WAYS = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1], [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]]
/** A part of the edge that is twice as far as the nearest one counts as so much less alike. */
const FARTHER = 1500
/** What is taken from as far away as the picture is large costs so much: beside the drawing there can be another one, with another tone. */
const AWAY = 4000

/** For each place in the hole the drawing at its edge, in sixteen directions: its place, and what it costs because it is farther away than another. */
function edgesAround({ width, height, hole, banned }: Level): (number[] | undefined)[] {
  const out: (number[] | undefined)[] = []
  for (let at = 0; at < hole.length; at++) {
    if (!hole[at]) continue
    const y = (at / width) | 0, x = at - y * width, found: number[] = []
    let nearest = Infinity
    for (const [dx, dy] of WAYS) for (let px = x + dx, py = y + dy, far = Math.hypot(dx, dy); px >= 0 && py >= 0 && px < width && py < height; px += dx, py += dy, far += Math.hypot(dx, dy)) {
      const there = py * width + px
      if (hole[there] || banned[there]) continue
      found.push(there, far)
      nearest = Math.min(nearest, far)
      break
    }
    for (let one = 1; one < found.length; one += 2) found[one] = FARTHER * (found[one] / nearest - 1)
    // The nearest ones first: beyond the best so far no other has to be looked at.
    out[at] = found.flatMap((_, one) => (one % 2 ? [] : [one])).sort((a, b) => found[a + 1] - found[b + 1]).flatMap((one) => [found[one], found[one + 1]])
  }
  return out
}

/** How unlike a place of the drawing is to what is most like it at the edge of the hole: there is black hair or a white wall, and no grey between them. */
function unlikeEdges({ layers }: Level, place: number, edges: number[] = []): number {
  let least = edges.length ? Infinity : 0
  for (let one = 0; one < edges.length; one += 2) {
    let sum = edges[one + 1]
    if (sum >= least) break
    for (let part = 0; part < layers.length && sum < least; part++) sum += (layers[part][place] - layers[part][edges[one]]) ** 2 * (part === 1 || part === 2 ? 4 : 1)
    if (sum < least) least = sum
  }
  return least
}

/**
 * The first guess, in the smallest copy: the hole is closed from its edge inwards, each pixel by the square that fits what is known around it. It
 * has to be like something at the edge of the hole as well: otherwise one colour could run through the whole hole.
 */
function closeUp(level: Level, places: Int32Array, best: Int32Array): void {
  const { width, height, layers } = level, left = new Uint8Array(level.hole), step = Math.max(1, places.length / GUESSES)
  const edges = edgesAround(level), size = width * width + height * height
  let open: number[] = []
  for (let at = 0; at < left.length; at++) if (left[at]) open.push(at)
  while (open.length) {
    const edge = open.filter((at) => {
      const x = at % width
      return (x > 0 && !left[at - 1]) || (x < width - 1 && !left[at + 1]) || (at >= width && !left[at - width]) || (at + width < width * height && !left[at + width])
    })
    if (!edge.length) return
    for (const at of edge) {
      let least = Infinity, found = places[0]
      for (let i = 0; i < places.length; i += step) {
        const place = places[i | 0]
        const py = (place / width) | 0, px = place - py * width, y = (at / width) | 0, x = at - y * width
        let cost = (AWAY * ((px - x) ** 2 + (py - y) ** 2) / size) * GUIDED
        if (cost < least) cost += unlikeEdges(level, place, edges[at]) * GUIDED
        if (cost < least) cost += unlikeKnown(level, at, place, least - cost, left)
        if (cost < least) { least = cost; found = place }
      }
      best[at] = found
    }
    for (const at of edge) { for (const layer of layers) layer[at] = layer[best[at]]; left[at] = 0 }
    open = open.filter((at) => left[at])
  }
}

/**
 * For the middle of every square over the hole: `best`, the middle of the square most like it. Gives back how unlike they are. `grid` is how far
 * apart the squares are.
 */
function search(level: Level, ok: Uint8Array, targets: Int32Array, grid: number, best: Int32Array, rounds: number, farthest: number, next: () => number): Float32Array {
  const { width, height } = level, size = width * height, cost = new Float32Array(size).fill(Infinity), down = grid * width
  for (let i = 0; i < targets.length; i++) cost[targets[i]] = unlike(level, targets[i], best[targets[i]], Infinity)
  const attempt = (at: number, other: number): void => {
    if (other < 0 || other >= size || !ok[other] || other === best[at]) return
    const found = unlike(level, at, other, cost[at])
    if (found < cost[at]) { cost[at] = found; best[at] = other }
  }
  for (let round = 0; round < rounds; round++) {
    const back = round % 2 === 1
    for (let i = 0; i < targets.length; i++) {
      const at = targets[back ? targets.length - 1 - i : i], x = at % width
      // Already as good as the same.
      if (cost[at] < SQUARE) continue
      // What was found for the neighbours, moved along by as much.
      if (back) {
        if (x < width - grid && cost[at + grid] < Infinity) attempt(at, best[at + grid] - grid)
        if (at + down < size && cost[at + down] < Infinity) attempt(at, best[at + down] - down)
      } else {
        if (x >= grid && cost[at - grid] < Infinity) attempt(at, best[at - grid] + grid)
        if (at >= down && cost[at - down] < Infinity) attempt(at, best[at - down] + down)
      }
      // Then somewhere else, first far away and then nearer and nearer to the best so far.
      for (let reach = farthest; reach >= 1; reach >>= 1) {
        const by = (best[at] / width) | 0, bx = best[at] - by * width
        const ny = by + Math.round((next() * 2 - 1) * reach), nx = bx + Math.round((next() * 2 - 1) * reach)
        if (nx >= 0 && ny >= 0 && nx < width && ny < height) attempt(at, ny * width + nx)
      }
    }
  }
  return cost
}

/** Every pixel of the hole becomes what the squares over it say, the most fitting ones counting for most. */
function vote({ width, height, hole, layers }: Level, targets: Int32Array, best: Int32Array, cost: Float32Array | null): void {
  const sorted = cost ? Float32Array.from(targets, (at) => cost[at]).sort() : null, usual = Math.max(sorted?.[(sorted.length * 0.6) | 0] ?? 0, 200)
  const sums = layers.map(() => new Float32Array(width * height)), weight = new Float32Array(width * height)
  for (let i = 0; i < targets.length; i++) {
    const at = targets[i], y = (at / width) | 0, x = at - y * width, share = cost ? Math.exp(-cost[at] / usual) + 1e-6 : 1, shift = best[at] - at
    for (let dy = Math.max(-REACH, -y); dy <= REACH && y + dy < height; dy++) for (let dx = Math.max(-REACH, -x); dx <= REACH && x + dx < width; dx++) {
      const to = at + dy * width + dx
      if (!hole[to]) continue
      for (let layer = 0; layer < layers.length; layer++) sums[layer][to] += layers[layer][to + shift] * share
      weight[to] += share
    }
  }
  for (let at = 0; at < hole.length; at++) if (hole[at] && weight[at]) for (let layer = 0; layer < layers.length; layer++) layers[layer][at] = sums[layer][at] / weight[at]
}

/** The middles of the squares that touch the hole, `grid` apart, in reading order. */
function targetsOf({ width, height, hole }: Level, grid: number): Int32Array {
  const near = new Uint8Array(width * height), out: number[] = []
  for (let at = 0; at < hole.length; at++) if (hole[at]) {
    const y = (at / width) | 0, x = at - y * width
    // Inside the hole its neighbours have marked what is around already.
    if (x > 0 && x < width - 1 && y > 0 && y < height - 1 && hole[at - 1] && hole[at + 1] && hole[at - width] && hole[at + width]) { near[at] = 1; continue }
    for (let ny = Math.max(0, y - REACH); ny <= Math.min(height - 1, y + REACH); ny++) near.fill(1, ny * width + Math.max(0, x - REACH), ny * width + Math.min(width, x + REACH + 1))
  }
  for (let y = 0; y < height; y += grid) for (let x = 0; x < width; x += grid) if (near[y * width + x]) out.push(y * width + x)
  return Int32Array.from(out)
}

/**
 * `whole` is 1 on every pixel to fill, `banned` on those that are no part of the drawing, like other lettering. False when there is too little
 * drawing around to take from: then the picture is as it was.
 */
export function fillLike(picture: Pixels, whole: Uint8Array, banned: Uint8Array): boolean {
  const { data, width, height } = picture, size = width * height, hole = Uint8Array.from(whole), next = chance(), grey = new Float32Array(size), red = new Float32Array(size), blue = new Float32Array(size)
  let tint = 0
  for (let at = 0, from = 0; at < size; at++, from += 4) {
    const light = data[from] * 0.3 + data[from + 1] * 0.59 + data[from + 2] * 0.11
    grey[at] = light; red[at] = data[from] - light; blue[at] = data[from + 2] - light
    tint += Math.abs(red[at]) + Math.abs(blue[at])
  }
  if (goOnInRaster(picture, grey, hole, banned)) return true
  if (drawLines(picture, grey, hole, banned) && !hole.includes(1)) return true
  let steps = 0
  while (steps < 4 && Math.min(width, height) >> (steps + 1) >= 32) steps++
  const around = Math.max(1, 1 << steps >> 1), layers = [grey, texture(grey, hole, width, height, 1, around), texture(grey, hole, width, height, width, around)]
  const levels: Level[] = [{ width, height, layers: tint > size * 6 ? [...layers, red, blue] : layers, hole, banned }]
  for (let step = 0; step < steps; step++) levels.push(halved(levels[step]))
  let above: { width: number; height: number; best: Int32Array } | null = null
  for (let number = steps; number >= 0; number--) {
    const level = levels[number], { ok, places } = sources(level)
    if (places.length < 30) { if (!number) return false; continue }
    // In the picture itself every second square along and down is enough: each comes from one of the copy before.
    const grid = number || !above ? 1 : 2, targets = targetsOf(level, grid), best = new Int32Array(level.width * level.height).fill(-1)
    if (!above) closeUp(level, places, best)
    for (const at of targets) {
      let from = best[at]
      if (above) {
        const y = (at / level.width) | 0, x = at - y * level.width, there = above.best[Math.min(above.height - 1, y >> 1) * above.width + Math.min(above.width - 1, x >> 1)]
        if (there >= 0) from = (((there / above.width) | 0) * 2 + (y & 1)) * level.width + (there % above.width) * 2 + (x & 1)
      }
      best[at] = from >= 0 && from < ok.length && ok[from] ? from : places[(next() * places.length) | 0]
    }
    if (above && grid > 1) {
      // Here a first look is enough: each pixel from where the copy before found its square.
      for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at++) if (level.hole[at]) {
        const there = above.best[Math.min(above.height - 1, y >> 1) * above.width + Math.min(above.width - 1, x >> 1)], from = there < 0 ? -1 : (((there / above.width) | 0) * 2 + (y & 1)) * width + (there % above.width) * 2 + (x & 1)
        if (from >= 0 && from < size && !level.hole[from]) for (const layer of level.layers) layer[at] = layer[from]
      }
    } else if (above) vote(level, targets, best, null)
    for (let pass = above ? number ? 2 : 1 : 3; pass > 0; pass--) {
      const cost = search(level, ok, targets, grid, best, 2, above ? 16 : Math.max(level.width, level.height), next)
      if (number || pass > 1) vote(level, targets, best, cost)
    }
    if (grid > 1) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const at = y * width + x, by = (y >> 1) * 2 * width + (x >> 1) * 2, from = best[by] + at - by
      if (hole[at] && at !== by) best[at] = best[by] >= 0 ? from : -1
    }
    above = { width: level.width, height: level.height, best }
  }
  if (!above) return false
  const { best } = above, colours = new Uint8ClampedArray(data)
  for (let at = 0; at < size; at++) if (hole[at] && best[at] >= 0) for (let part = 0; part < 3; part++) data[at * 4 + part] = colours[best[at] * 4 + part]
  return true
}

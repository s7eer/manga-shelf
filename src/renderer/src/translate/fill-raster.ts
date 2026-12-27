import { distances, type Pixels } from './cutout'

/** A hole in a drawing that repeats itself, like the dots of a screentone: it goes on in the same raster, as if nothing had stood there. */

/** So far around the hole the drawing is looked at, and so far it is moved to find where it looks like itself, in pixels. */
const AROUND = 26
const MOVED = 22
/** It repeats itself where it is only this much as unlike as it is on average, and moves less than `LEAST` do not count. */
const REPEATS = 0.12
const LEAST = 3
/** A drawing that changes less than this, in steps of grey, is plain. */
const PLAIN = 12
/** Two places of the raster are so unlike only where something else begins. */
const OTHER = 60
const SAMPLES = 700

/** Fills the hole when the drawing round it repeats itself, and says whether it did. */
export function goOnInRaster({ data, width, height }: Pixels, grey: Float32Array, hole: Uint8Array, banned: Uint8Array): boolean {
  const size = width * height, far = distances(hole, width, height), near: number[] = []
  for (let at = 0; at < size; at++) if (far[at] > 1 && far[at] <= AROUND && !banned[at]) near.push(at)
  const step = Math.max(1, near.length / SAMPLES), places: number[] = []
  for (let one = 0; one < near.length; one += step) places.push(near[one | 0])
  if (places.length < 100) return false
  const isKnown = (at: number): boolean => !hole[at] && !banned[at]
  /** How unlike the drawing is to itself when it is moved by so much. */
  const unlike = (dx: number, dy: number): number => {
    let sum = 0, count = 0
    for (const at of places) {
      const y = (at / width) | 0, x = at - y * width + dx, other = at + dy * width + dx
      if (x < 0 || x >= width || y + dy < 0 || y + dy >= height || !isKnown(other)) continue
      sum += Math.abs(grey[at] - grey[other])
      count++
    }
    return count > places.length * 0.4 ? sum / count : Infinity
  }
  const moves: { dx: number; dy: number; off: number }[] = []
  let all = 0, count = 0
  for (let dy = 0; dy <= MOVED; dy++) for (let dx = dy ? -MOVED : LEAST; dx <= MOVED; dx++) {
    if (Math.hypot(dx, dy) < LEAST) continue
    const off = unlike(dx, dy)
    if (off === Infinity) continue
    all += off
    count++
    moves.push({ dx, dy, off })
  }
  const usual = all / Math.max(1, count), alike = moves.filter(({ off }) => off < usual * REPEATS).sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))
  if (usual < PLAIN || !alike.length) return false
  // Two moves that do not lie on one line reach every place of the raster.
  const [a] = alike, b = alike.find(({ dx, dy }) => Math.abs(dx * a.dy - dy * a.dx) > 0.3 * Math.hypot(dx, dy) * Math.hypot(a.dx, a.dy))
  if (!b) return false
  const most = Math.ceil(Math.max(width, height) / LEAST / 2), steps: [number, number, number][] = []
  for (let i = -most; i <= most; i++) for (let j = -most; j <= most; j++) {
    const dx = i * a.dx + j * b.dx, dy = i * a.dy + j * b.dy
    if ((i || j) && Math.abs(dx) < width && Math.abs(dy) < height) steps.push([dx, dy, dx * dx + dy * dy])
  }
  steps.sort((one, two) => one[2] - two[2])
  const from = new Int32Array(size)
  let many = 0, others = 0
  for (let at = 0; at < size; at++) {
    if (!hole[at]) continue
    const y = (at / width) | 0, x = at - y * width
    // What lies nearest is most like it: a tone can grow lighter.
    const isThere = ([dx, dy]: [number, number, number]): boolean => x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height && isKnown(at + dy * width + dx) && far[at + dy * width + dx] > 1
    const found = steps.findIndex(isThere)
    if (found < 0) return false
    const [dx, dy] = steps[found], next = steps.find((step, number) => number > found && isThere(step))
    from[at] = at + dy * width + dx
    many++
    if (next && Math.abs(grey[from[at]] - grey[at + next[1] * width + next[0]]) > OTHER) others++
  }
  // Where two places disagree there is something else as well, like the edge of a shadow.
  if (others > many * 0.002) return false
  for (let at = 0; at < size; at++) if (hole[at]) for (let part = 0; part < 3; part++) data[at * 4 + part] = data[from[at] * 4 + part]
  return true
}

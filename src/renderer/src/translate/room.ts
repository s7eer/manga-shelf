import type { Rect } from './cutout'

/** The room the words of a line have, and the places in it where they can stand. */

/** Where the words of a line may stand: a part of the page, pixel by pixel. */
export interface Room {
  /** Its place on the page. */
  x: number
  y: number
  width: number
  height: number
  /** 1 where there is room. */
  free: Uint8Array
  /** Where the old lettering stood, in pixels of the room: the new one takes its place. */
  block: Rect
}

/** For every place of a list the least of the 1, 2, 4, 8... numbers from there on. With it the least of any stretch is found at once. */
function leastOf(list: Int32Array): Int32Array[] {
  const out = [list]
  for (let many = 1; many * 2 <= list.length; many *= 2) {
    const last = out[out.length - 1]
    out.push(new Int32Array(list.length - many * 2 + 1).map((_, at) => Math.min(last[at], last[at + many])))
  }
  return out
}

/** The least number from one place to another. */
export function leastIn(least: Int32Array[], from: number, to: number): number {
  const step = 31 - Math.clz32(to - from + 1)
  return Math.min(least[step][from], least[step][to - (1 << step) + 1])
}

/** One column of a room, and at every height how far it is from there to the left end of the room and to the right one. Both are 0 where it is not free. */
export interface Axis { x: number; left: Int32Array[]; right: Int32Array[] }

function axisAt({ free, width, height }: Room, middle: number): Axis {
  const x = Math.max(0, Math.min(width - 1, Math.round(middle))), left = new Int32Array(height), right = new Int32Array(height)
  for (let y = 0; y < height; y++) {
    const at = y * width + x
    if (!free[at]) continue
    let l = 0, r = 1
    while (l < x && free[at - l - 1]) l++
    while (x + r < width && free[at + r]) r++
    left[y] = l
    right[y] = r
  }
  return { x, left: leastOf(left), right: leastOf(right) }
}

/** A place for the middle of the words, and how far it is from the middle of the old lettering. */
export interface Spot { axis: Axis; y: number; away: number }

/** The old lettering's own place first, and around it those where the room is wider. */
export function spotsIn(room: Room): Spot[] {
  const { height, block: [l, t, r, b] } = room, y = (t + b) / 2, half = Math.max(r - l, b - t) / 2, middle = axisAt(room, (l + r) / 2)
  const spots: Spot[] = [{ axis: middle, y, away: 0 }]
  // The middle of the paper beside the old lettering, taken over all of its height, and that of its narrowest place.
  const [left] = middle.left, [right] = middle.right
  let sum = 0, count = 0, l0 = Infinity, r0 = Infinity
  for (let row = Math.max(0, Math.round(t)); row < Math.min(height, b); row++) if (right[row]) { sum += (right[row] - left[row]) / 2; count++; l0 = Math.min(l0, left[row]); r0 = Math.min(r0, right[row]) }
  const centre = count ? sum / count : 0, narrowest = count ? (r0 - l0) / 2 : 0
  for (const across of [0, centre / 2, centre, ...(Math.abs(narrowest - centre) > 1 ? [narrowest] : [])]) {
    const axis = across ? axisAt(room, middle.x + across) : middle, [free] = axis.right
    let top = Math.max(0, Math.min(height - 1, Math.round(y))), bottom = top
    while (top > 0 && free[top - 1]) top--
    while (bottom < height && free[bottom]) bottom++
    for (const down of [0, 0.35, 0.7, 1]) {
      const at = y + ((top + bottom) / 2 - y) * down
      if (across || down) spots.push({ axis, y: at, away: Math.hypot(axis.x - middle.x, at - y) / half })
    }
  }
  return spots.filter(({ away }) => away < 1.2)
}

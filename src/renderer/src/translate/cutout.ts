/** The part of a page around one line of lettering, as ink on paper, and what hangs together in it. Pure pixel work. */

export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** [left, top, right, bottom] in pixels. */
export type Rect = [number, number, number, number]
export type Colour = [number, number, number]

/** A pixel this far (in any channel) from the paper is ink. */
export const INK = 66

export interface Cutout {
  /** Where it lies on the page. */
  x: number
  y: number
  width: number
  height: number
  /** How far each pixel is from the colour of the paper, in the channel where it is furthest. */
  far: Uint8Array
}

const distance = (data: Uint8ClampedArray, at: number, colour: Colour): number =>
  Math.max(Math.abs(data[at] - colour[0]), Math.abs(data[at + 1] - colour[1]), Math.abs(data[at + 2] - colour[2]))

/** The most common colour in a rectangle, and how much of it is about that colour. `not`: colours that do not count, nor what is about them. */
export function background({ data, width }: Pixels, [l, t, r, b]: Rect, not: Colour[] = []): { colour: Colour; share: number } {
  // Eight steps of each channel. For every such colour: how many pixels, and the sums of their channels.
  const bins = new Float64Array(4 * 729)
  let most = 0
  for (let y = t; y < b; y++) for (let at = (y * width + l) * 4, end = (y * width + r) * 4; at < end; at += 4) {
    if (not.length && not.some((colour) => distance(data, at, colour) <= INK * 1.5)) continue
    const bin = (((data[at] + 16) >> 5) * 81 + ((data[at + 1] + 16) >> 5) * 9 + ((data[at + 2] + 16) >> 5)) * 4
    bins[bin]++; bins[bin + 1] += data[at]; bins[bin + 2] += data[at + 1]; bins[bin + 3] += data[at + 2]
    if (bins[bin] > bins[most]) most = bin
  }
  if (!bins[most]) return { colour: [255, 255, 255], share: 0 }
  const colour: Colour = [Math.round(bins[most + 1] / bins[most]), Math.round(bins[most + 2] / bins[most]), Math.round(bins[most + 3] / bins[most])]
  let near = 0
  for (let y = t; y < b; y++) for (let at = (y * width + l) * 4, end = (y * width + r) * 4; at < end; at += 4) if (distance(data, at, colour) <= INK) near++
  return { colour, share: near / ((r - l) * (b - t)) }
}

export function cutOut(page: Pixels, [l, t, r, b]: Rect, colour: Colour): Cutout {
  const x = Math.max(0, l), y = Math.max(0, t), width = Math.min(page.width, r) - x, height = Math.min(page.height, b) - y
  const far = new Uint8Array(width * height)
  for (let row = 0, at = 0; row < height; row++) for (let from = ((row + y) * page.width + x) * 4, end = from + width * 4; from < end; from += 4) far[at++] = distance(page.data, from, colour)
  return { x, y, width, height, far }
}

/** The same turned round: what is of this colour is the ink, and everything else the paper. */
export function cutOutLike(page: Pixels, place: Rect, colour: Colour): Cutout {
  const cut = cutOut(page, place, colour)
  for (let at = 0; at < cut.far.length; at++) cut.far[at] = Math.max(0, 255 - cut.far[at] * 2.2)
  return cut
}

/** Pixels that hang together: a stroke, a letter, an outline with the drawing behind it, or the paper between them. */
export interface Part {
  number: number
  ink: boolean
  /** How many pixels it has. */
  size: number
  left: number
  top: number
  right: number
  bottom: number
  /** Reaches the edge of the cutout. */
  open: boolean
  /** The number of the part it lies in, -1 at the upper edge. */
  around: number
  /** Where its pieces of rows stand in `rows`: at `from`, `from` + 2 and so on, before `to`. */
  from: number
  to: number
}

export interface Parts {
  /** The number of the part each pixel belongs to. */
  of: Int32Array
  /** Pieces of rows, each as its first pixel and the one after its last. */
  rows: Int32Array
  list: Part[]
}

/** Every part of a cutout. Ink hangs together across corners, paper does not: so a thin outline holds. */
export function partsOf(ink: Uint8Array, width: number, height: number): Parts {
  // The rows as pieces of ink and of paper. Pieces that touch in the row above are joined: `root` leads to the first piece of a part.
  let starts = new Int32Array(4096), root = new Int32Array(4096), count = 0
  const rowStart = new Int32Array(height + 1)
  const find = (one: number): number => { while (root[one] !== one) { root[one] = root[root[one]]; one = root[one] } return one }
  for (let y = 0; y < height; y++) {
    rowStart[y] = count
    const from = y * width, end = from + width
    for (let at = from; at < end;) {
      if (count === starts.length) { const more = new Int32Array(count * 2), roots = new Int32Array(count * 2); more.set(starts); roots.set(root); starts = more; root = roots }
      const kind = ink[at]
      starts[count] = at
      root[count] = count
      count++
      at++
      while (at < end && ink[at] === kind) at++
    }
    if (!y) continue
    let above = rowStart[y - 1]
    for (let piece = rowStart[y]; piece < count; piece++) {
      const kind = ink[starts[piece]], reach = kind ? 1 : 0, first = starts[piece] - width - reach, last = (piece + 1 < count ? starts[piece + 1] : end) - width - 1 + reach
      // Pieces of the row above that end before this one begins are done with.
      while (above + 1 < rowStart[y] && starts[above + 1] <= first) above++
      for (let other = above; other < rowStart[y] && starts[other] <= last; other++) {
        if (ink[starts[other]] !== kind) continue
        const a = find(other), c = find(piece)
        if (a < c) root[c] = a; else root[a] = c
      }
    }
  }
  rowStart[height] = count
  const list: Part[] = [], number = new Int32Array(count), of = new Int32Array(width * height), pieces = new Int32Array(count)
  for (let piece = 0; piece < count; piece++) {
    const first = find(piece), start = starts[piece], y = (start / width) | 0, end = piece + 1 < count ? starts[piece + 1] : width * height, left = start - y * width, right = end - y * width
    if (first === piece) {
      number[piece] = list.length
      list.push({ number: list.length, ink: ink[start] === 1, size: 0, left, top: y, right, bottom: y + 1, open: false, around: y ? of[start - width] : -1, from: 0, to: 0 })
    } else number[piece] = number[first]
    const part = list[number[piece]]
    of.fill(part.number, start, end)
    part.size += end - start
    pieces[part.number]++
    if (left < part.left) part.left = left
    if (right > part.right) part.right = right
    part.bottom = y + 1
    if (!left || right === width || !y || y === height - 1) part.open = true
  }
  let place = 0
  for (const part of list) { part.from = part.to = place; place += pieces[part.number] * 2 }
  const rows = new Int32Array(count * 2)
  for (let piece = 0; piece < count; piece++) {
    const part = list[number[piece]]
    rows[part.to] = starts[piece]
    rows[part.to + 1] = piece + 1 < count ? starts[piece + 1] : width * height
    part.to += 2
  }
  return { of, rows, list }
}

/** Sets every pixel of a part in a mask. */
export function mark({ rows }: Parts, part: Part, mask: Uint8Array, value = 1): void {
  for (let row = part.from; row < part.to; row += 2) mask.fill(value, rows[row], rows[row + 1])
}

/** A rectangle grown by `by` on all sides, as far as there is a picture. */
export const grown = ([l, t, r, b]: Rect, by: number, width: number, height: number): Rect => [Math.max(0, l - by), Math.max(0, t - by), Math.min(width, r + by), Math.min(height, b + by)]

/** A rectangle of a mask by itself. */
export function cropped(mask: Uint8Array, width: number, [l, t, r, b]: Rect): Uint8Array {
  const out = new Uint8Array((r - l) * (b - t))
  for (let y = t; y < b; y++) out.set(mask.subarray(y * width + l, y * width + r), (y - t) * (r - l))
  return out
}

/** How far each pixel is from the nearest one that is set, in steps to the side or across; 255 where that is more than 254. */
export function distances(set: Uint8Array, width: number, height: number): Uint8Array {
  const far = new Uint8Array(width * height)
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at++) {
    if (set[at]) continue
    let least = 254
    if (x && far[at - 1] < least) least = far[at - 1]
    if (y) {
      if (far[at - width] < least) least = far[at - width]
      if (x && far[at - width - 1] < least) least = far[at - width - 1]
      if (x < width - 1 && far[at - width + 1] < least) least = far[at - width + 1]
    }
    far[at] = least + 1
  }
  for (let y = height - 1, at = width * height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--, at--) {
    let least = far[at]
    if (!least) continue
    least--
    if (x < width - 1 && far[at + 1] < least) least = far[at + 1]
    if (y < height - 1) {
      if (far[at + width] < least) least = far[at + width]
      if (x && far[at + width - 1] < least) least = far[at + width - 1]
      if (x < width - 1 && far[at + width + 1] < least) least = far[at + width + 1]
    }
    far[at] = least + 1
  }
  return far
}

/** The same as the crow flies, in pixels. */
export function straightDistances(set: Uint8Array, width: number, height: number): Float32Array {
  const far = new Float32Array(width * height), ACROSS = 1.36, STEP = 0.96
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at++) {
    if (set[at]) continue
    let least = x ? far[at - 1] + STEP : 1e6
    if (y) {
      least = Math.min(least, far[at - width] + STEP)
      if (x) least = Math.min(least, far[at - width - 1] + ACROSS)
      if (x < width - 1) least = Math.min(least, far[at - width + 1] + ACROSS)
    }
    far[at] = least
  }
  for (let y = height - 1, at = width * height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--, at--) {
    let least = far[at]
    if (!least) continue
    if (x < width - 1) least = Math.min(least, far[at + 1] + STEP)
    if (y < height - 1) {
      least = Math.min(least, far[at + width] + STEP)
      if (x) least = Math.min(least, far[at + width - 1] + ACROSS)
      if (x < width - 1) least = Math.min(least, far[at + width + 1] + ACROSS)
    }
    far[at] = least
  }
  return far
}

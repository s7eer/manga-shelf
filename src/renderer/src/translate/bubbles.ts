import type { TranslatedLine } from '../../../shared/translate'

/**
 * Making room for the translation: the original lettering inside each box is
 * painted over with its own background, letter by letter, so the bubble's
 * outline and the art around it stay. Pure pixel work on one page image.
 */

export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

type Rect = [number, number, number, number]
type Colour = [number, number, number]

export interface Placement {
  /** Where the text may go, in page pixels. */
  rect: Rect
  text: string
  /** Light lettering on a dark background. */
  light: boolean
  /** Text drawn over art, with no even background: it gets a plate of its own. */
  plate: boolean
}

/** A pixel this far (in any channel) from the background is lettering. */
const INK = 66
/** A share of the box this even counts as a plain background. */
const EVEN = 0.5

/** The most common colour in a rectangle, and how much of it is about that colour. */
export function background({ data, width }: Pixels, [l, t, r, b]: Rect): { colour: Colour; share: number } {
  const bins = new Map<number, number[]>()
  let total = 0
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
    const at = (y * width + x) * 4
    const key = ((data[at] + 16) >> 5) << 8 | ((data[at + 1] + 16) >> 5) << 4 | ((data[at + 2] + 16) >> 5)
    const bin = bins.get(key) ?? [0, 0, 0, 0]
    bin[0]++; bin[1] += data[at]; bin[2] += data[at + 1]; bin[3] += data[at + 2]
    bins.set(key, bin)
    total++
  }
  const top = [...bins.values()].sort((a, c) => c[0] - a[0])[0] ?? [1, 255, 255, 255]
  const colour: Colour = [Math.round(top[1] / top[0]), Math.round(top[2] / top[0]), Math.round(top[3] / top[0])]
  let near = 0
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (!isInk(data, (y * width + x) * 4, colour)) near++
  return { colour, share: total ? near / total : 0 }
}

const isInk = (data: Uint8ClampedArray, at: number, [r, g, b]: Colour): boolean =>
  Math.max(Math.abs(data[at] - r), Math.abs(data[at + 1] - g), Math.abs(data[at + 2] - b)) > INK

/**
 * Paint over the lettering of one box, in place. Joined strokes that mostly lie
 * inside the box go; anything that reaches the edge of the wider window (the
 * outline of the bubble, the art) stays.
 */
export function eraseLettering(page: Pixels, box: Rect, colour: Colour, onPixel: (at: number) => void): void {
  const { data, width, height } = page
  const [l, t, r, b] = box
  const around = 16 + Math.round(0.3 * Math.min(r - l, b - t))
  const x0 = Math.max(0, l - around), y0 = Math.max(0, t - around)
  const w = Math.min(width, r + around) - x0, h = Math.min(height, b + around) - y0
  const seen = new Uint8Array(w * h)
  const stack: number[] = []
  const paint = (x: number, y: number): void => {
    const at = (y * width + x) * 4
    data[at] = colour[0]; data[at + 1] = colour[1]; data[at + 2] = colour[2]
    onPixel(y * width + x)
  }
  const ink = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (isInk(data, ((y + y0) * width + x + x0) * 4, colour)) ink[y * w + x] = 1

  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || seen[start]) continue
    const stroke: number[] = []
    let inside = 0
    let reachesEdge = false
    seen[start] = 1
    stack.push(start)
    while (stack.length) {
      const at = stack.pop()!
      const x = at % w, y = (at - x) / w
      stroke.push(at)
      if (x + x0 >= l && x + x0 < r && y + y0 >= t && y + y0 < b) inside++
      if ((x === 0 && x0 > 0) || (y === 0 && y0 > 0) || (x === w - 1 && x0 + w < width) || (y === h - 1 && y0 + h < height)) reachesEdge = true
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
        const next = ny * w + nx
        if (ink[next] && !seen[next]) { seen[next] = 1; stack.push(next) }
      }
    }
    if (reachesEdge || inside < stroke.length * 0.45) continue
    // Two pixels wider than the stroke, to take its soft edge along.
    for (const at of stroke) {
      const x = at % w + x0, y = (at - at % w) / w + y0
      for (let py = Math.max(0, y - 2); py <= Math.min(height - 1, y + 2); py++) for (let px = Math.max(0, x - 2); px <= Math.min(width - 1, x + 2); px++) paint(px, py)
    }
  }
}

/**
 * Letters that touch the bubble's outline are joined to it and were left alone.
 * What is still there inside the lettering's own box is painted over as it is.
 */
export function eraseLeftovers({ data, width }: Pixels, [l, t, r, b]: Rect, colour: Colour, onPixel: (at: number) => void): void {
  const left: number[] = []
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (isInk(data, (y * width + x) * 4, colour)) left.push(y * width + x)
  if (left.length < (r - l) * (b - t) * 0.03) return
  for (const at of left) for (const near of [at, at - 1, at + 1, at - width, at + width]) {
    if (near < 0 || near * 4 >= data.length) continue
    data[near * 4] = colour[0]; data[near * 4 + 1] = colour[1]; data[near * 4 + 2] = colour[2]
    onPixel(near)
  }
}

/** The largest even rectangle around a cleaned box, without running into its neighbours. */
export function roomFor(page: Pixels, box: Rect, colour: Colour, others: Rect[]): Rect {
  const { data, width, height } = page
  const inkIn = (x0: number, y0: number, x1: number, y1: number): number => {
    let bad = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (isInk(data, (y * width + x) * 4, colour)) bad++
    return bad / ((x1 - x0) * (y1 - y0))
  }
  const even = (x0: number, y0: number, x1: number, y1: number): boolean => inkIn(x0, y0, x1, y1) <= 0.015
  const free = (rect: Rect): boolean => others.every((o) => rect[2] <= o[0] - 6 || rect[0] >= o[2] + 6 || rect[3] <= o[1] - 6 || rect[1] >= o[3] + 6)
  const [bl, bt, br, bb] = box
  const w = br - bl, h = bb - bt
  let [l, t, r, b] = box
  // Shrink off anything left at the sides (a bubble's outline or spikes), but not by much: the lettering
  // fitted here. The worst side goes first: an outline down one side also puts ink in every row.
  for (;;) {
    const sides = [
      r - l > w * 0.8 ? inkIn(l, t, l + 1, b) : 0, r - l > w * 0.8 ? inkIn(r - 1, t, r, b) : 0,
      b - t > h * 0.8 ? inkIn(l, t, r, t + 1) : 0, b - t > h * 0.8 ? inkIn(l, b - 1, r, b) : 0
    ]
    const worst = Math.max(...sides)
    if (worst <= 0.015) break
    const side = sides.indexOf(worst)
    if (side === 0) l++
    else if (side === 1) r--
    else if (side === 2) t++
    else b--
  }
  const go = [true, true, true, true]
  while (go.some(Boolean)) {
    if (go[0]) { go[0] = l > 2 && bl - l < w * 0.9 + 30 && even(l - 2, t, l, b) && free([l - 2, t, r, b]); if (go[0]) l -= 2 }
    if (go[1]) { go[1] = r < width - 2 && r - br < w * 0.9 + 30 && even(r, t, r + 2, b) && free([l, t, r + 2, b]); if (go[1]) r += 2 }
    if (go[2]) { go[2] = t > 2 && bt - t < h * 0.4 + 14 && even(l, t - 2, r, t) && free([l, t - 2, r, b]); if (go[2]) t -= 2 }
    if (go[3]) { go[3] = b < height - 2 && b - bb < h * 0.4 + 14 && even(l, b, r, b + 2) && free([l, t, r, b + 2]); if (go[3]) b += 2 }
  }
  return [l + 3, t + 2, r - 3, b - 2]
}

/** Clean a page image in place and say where each line goes. `onPixel` reports every pixel painted over. */
export function preparePage(page: Pixels, lines: TranslatedLine[], onPixel: (at: number, line: number) => void): Placement[] {
  const boxes = lines.map(({ box }): Rect => [
    Math.max(0, Math.floor(box[0] * page.width) - 3), Math.max(0, Math.floor(box[1] * page.height) - 3),
    Math.min(page.width, Math.ceil(box[2] * page.width) + 4), Math.min(page.height, Math.ceil(box[3] * page.height) + 4)
  ])
  const grounds = boxes.map((box) => background(page, box))
  boxes.forEach((box, index) => {
    const { colour, share } = grounds[index]
    if (share <= EVEN) return
    const painted = (at: number): void => onPixel(at, index)
    eraseLettering(page, box, colour, painted)
    const inner: Rect = [box[0] + 3, box[1] + 3, box[2] - 4, box[3] - 4]
    eraseLeftovers(page, inner, colour, painted)
  })
  return boxes.map((box, index) => {
    const { colour, share } = grounds[index]
    if (share <= EVEN) return { rect: box, text: lines[index].text, light: false, plate: true }
    const light = colour[0] * 0.3 + colour[1] * 0.59 + colour[2] * 0.11 < 120
    return { rect: roomFor(page, box, colour, boxes.filter((_, other) => other !== index)), text: lines[index].text, light, plate: false }
  })
}

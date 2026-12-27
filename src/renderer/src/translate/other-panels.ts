import type { Pixels } from './cutout'

/** A frame is black or white from end to end beside the hole, up to a few soft or dirty pixels, and what stands before it is not. */
const DARK = 70
const LIGHT = 205
const WHOLE = 0.93
const BEFORE = 6

/**
 * Marks what lies beyond the frame of the panel that the hole is in: another drawing, with other tones, from which nothing is taken. Frames that lean are not
 * looked for.
 */
export function banOtherPanels({ data, width, height }: Pixels, hole: Uint8Array, banned: Uint8Array): void {
  let l = width, t = height, r = 0, b = 0
  for (let at = 0; at < hole.length; at++) if (hole[at]) { const y = (at / width) | 0, x = at - y * width; l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1) }
  /** How much of a row or a column beside the hole is dark, and how much is light. In the hole nothing is known; where most of it lies in there, it says nothing. */
  const shares = (first: number, step: number, count: number): [number, number] => {
    let dark = 0, light = 0, all = 0
    for (let one = 0, at = first; one < count; one++, at += step) {
      if (hole[at]) continue
      const value = data[at * 4 + 1]
      all++
      if (value < DARK) dark++; else if (value > LIGHT) light++
    }
    return all < count * 0.4 ? [1, 1] : [dark / all, light / all]
  }
  const isFrame = ([dark, light]: [number, number], [darkBefore, lightBefore]: [number, number]): boolean => (dark > WHOLE && darkBefore < WHOLE - 0.2) || (light > WHOLE && lightBefore < WHOLE - 0.2)
  const column = (x: number): [number, number] => shares(t * width + x, width, b - t), row = (y: number): [number, number] => shares(y * width + l, 1, r - l)
  let left = -1, right = width, top = -1, bottom = height
  for (let x = l - 1; x >= 0 && left < 0; x--) if (x + BEFORE < width && isFrame(column(x), column(x + BEFORE))) left = x
  for (let x = r; x < width && right === width; x++) if (x >= BEFORE && isFrame(column(x), column(x - BEFORE))) right = x
  for (let y = t - 1; y >= 0 && top < 0; y--) if (y + BEFORE < height && isFrame(row(y), row(y + BEFORE))) top = y
  for (let y = b; y < height && bottom === height; y++) if (y >= BEFORE && isFrame(row(y), row(y - BEFORE))) bottom = y
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at++) if (x < left || x > right || y < top || y > bottom) banned[at] = 1
}

import type { TranslatedLine } from '../src/shared/translate'
import type { Colour, Pixels, Rect } from '../src/renderer/src/translate/cutout'

/** A page drawn from plain shapes, with words in letters of small squares. What it looks like without the words is known. */

export const WHITE: Colour = [255, 255, 255]
export const BLACK: Colour = [0, 0, 0]

const GLYPHS: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#', '#', '#', '#', '#', '#', '#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '!': ['#', '#', '#', '#', '#', '.', '#'],
  '.': ['.', '.', '.', '.', '.', '.', '#'],
  ' ': ['..', '..', '..', '..', '..', '..', '..']
}

export interface Lettered {
  /** The side of a square: a letter is seven of them tall. */
  dot?: number
  /** The height of a letter in pixels, for sizes that are no multiple of seven. */
  height?: number
  ink?: Colour
  /** Round the letters, as over a drawing. */
  rim?: Colour
}

export class DrawnPage implements Pixels {
  readonly data: Uint8ClampedArray
  constructor(readonly width = 600, readonly height = 800, ground: Colour = WHITE) {
    this.data = new Uint8ClampedArray(width * height * 4).fill(255)
    if (ground[0] !== 255 || ground[1] !== 255 || ground[2] !== 255) this.paint([0, 0, width, height], () => ground)
  }

  /** Every pixel of a part of the page. `colour` gives null where it stays as it is. */
  paint([l, t, r, b]: Rect, colour: (x: number, y: number) => Colour | null): this {
    for (let y = Math.max(0, t); y < Math.min(this.height, b); y++) for (let x = Math.max(0, l); x < Math.min(this.width, r); x++) {
      const now = colour(x, y)
      if (now) this.data.set(now, (y * this.width + x) * 4)
    }
    return this
  }

  /** A round bubble with its outline. */
  bubble([l, t, r, b]: Rect, paper: Colour = WHITE, ink: Colour = BLACK, line = 2): this {
    const x0 = (l + r) / 2, y0 = (t + b) / 2, inside = (x: number, y: number, less: number): boolean => ((x + 0.5 - x0) / ((r - l) / 2 - less)) ** 2 + ((y + 0.5 - y0) / ((b - t) / 2 - less)) ** 2 <= 1
    return this.paint([l, t, r, b], (x, y) => (inside(x, y, line) ? paper : inside(x, y, 0) ? ink : null))
  }

  /** Slanting strokes, two pixels of ink and `gap` of paper. */
  hatching(place: Rect, gap = 3, ink: Colour = BLACK, paper: Colour = WHITE): this {
    return this.paint(place, (x, y) => ((x + (y >> 2)) % (gap + 2) < 2 ? ink : paper))
  }

  /** Writes rows of words around a middle and gives back the box they fill. */
  words(rows: string[], x: number, y: number, { dot = 2, height, ink = BLACK, rim }: Lettered = {}): Rect {
    const scale = height === undefined ? dot : height / 7
    const squares: Rect[] = [], line = 10 * scale, box: Rect = [Infinity, Infinity, 0, 0]
    rows.forEach((row, number) => {
      const wide = [...row].reduce((sum, letter) => sum + (GLYPHS[letter][0].length + 1) * scale, -scale)
      let left = Math.round(x - wide / 2)
      const top = Math.round(y + (number - rows.length / 2) * line + scale * 1.5)
      for (const letter of row) {
        GLYPHS[letter].forEach((cells, down) => [...cells].forEach((cell, across) => {
          if (cell !== '#') return
          const l = Math.round(left + across * scale), r = Math.max(l + 1, Math.round(left + (across + 1) * scale))
          const t = Math.round(top + down * scale), b = Math.max(t + 1, Math.round(top + (down + 1) * scale))
          squares.push([l, t, r, b])
        }))
        left += (GLYPHS[letter][0].length + 1) * scale
      }
    })
    for (const [l, t, r, b] of squares) { box[0] = Math.min(box[0], l); box[1] = Math.min(box[1], t); box[2] = Math.max(box[2], r); box[3] = Math.max(box[3], b) }
    if (rim) for (const [l, t, r, b] of squares) this.paint([l - 3, t - 3, r + 3, b + 3], () => rim)
    for (const [l, t, r, b] of squares) this.paint([l, t, r, b], () => ink)
    return box
  }

  /** What a translator gives for these words. */
  line(text: string, [l, t, r, b]: Rect): TranslatedLine {
    return { text, box: [l / this.width, t / this.height, r / this.width, b / this.height] }
  }

  copy(): DrawnPage {
    const page = new DrawnPage(this.width, this.height)
    page.data.set(this.data)
    return page
  }

  at = (x: number, y: number): Colour => [...this.data.slice((y * this.width + x) * 4, (y * this.width + x) * 4 + 3)] as Colour

  /** How many pixels of a part look otherwise than on another page. */
  unlike({ data }: DrawnPage, [l, t, r, b]: Rect = [0, 0, this.width, this.height]): number {
    let count = 0
    for (let y = t; y < b; y++) for (let at = (y * this.width + l) * 4, end = (y * this.width + r) * 4; at < end; at += 4) {
      if (Math.abs(this.data[at] - data[at]) > 8 || Math.abs(this.data[at + 1] - data[at + 1]) > 8 || Math.abs(this.data[at + 2] - data[at + 2]) > 8) count++
    }
    return count
  }
}

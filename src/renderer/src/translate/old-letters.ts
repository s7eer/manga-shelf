import { background, cutOut, cutOutLike, type Colour, type Cutout, type Pixels, type Rect } from './cutout'
import { LetterFinder } from './letter-finder'

/**
 * Which ink of a page is the old lettering of a line. The box of the translator is only a hint: it can be a few letters too narrow, and it can
 * reach over the outline of the bubble. A letter is ink with paper all around it, about as tall as the others.
 */

export interface OldLetters {
  cut: Cutout
  /** The colour of the paper they stand on. */
  colour: Colour
  /** 1 on every pixel of an old letter, with whatever it goes round. */
  mask: Uint8Array
  /** 1 on the ink that stays: the outline, the drawing, the letters of other lines. */
  stays: Uint8Array
  /** 1 on the paper they stand on, also where they stood. */
  paper: Uint8Array
  /** 1 on the outline and on the drawing beyond it: ink that is larger than any letter. */
  beyond: Uint8Array
  /** How tall a capital is, 0 when no letter was found. */
  tall: number
  /** The rectangle they fill, in pixels of the cutout; the box of the translator when none was found. */
  block: Rect
  /** Each stroke or letter by itself. */
  list: Rect[]
  /** They stand on a drawing, not in a bubble. */
  overDrawing: boolean
  /** And that without a rim: at most they glow or throw a shadow. */
  isBare: boolean
}

const WHITE: Colour = [255, 255, 255]
const BLACK: Colour = [0, 0, 0]

/** `box` and `others` in pixels of the page. */
export function findLetters(page: Pixels, box: Rect, others: Rect[], unit: number): OldLetters {
  const pad = Math.round(Math.max(60 * unit, Math.min(160 * unit, 0.6 * Math.max(box[2] - box[0], box[3] - box[1]))))
  const found = lookAround(page, box, others, unit, pad)
  // Letters stand beside the box, up to the edge of what was looked at: there can be more of them.
  return (found.isAtEdge() ? lookAround(page, box, others, unit, pad * 3) : found).finish()
}

/** Nobody knows where they are: the page stays as it is, and the words are written over it. */
export function noLetters(page: Pixels, box: Rect): OldLetters {
  const cut = cutOut(page, box, WHITE), none = new Uint8Array(cut.far.length)
  return { cut, colour: WHITE, mask: none, stays: none, paper: none, beyond: none, tall: 0, block: [0, 0, cut.width, cut.height], list: [], overDrawing: true, isBare: false }
}

/** The paper is the colour that has the most letters on it: large black ones cover more than half of their box. */
function lookAround(page: Pixels, box: Rect, others: Rect[], unit: number, pad: number): LetterFinder {
  const around: Rect = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], x = Math.max(0, around[0]), y = Math.max(0, around[1])
  const here = ([l, t, r, b]: Rect): Rect => [l - x, t - y, r - x, b - y]
  const look = (colour: Colour): LetterFinder => new LetterFinder(page, cutOut(page, around, colour), colour, here(box), others.map(here), unit)
  const { colour, share } = background(page, box), tried = [colour], found = [look(colour)]
  const isEnough = (): boolean => (found.length === 1 ? share > 0.7 && found[0].letters.length > 0 : Math.max(...found.map((one) => one.filled)) > 0.35)
  while (found.length < 3 && !isEnough()) {
    const next = background(page, box, tried)
    if (!next.share) break
    tried.push(next.colour)
    found.push(look(next.colour))
  }
  const fullest = found.reduce((one, other) => (other.filled > one.filled * 1.2 ? other : one))
  // What was taken for letters can have letters on it: the rims of words on a dark drawing, or a small bubble there. Then those are the letters.
  const best = found.find((one) => one.letters.length >= 3 && one.filled > fullest.filled * 0.3 && fullest.holds(one)) ?? fullest
  const surface = best.surface(), inside = surface && look(surface)
  if (inside?.letters.length) return inside
  if (share > 0.6 || best.isEnclosed()) return best
  // On a drawing of many colours only some of the letters stand on the most common one. White or black letters are found by their own colour, too.
  const bare = [WHITE, BLACK].map((ink) => new LetterFinder(page, cutOutLike(page, around, ink), ink === WHITE ? BLACK : WHITE, here(box), others.map(here), unit, true))
  return bare.find((one) => one.isText() && one.letters.length > best.letters.length * 1.15 && (one.filled > best.filled * 1.15 || best.tall > one.tall * 1.6)) ?? best
}

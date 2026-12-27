import { INK, background, cutOut, cutOutLike, grown, type Colour, type Cutout, type Pixels, type Rect } from './cutout'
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
  /** Some of them were one with the outline or the drawing. */
  isStuck: boolean
  /** Some of the old ones stay on the page, because they could not be told from the drawing or the outline. */
  isPartial: boolean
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
  return { cut, colour: WHITE, mask: none, stays: none, paper: none, beyond: none, tall: 0, block: [0, 0, cut.width, cut.height], list: [], overDrawing: true, isBare: false, isStuck: false, isPartial: false }
}

/** A colour with less of the box than this is the soft edge of something, and no paper. */
const RARE = 0.06
/** The paper goes on beyond its letters: a colour of which there is less than `SELDOM` round the box is none, where another one fills more than `MOSTLY`. */
const SELDOM = 0.1
const MOSTLY = 0.6

/** How much of what lies right round a box is about of this colour. */
function shareRound(page: Pixels, box: Rect, colour: Colour, unit: number): number {
  const cut = cutOut(page, grown(box, Math.round(10 * unit), page.width, page.height), colour)
  let all = 0, near = 0
  for (let at = 0; at < cut.far.length; at++) {
    const x = at % cut.width + cut.x, y = ((at / cut.width) | 0) + cut.y
    if (x >= box[0] && x < box[2] && y >= box[1] && y < box[3]) continue
    all++
    if (cut.far[at] <= INK) near++
  }
  return near / Math.max(1, all)
}

/** The paper is the colour that has the most letters on it: large black ones cover more than half of their box. */
function lookAround(page: Pixels, box: Rect, others: Rect[], unit: number, pad: number): LetterFinder {
  const around: Rect = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], x = Math.max(0, around[0]), y = Math.max(0, around[1])
  const here = ([l, t, r, b]: Rect): Rect => [l - x, t - y, r - x, b - y]
  const look = (colour: Colour): LetterFinder => new LetterFinder(page, cutOut(page, around, colour), colour, here(box), others.map(here), unit)
  const { colour, share } = background(page, box), tried = [colour], found = [look(colour)]
  // On black there can be more black, with a white rim round it: those are the letters then.
  const isEnough = (): boolean => (found.length === 1 ? found[0].letters.length > 0 && (share > 0.7 || (share > 0.6 && colour[1] > 128 && found[0].filled > 0.25)) : Math.max(...found.map((one) => one.filled)) > 0.35)
  while (found.length < 3 && !isEnough()) {
    const next = background(page, box, tried)
    if (next.share < RARE) break
    tried.push(next.colour)
    found.push(look(next.colour))
  }
  const fullest = found.reduce((one, other) => (other.filled > one.filled * 1.2 ? other : one))
  // Letters that a frame cuts off all hang on it, so hardly any is found, and what they stand on is seen only round their box.
  if (found.length > 1 && fullest.filled < 0.05) {
    const shares = found.map((one) => shareRound(page, box, one.colour, unit)), most = Math.max(...shares)
    if (shares[found.indexOf(fullest)] < SELDOM && most > MOSTLY) return found[shares.indexOf(most)]
  }
  if ((fullest.filled < 0.15 || fullest.letters.length < 3) && found[0].takeHollow()) return found[0]
  // What was taken for letters can have letters on it: the rims of words on a dark drawing, or a small bubble there. Then those are the letters.
  const best = found.find((one) => one.letters.length >= 3 && (one.filled > fullest.filled * 0.3 || fullest.tall > (box[3] - box[1]) * 1.5) && fullest.holds(one)) ?? fullest
  const surface = best.surface(), inside = surface && look(surface)
  if (inside?.letters.length) return inside
  if (share > 0.6 || best.isEnclosed()) return best
  // On a drawing of many colours only some of the letters stand on the most common one. White or black letters are found by their own colour, too.
  const bare = [WHITE, BLACK].map((ink) => new LetterFinder(page, cutOutLike(page, around, ink), ink === WHITE ? BLACK : WHITE, here(box), others.map(here), unit, true))
  return bare.find((one) => one.isText() && one.letters.length > best.letters.length * 1.15 && (one.filled > best.filled * 1.15 || best.tall > one.tall * 1.6)) ?? best
}

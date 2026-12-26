/**
 * How a picture is set on Home, so that the faces in it can be seen: on which side of a tile its number stands, how close
 * the picture comes, and where it lies behind the open book. A guess is never sure (see faces.ts), so what counts is how
 * much is likely to be seen of all places that may be a face. Pure, no React.
 */
import { clamp, type Size } from './day-page'
import type { Face } from './faces'

/** Half a face with its hair, in hundredths of the key art: for a place that was set by eye. */
const FACE = 7.5
/** The slope of the app's one angle. */
export const LEAN = 0.169

/** What has to be known of a picture to set something on it: its shape, the place to look at, and all places where a face may be. `part`: see Look. */
export interface Seen { x: number; y?: number; ratio: number; part?: number; faces?: readonly Face[] }
/** `flip`: the picture first and the number after it. `zoom`: how close the picture comes. `x`, `y`: what of it stands in the middle of its free part. */
export interface Side { zoom: number; flip: boolean; x: number; y: number }

export const facesOf = ({ x, y = 45, faces }: Seen): readonly Face[] => (faces?.length ? faces : [{ x, y, half: FACE, sure: 1 }])
/** Places to look at: each face, and the middle between two. */
export const aimsOf = (faces: readonly Face[]): { x: number; y: number }[] =>
  faces.flatMap((one, i) => [one, ...faces.slice(i + 1).map((other) => ({ x: (one.x + other.x) / 2, y: (one.y + other.y) / 2 }))])
/**
 * How much of a face can be seen along one line. The picture lies from `start` for `long`, the face `reach` to both sides of
 * `at` in it, and what is free goes from `from` to `to`. What the picture itself cuts off is not missed, and a face that is
 * longer than the free part is content with filling it.
 */
export function partOf(start: number, long: number, at: number, reach: number, from: number, to: number): number {
  const half = Math.min(reach, (to - from) / 2), middle = start + at * long
  const low = Math.max(start, middle - half), high = Math.min(start + long, middle + half)
  return clamp(0, (Math.min(to, high) - Math.max(from, low)) / Math.max(1e-6, high - low), 1)
}
/** How much of the faces in a picture can be seen in its place, by how much is believed of each. All lengths in one unit. */
function seenOf(seen: Seen, faces: readonly Face[], { left, top, full, tall }: { left: number; top: number; full: number; tall: number }, from: number, to: number, high: number): number {
  // A guess asks for room beside the face as well. A place that was set by eye has it already.
  const room = seen.faces ? 0.25 : 0
  let all = 0
  for (const { x, y, half, sure } of faces) {
    const reach = half / 100 * full
    const part = partOf(left, full, x / 100, reach, from, to) * partOf(top, tall, y / 100, reach, 0, high)
    // Half a face is less than half as good.
    all += sure * ((1 - room) * (part > 0.99 ? 1 : 0.8 * part * part) + (room && room * partOf(left, full, x / 100, reach * 2, from, to)))
  }
  return all
}

/** Where a picture lies in its tile, as styles/home.css draws it: `full` wide and `tall`, the place `side` aims at in the middle of what is free. */
export function pictureIn(ratio: number, { zoom, flip, x, y }: Side, wide: number, high: number, black: number): { left: number; top: number; full: number; tall: number } {
  const full = Math.max(wide, high * ratio) * zoom, tall = full / ratio, lean = high * LEAN / 2
  const middle = flip ? (wide - black - lean) / 2 : (black + lean + wide) / 2
  return { left: clamp(wide - full, middle - x / 100 * full, 0), top: clamp(high - tall, high / 2 - y / 100 * tall, 0), full, tall }
}

/** What it costs to bring a picture closer: twice as close is worth this much of a face. */
const DEAR = 0.35
interface Way { side: Side; worth: number }
/**
 * The best a tile can do with its number on the left, and on the right: how close the picture comes, and what of it stands
 * in the middle, so that the black covers as little as possible of what may be a face. All in widths of the place.
 */
function waysOf(seen: Seen, wide: number, high: number, black: number): { left: Way; right: Way } {
  const faces = facesOf(seen), lean = high * LEAN
  const best = (flip: boolean): Way => {
    const [from, to] = flip ? [0, wide - black - lean] : [black + lean, wide]
    let found: Way | null = null
    // Closer than 1.65 times a picture is not brought only for this.
    for (let step = 0; step < 14; step++) {
      const zoom = 1 + step * 0.05
      for (const { x, y } of aimsOf(faces)) {
        const side = { zoom, flip, x, y }
        const worth = seenOf(seen, faces, pictureIn(seen.ratio, side, wide, high, black), from, to, high) - DEAR * (zoom - 1)
        if (!found || worth > found.worth + 0.001) found = { side, worth }
      }
    }
    return found!
  }
  return { left: best(false), right: best(true) }
}
const alone = ({ left, right }: { left: Way; right: Way }, x: number): Way =>
  (Math.abs(left.worth - right.worth) < 0.001 ? x < 45 : right.worth > left.worth) ? right : left

/** Which side the number stands on when nothing stands beside it: where the picture can stay as it is, and away from the faces. `flip` = it has to be this one. */
export function sideOf(seen: Seen, wide: number, high: number, black: number, flip?: boolean): Side {
  const ways = waysOf(seen, wide, high, black)
  return (flip === undefined ? alone(ways, seen.x) : flip ? ways.right : ways.left).side
}

interface InRow { seen: Seen; size: Size; black: number }
/**
 * The sides of books that stand beside one another, from left to right. Two numbers that touch are read as one: 848 and
 * 73 were "84,873". So from some book on all show their picture first, and none before it: where that is, the least is
 * lost of what may be a face. One without a number (`black` 0) parts the row like a picture.
 */
export function sidesOf(...row: InRow[]): Side[] {
  const books = row.map(({ seen, size, black }) => { const ways = waysOf(seen, size.wide, size.high, black); return { ways, own: alone(ways, seen.x) } })
  const plain = row.findIndex(({ black }) => !black)
  if (plain >= 0) return [...sidesOf(...row.slice(0, plain)), books[plain].own.side, ...sidesOf(...row.slice(plain + 1))]
  const wayOf = ({ ways }: { ways: { left: Way; right: Way } }, flip: boolean): Way => (flip ? ways.right : ways.left)
  let best = { loss: Infinity, from: 0 }
  // Where two ways lose as little, the book on the right turns.
  for (let from = 0; from <= books.length; from++) {
    const loss = books.reduce((all, book, at) => { const way = wayOf(book, at >= from); return all + (way === book.own ? 0 : book.own.worth - way.worth + 0.002) }, 0)
    if (loss < best.loss - 0.0001) best = { loss, from }
  }
  return books.map((book, at) => wayOf(book, at >= best.from).side)
}

/** The book in front begins here, in the width of the page. */
const BOOK_LEFT = 0.625
/** Closer than this the picture behind the book is not brought. */
const CLOSEST = 1.5
/**
 * The picture behind the open book: how wide it is drawn and where its left edge and its top lie, in px. A face stands in
 * the gap between the name, which ends at `edge`, and the book.
 */
export function behindBook(seen: Seen & { eye?: number }, isCover: boolean, edge: number, page: number, high: number): { left: number; top: number; wide: number } {
  const book = page * BOOK_LEFT, middle = (edge + page * 0.02 + book) / 2, lean = high * LEAN / 2
  // An upright picture is only as wide as the part that shows; a wide one lies under the whole page.
  const least = isCover ? (page - edge) * 1.04 : Math.max(page, high * seen.ratio) * 1.002, most = isCover ? least * CLOSEST : page * CLOSEST
  const faces = facesOf(seen)
  let found: { left: number; top: number; wide: number; worth: number } | null = null
  for (const { x, y } of aimsOf(faces)) {
    const aim = (!seen.faces && book - edge < high * seen.ratio * 0.24 ? seen.eye ?? x : x) / 100
    const wide = clamp(least, (page - middle) / (1 - aim), most), tall = wide / seen.ratio
    const left = clamp(page - wide, middle - aim * wide, edge), top = clamp(high - tall, high * 0.46 - y / 100 * tall, 0)
    const worth = seenOf(seen, faces, { left, top, full: wide, tall }, edge + lean, book, high)
    if (!found || worth > found.worth + 0.001) found = { left, top, wide, worth }
  }
  return found!
}

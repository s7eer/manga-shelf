/** How the work that was found is set: its name as large as the window allows, and its picture with a face in the gap before the closed book. Pure, no React; lengths in px. */
import { clamp, inkOf, isPlain, setName, type SetName } from '../home/day-page'
import { aimsOf, facesOf, LEAN, partOf, type Seen } from '../home/framing'
import type { Room } from '../strips/strip-rows'

/** The share of the page that is picture, and the space before it: --s6 in styles/system.css. In a narrow window it only stands beside what is under the name, with --s4 before it. */
const PICTURE = 0.465, APART = 32, BESIDE = 0.38, CLOSE = 16
/** What of the picture is free behind the book, and in a page less wide than that; and how much higher the book is than the picture. */
const BEHIND = 0.07, LITTLE = 0.04, ROOMY = 1113, BOOK_HIGH = 1.04
/** On a page less wide than this the name has all of it. */
export const NARROW = 826
/** The shape of a cover while nobody has seen it. */
const BOOK = 0.7
/** Arabic letters are measured in a thinner cut than they are set in. */
const BOLDER = 0.94
/** The story, the facts and the buttons under the name, with the space between them and before them (styles/found.css). */
const UNDER_NAME = 205

/**
 * The same number of lines, as even as they can be: a break behind a colon or before a dash comes first, and no line ends with a
 * short word like "of". None gets wider than the widest was.
 */
export function evenLines(lines: readonly string[]): string[] {
  if (lines.length < 2) return [...lines]
  const words = lines.join(' ').split(' '), most = Math.max(...lines.map(inkOf)) * 1.001
  let best: { lines: string[]; cost: number } | null = null
  const cut = (from: number, done: string[], cost: number): void => {
    const last = done.length === lines.length - 1
    for (let to = last ? words.length : from + 1; to <= words.length - (last ? 0 : lines.length - 1 - done.length); to++) {
      const line = words.slice(from, to).join(' '), free = 1 - inkOf(line) / most
      if (free < 0) return
      const next = cost + free * free + (last ? 0 : /[:,]$/.test(line) || /^[–—-]$/.test(words[to]) ? -0.35 : /(^| )\S{1,3}$/.test(line) ? 0.08 : 0)
      if (last) { if (!best || next < best.cost) best = { lines: [...done, line], cost: next } } else cut(to, [...done, line], next)
    }
  }
  cut(0, [], 0)
  return (best as { lines: string[] } | null)?.lines ?? [...lines]
}

export interface SpreadPlan {
  narrow: boolean
  high: number
  picture: number
  /** So far from the edge of the window the book ends. */
  behind: number
  words: number
  name: SetName
}
/** `end`: what the page keeps free at its right edge. */
export function spreadOf(title: string, { wide, high: window }: Room, end: number): SpreadPlan {
  const narrow = wide < NARROW, picture = wide * (narrow ? BESIDE : PICTURE), words = wide - picture - (narrow ? CLOSE : APART), plain = isPlain(title)
  // From a large window on the name grows with it, as the picture does.
  const set = setName(title, ((narrow ? wide - end : words) - 8) * (plain ? 1 : BOLDER), Math.max(84, window * 0.21), clamp(170, window * 0.17, 240), { lines: 3 }), name = { ...set, lines: evenLines(set.lines) }
  // The picture is as high as the words beside it, so both end on one line.
  const high = narrow ? clamp(UNDER_NAME - 12, window * 0.31, 260) : Math.max(clamp(300, window * 0.39, 560), Math.ceil(name.size * (name.lines.length * (plain ? 1 : 1.3) + 0.2)) + UNDER_NAME)
  return { narrow, high, picture, behind: picture * (wide < ROOMY ? LITTLE : BEHIND), words, name }
}

/** Where the book begins, from the left edge of the picture. `ratio`: the shape of its cover. */
export const bookAt = ({ picture, behind, high }: Pick<SpreadPlan, 'picture' | 'behind' | 'high'>, ratio = BOOK): number => picture - behind - high * BOOK_HIGH * ratio

/** Closer than this a picture is not brought, as on Home. Twice as close is worth this much of a face: it gets softer. */
const CLOSEST = 1.5, DEAR = 0.2
/** Faces stand a little above the middle of the picture. */
const EYES = 0.42

/** The picture fills its place, and as much as possible of its faces stands between its leaning edge and the book. It comes closer where the book would cover them. */
export function pictureBeforeBook(seen: Seen, { picture: wide, high }: Pick<SpreadPlan, 'picture' | 'high'>, book: number): { left: number; top: number; width: number; height: number } {
  const least = Math.max(wide, high * seen.ratio) * 1.002, faces = facesOf(seen)
  /** How far the leaning edge stands in at this height. */
  const edge = (y: number): number => high * LEAN * (1 - clamp(0, y / high, 1)), gap = (edge(high * EYES) + book) / 2
  let found: { left: number; top: number; width: number; height: number; worth: number } | null = null
  for (const { x, y } of aimsOf(faces)) {
    // As it is, and just as close as this place has to come to stand in the middle of the gap.
    const close = clamp(1, Math.max((wide - gap) / (1 - x / 100), gap / (x / 100)) / least, CLOSEST)
    for (const near of close > 1 ? [1, close] : [1]) {
      const width = least * near, height = width / seen.ratio
      const top = clamp(high - height, high * EYES - y / 100 * height, 0), left = clamp(wide - width, (edge(top + y / 100 * height) + book) / 2 - x / 100 * width, 0)
      const worth = faces.reduce((all, face) => {
        const reach = face.half / 100 * width, part = partOf(left, width, face.x / 100, reach, edge(top + face.y / 100 * height), book) * partOf(top, height, face.y / 100, reach, 0, high)
        // Half a face is less than half as good.
        return all + face.sure * (part > 0.99 ? 1 : 0.8 * part * part)
      }, -DEAR * (near - 1))
      if (!found || worth > found.worth + 0.001) found = { left, top, width, height, worth }
    }
  }
  const { left, top, width, height } = found!
  return { left, top, width, height }
}

import { pagesCalled } from '../../../shared/pages-called'
import { CONTEXT_LINES, TILES_PER_REQUEST, TILE_MAX, type Box, type ChapterTranslation, type TranslatedLine } from '../../../shared/translate'

/** How a chapter is split for translation, and put back together. */

/** A page this much taller than wide is a strip of a scroll comic: it is read in parts, at a narrower width. */
export const TALL = 2.2
export const TALL_WIDTH = 760

export interface Slice {
  top: number
  height: number
}

/**
 * Where to end the part that starts at a page's current row. `rows` says how
 * uneven each of the next rows is. When more than one part is left, the cut goes
 * at the most even row near the end, so no bubble is halved.
 */
export function cutBelow(rows: ArrayLike<number>, left: number): number {
  if (left <= TILE_MAX) return left
  const latest = Math.min(rows.length, TILE_MAX) - 1
  let best = latest
  let least = Infinity
  for (let row = latest; row >= latest - 600; row--) {
    const value = rows[row] + (latest - row) / 1500
    if (value < least) { least = value; best = row }
  }
  return best
}

/** Parts of a page that hold lines, with room around them, no taller than about two tiles. */
export function bands(lines: TranslatedLine[], pageHeight: number): (Slice & { lines: TranslatedLine[] })[] {
  const room = 140
  const out: (Slice & { lines: TranslatedLine[] })[] = []
  for (const line of [...lines].sort((a, b) => a.box[1] - b.box[1])) {
    const top = Math.max(0, Math.floor(line.box[1] * pageHeight) - room)
    const bottom = Math.min(pageHeight, Math.ceil(line.box[3] * pageHeight) + room)
    const open = out[out.length - 1]
    if (open && (bottom - open.top <= TILE_MAX || top < open.top + open.height - room)) {
      open.height = Math.max(open.height, bottom - open.top)
      open.lines.push(line)
    } else out.push({ top, height: bottom - top, lines: [line] })
  }
  return out
}

/** Pages in the order to translate them: from the first, or in a long chapter from the page being read. */
export function pageOrder(pageCount: number, current: number, done: (page: number) => boolean): number[] {
  const all = Array.from({ length: pageCount }, (_, index) => index + 1)
  const from = pageCount > TILES_PER_REQUEST ? Math.min(pageCount, Math.max(1, current)) : 1
  return [...all.slice(from - 1), ...all.slice(0, from - 1)].filter((page) => !done(page))
}

/**
 * A page that cannot be read is left out, and the others are translated all the same. Only so many of them in a row mean
 * that no page can be read now: the drive was taken out, or the site is down, where each of them takes up to a minute.
 */
export const mostUnread = (fromSite: boolean): number => (fromSite ? 3 : 8)

/** Which pages have no translation, because they could not be read. */
export const unreadWords = (pages: readonly number[]): string =>
  `${pagesCalled(pages)} could not be read, so ${pages.length > 1 ? 'they have' : 'it has'} no translation.`

/** Lines of the pages just before `page`, the nearest last. */
export function contextFor(doc: ChapterTranslation, page: number): string[] {
  const before = Object.keys(doc.pages).map(Number).filter((other) => other < page).sort((a, b) => a - b)
  return before.flatMap((other) => doc.pages[other].map((line) => line.text)).slice(-CONTEXT_LINES)
}

/** A line's place on its tile, as its place on the whole page. */
export const onPage = ({ box, text }: TranslatedLine, slice: Slice, height: number): TranslatedLine => ({
  text, box: [box[0], (slice.top + box[1] * slice.height) / height, box[2], (slice.top + box[3] * slice.height) / height]
})

/** Round the words so much of the width of the page: the bubble is whole then, and one sees who speaks. */
const AROUND = 0.22

/** Which part of a page goes along when one bubble is translated anew, as shares of it. */
export function pieceRound([l, t, r, b]: Box, width: number, height: number): Box {
  const across = Math.max(AROUND, (r - l) * 0.5), down = Math.max(AROUND * width / height, (b - t) * 0.6)
  return [Math.max(0, l - across), Math.max(0, t - down), Math.min(1, r + across), Math.min(1, b + down)]
}
/** A place on the page as one in the piece, and the other way round. */
export const inPiece = ([l, t, r, b]: Box, [x, y, right, bottom]: Box): Box => [(l - x) / (right - x), (t - y) / (bottom - y), (r - x) / (right - x), (b - y) / (bottom - y)]
/** The lines whose middle lies in a piece of the page, with their places in it. What reaches over its edge ends there. */
export const linesInPiece = (lines: readonly TranslatedLine[], piece: Box): TranslatedLine[] => lines.flatMap((line) => {
  const [l, t, r, b] = inPiece(line.box, piece), x = (l + r) / 2, y = (t + b) / 2
  return x < 0 || x > 1 || y < 0 || y > 1 ? [] : [{ ...line, box: [Math.max(0, l), Math.max(0, t), Math.min(1, r), Math.min(1, b)] }]
})
export const outOfPiece = ([l, t, r, b]: Box, [x, y, right, bottom]: Box): Box => [x + l * (right - x), y + t * (bottom - y), x + r * (right - x), y + b * (bottom - y)]

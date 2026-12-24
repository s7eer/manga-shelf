/**
 * Where everything lies when chapters are read downwards. Pure numbers, no page and no React: the strip is
 * laid out from these, so a place in it can be found again to the pixel, also after its width has changed.
 */

export interface Size {
  width: number
  height: number
}

/** The line across the window where the eyes are, as a share of its height. The place kept is the one on it. */
export const READING_LINE = 0.35

/** A place in the strip: how far down which page of which chapter (0 to 1). */
export interface Place {
  chapter: string
  page: number
  share: number
}

/** The box of a page. */
export interface Laid extends Size {
  /**
   * The box does not have its picture's height: that is not known yet, or may not change right now. The picture then
   * hangs on the edge of the box that stays where it is, on its foot above the place being read and on its head below it.
   */
  hangs?: 'head' | 'foot'
  /** The height the picture has, when it is known already. */
  own?: number
}

export interface StripPage extends Laid {
  top: number
}

export interface StripChapter {
  id: string
  top: number
  bottom: number
  /** Empty while the chapter is being opened. */
  pages: StripPage[]
}

export interface StripLayout {
  chapters: StripChapter[]
  height: number
}

export interface StripMeasures {
  /** Between two pages. None in a strip. */
  gap: number
  /** Above the first page of the first chapter. */
  above: number
  /** The line with a chapter's name, between it and the one before. */
  head: number
  /** The room a chapter takes while it is being opened. */
  waiting: number
}

const between = (value: number): number => Math.min(1, Math.max(0, value))

/** Lay chapters under each other. `sizes` is null for a chapter that is still being opened. */
export function layoutStrip(chapters: readonly { id: string; sizes: readonly Laid[] | null }[], { gap, above, head, waiting }: StripMeasures): StripLayout {
  let y = 0
  const laid = chapters.map(({ id, sizes }, index): StripChapter => {
    const top = y
    y += index ? head : above
    if (!sizes?.length) {
      y += waiting
      return { id, top, bottom: y, pages: [] }
    }
    const pages = sizes.map((size, page): StripPage => {
      if (page) y += gap
      const at = { ...size, top: y }
      y += size.height
      return at
    })
    return { id, top, bottom: y, pages }
  })
  return { chapters: laid, height: y }
}

/* ---------- places ---------- */

/** The last entry of a sorted list that begins at or above `y`; the first one when none does. */
function lastFrom(list: readonly { top: number }[], y: number): number {
  let low = 0
  let high = list.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (list[middle].top <= y) low = middle
    else high = middle - 1
  }
  return low
}

/** The page at `y`. A chapter that has not opened yet is no place: the end of the one before it is. */
export function placeAt({ chapters }: StripLayout, y: number): Place | null {
  if (!chapters.length) return null
  let index = lastFrom(chapters, y)
  while (index > 0 && !chapters[index].pages.length) index--
  const { id, pages } = chapters[index]
  if (!pages.length) return null
  const page = lastFrom(pages, y)
  const { top, height } = pages[page]
  return { chapter: id, page: page + 1, share: height > 0 ? between((y - top) / height) : 0 }
}

function pageOf(layout: StripLayout, { chapter, page }: Place): StripPage | null {
  const pages = layout.chapters.find((entry) => entry.id === chapter)?.pages
  return pages?.length ? pages[Math.min(pages.length, Math.max(1, page)) - 1] : null
}

/** Where a place is now. Null when its chapter is not in the strip, or not open yet. */
export function topOf(layout: StripLayout, place: Place): number | null {
  const at = pageOf(layout, place)
  return at && at.top + at.height * between(place.share)
}

/* ---------- what stays put ---------- */

/** Something in the strip that keeps its place in the window, whatever changes around it. */
export interface Anchor {
  place: Place
  /** How far down the window it is: 0 at the top, 1 at the bottom, or on the reading line. */
  line: number
  /** Px past the place: in the line between two chapters, for example. */
  past: number
  /** Asked for, and not scrolled to: a share of the page then means the page as it really is. */
  asked?: true
}

export interface WindowAt {
  top: number
  height: number
  /** As far down as it goes. */
  furthest: number
}

/** Where to open: a page at the top of the window, a share of it on the reading line, or the end of the chapter (page -1). */
export function anchorOf(chapter: string, page: number, share = 0): Anchor {
  if (page === -1) return { place: { chapter, page: Infinity, share: 1 }, line: 1, past: 0, asked: true }
  if (share >= 1) return { place: { chapter, page, share: 1 }, line: 1, past: 0, asked: true }
  return { place: { chapter, page: Math.max(1, page), share }, line: share > 0 ? READING_LINE : 0, past: 0, asked: true }
}

/** What to hold on to where the window is now: what lies on the reading line, or the very start or end of the strip. */
export function anchorAt(layout: StripLayout, { top, height, furthest }: WindowAt, isKnown: (chapter: string, page: number) => boolean): Anchor | null {
  const first = layout.chapters[0]
  const last = layout.chapters[layout.chapters.length - 1]
  if (!first) return null
  if (top <= 1 && first.pages.length) return anchorOf(first.id, 1)
  // Below the last page there may be a word that this was the last chapter.
  if (top >= furthest - 1 && last.pages.length && isKnown(last.id, last.pages.length)) return { ...anchorOf(last.id, last.pages.length, 1), past: Math.max(0, top + height - last.bottom) }
  const y = top + height * READING_LINE
  const place = placeAt(layout, y)
  return place && { place, line: READING_LINE, past: y - topOf(layout, place)! }
}

/**
 * The page being read turned out longer or shorter than it was laid (its picture has just come): what was seen
 * of it stays in the window, and it grows downwards, or upwards when it hung on its foot. Only a place that was
 * asked for is a share of the real page.
 */
export function keepSeen(anchor: Anchor, before: StripLayout, after: StripLayout): Anchor {
  const was = pageOf(before, anchor.place)
  const is = pageOf(after, anchor.place)
  if (anchor.asked || !was || !is || was.height === is.height) return anchor
  const down = was.height * anchor.place.share + (was.hangs === 'foot' ? is.height - was.height : 0)
  const share = between(down / is.height)
  return { ...anchor, place: { ...anchor.place, share }, past: anchor.past + down - share * is.height }
}

/** Where the window has to be for an anchor to be in its place. Null while its chapter is being opened. */
export function windowTop(layout: StripLayout, { place, line, past }: Anchor, height: number, above: number): number | null {
  const top = topOf(layout, place)
  return top === null ? null : Math.max(0, top + past - (line ? line * height : above))
}

/* ---------- moving ---------- */

/** How far the window has come through a chapter: 0 with its top at the top, 1 with its end at the bottom. */
export function throughChapter({ pages, bottom }: StripChapter, top: number, height: number): number {
  const length = pages.length ? bottom - pages[0].top - height : 0
  return length > 0 ? between((top - pages[0].top) / length) : 1
}

/** Where the window lies after that much of a chapter: the slider's way back. */
export const topThrough = ({ pages, bottom }: StripChapter, through: number, height: number): number =>
  pages[0].top + Math.max(0, bottom - pages[0].top - height) * between(through)

/** Most of the window goes by, and enough stays to see where you were. */
const STEP = 0.85

/**
 * Where Space goes from `top`. In a strip always the same way down. Pages of a book are not halved without need:
 * when the next one begins before the window has gone by, it comes to the top.
 */
export function stepFrom(layout: StripLayout, top: number, height: number, direction: 1 | -1, strip: boolean, above: number): number {
  const step = height * STEP
  if (strip) return top + direction * step
  const starts = layout.chapters.flatMap((chapter) => chapter.pages.map((page) => page.top - above))
  if (direction > 0) return starts.find((start) => start > top + height * 0.2 && start <= top + height + 2 * above) ?? top + step
  return starts.findLast((start) => start < top - height * 0.2 && start >= top - height - 2 * above) ?? top - step
}

/** The share as it is saved: fine enough that a picture 40,000 px long opens on the same line. */
export const roundShare = (share: number): number => Math.round(between(share) * 1e5) / 1e5

/**
 * How far down a page to open it, when reading stopped on that page. A chapter that is one single picture and was
 * read to its end begins again: its first page and its last are the same.
 */
export const shareLeft = (left: { page: number; share?: number } | null | undefined, page: number): number | undefined =>
  left?.page === page && !(page === 1 && left.share === 1) ? left.share : undefined

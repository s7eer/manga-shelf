/**
 * Where the anime of a work stopped, as pages and readers show it: a flag where it stops, and a quieter mark where a season or a film before
 * that ends. What stands on them, over which page of a chapter, and where to read on. Pure, no React.
 */
import type { AnimeStop, ListedChapter } from '../../../shared/anime-stop'
import type { RulerFlag } from '../strips/chapter-ruler'

export interface AnimeMark {
  /** The chapter it stands behind, by its id in the list. */
  at: string
  /** The page of that chapter, as printed. Null = its end, or nobody knows. */
  page: number | null
  /** The anime stops here. False = an earlier season, or a film. */
  isStop: boolean
  /** "Season 3", "Reze Movie", "2011". Null = it has no name. */
  name: string | null
  /** The anime still runs, and has come so far: "episode 1180". */
  until: string | null
}
/** By the chapter they stand behind. */
export type AnimeMarks = ReadonlyMap<string, AnimeMark>

const NONE: AnimeMarks = new Map()
const joined = (parts: readonly (string | null | undefined)[], by = ', '): string | null => parts.filter(Boolean).join(by) || null

/** Only ends that have a chapter in the list. When the last of all has none, no other one is where the anime stops. */
export function animeMarks(stop: AnimeStop | null): AnimeMarks {
  if (!stop?.ends.length) return NONE
  const marks = new Map<string, AnimeMark>()
  stop.ends.forEach(({ at, page = null, name = null, until = null }, index) => {
    if (at !== undefined) marks.set(at, { at, page, isStop: index === stop.ends.length - 1, name: joined([marks.get(at)?.name, name], ' and '), until })
  })
  return marks
}

/* ---------- its words ---------- */

/** "Season 3" in the middle of a sentence. The name of a film stays as it is. */
const inside = (name: string | null): string | null => name && name.replace(/^(?:Season|Episode)\b/, (word) => word.toLowerCase())
const capital = (words: string | null): string | null => words && words.charAt(0).toUpperCase() + words.slice(1)

/** "end of season 1". An anime that is called by its year alone keeps it: the end of 2011 is a day. An episode is in the middle of one. */
const endOf = (name: string | null): string | null => name && (/^\d{4}$|\bepisode \d+$/i.test(name) ? inside(name) : `end of ${inside(name)}`)

type Said = Pick<AnimeMark, 'isStop' | 'name' | 'until'>
/** "The anime stops here", and under it "Season 3"; or "Anime", and under it "End of season 1". */
export const wordsOf = ({ isStop, name, until }: Said): { words: string; small: string | null } =>
  (isStop ? { words: until ? 'The anime has come this far' : 'The anime stops here', small: capital(joined([name, until])) } : { words: 'Anime', small: capital(endOf(name)) })
/** In one piece: "The anime stops here, season 3", "Anime, end of season 1". */
export const saidOf = (mark: Said): string => joined(mark.isStop ? [wordsOf(mark).words, inside(mark.name), mark.until] : ['Anime', endOf(mark.name)])!
/** For the plate of a chapter: as much as has room on a wide one, on a usual one and on a narrow one. */
export function plateWords(mark: Said): [wide: string, usual: string, narrow: string] {
  if (mark.isStop && !mark.until) return [saidOf(mark), wordsOf(mark).words, 'Anime stops here']
  const brief = joined(['Anime', inside(mark.name), mark.isStop ? mark.until : null])!
  return [mark.isStop ? brief : saidOf(mark), brief, brief]
}

/**
 * On the ruler: the last one is a flag, and those before it are small strokes. The flag is quieter where the anime goes on.
 * `ids`: the chapters of the ruler, null where one is missing.
 */
export function flagsFor(ids: readonly (string | null | undefined)[], marks: AnimeMarks): RulerFlag[] {
  if (!marks.size) return []
  const found = ids.flatMap((id, index) => { const mark = id ? marks.get(id) : undefined; return mark ? [{ index, mark }] : [] })
  return found.map(({ index, mark }, i) => ({ index, says: saidOf(mark), ...(i === found.length - 1 ? { word: 'Anime', ...(mark.isStop ? {} : { isQuiet: true }) } : {}) }))
}

/** A small flag without words, 15 by 18: its pole and its cloth. */
export const SIGN = ['M0 18 3 0h2L2 18z', 'M5.400 1H15l-2.700 4L13.300 9H4z'] as const

/* ---------- in a chapter ---------- */

/** The picture that holds a printed page: a double page in one picture is two of them. Null when the chapter has not so many. */
export function pictureOf(printed: number, count: number, wide: ReadonlySet<number>): number | null {
  for (let page = 1, last = 0; page <= count; page++) if ((last += wide.has(page) ? 2 : 1) >= printed) return page
  return null
}
/** The page of a chapter the flag stands over: the one the anime ends on, else the last one. */
export const pageOfMark = ({ page }: Pick<AnimeMark, 'page'>, count: number, wide: ReadonlySet<number>): number => (page === null ? null : pictureOf(page, count, wide)) ?? count

/** A flag in the black over a page stands so high, and so high where it hangs over the edge of the page, px. */
export const STANDS = 58, HANGS = 40
/** So far from the side of the page, and from the head of the window. */
const INSET = 12, FROM_HEAD = 4
/** A cloth is no longer than its page is wide, but over a very small page it may be so long. */
const LEAST_WIDE = 200
/** The controls over the head of the window reach down to here. */
const UNDER_CONTROLS = 68

export interface PageFlagAt {
  /** The foot of its pole from the left of the spread, and its head from the head of the spread, px. */
  left: number
  top: number
  high: number
  /** The most its cloth may take. */
  wide: number
  /** Its cloth flies to the left. */
  isBack: boolean
  /** All of it stands in the black over the page. */
  stands: boolean
  /** The cloth goes down so far while the controls would cover it. */
  down: number
}
interface Spread { boxes: readonly { page?: number; width: number }[]; height: number }

/**
 * Where the flag of a page stands: at the side where the page ends as it is read, its cloth over that page. In the black over the page
 * where there is enough of it, else it hangs over the edge, and as little as possible of it. Null when another page is open. `high`: the window.
 */
export function flagOver({ boxes, height }: Spread, page: number, high: number, rtl: boolean): PageFlagAt | null {
  const index = boxes.findIndex((box) => box.page === page)
  if (index < 0) return null
  const { width } = boxes[index], from = boxes.slice(0, index).reduce((sum, box) => sum + box.width, 0), black = Math.max(0, (high - height) / 2)
  const stands = black >= STANDS + FROM_HEAD, own = stands ? STANDS : HANGS, over = Math.min(own, Math.max(0, black - FROM_HEAD))
  return { left: rtl ? from + INSET : from + width - INSET, top: 0 - over, high: own, wide: Math.max(LEAST_WIDE, width - INSET * 2), isBack: !rtl, stands, down: Math.max(0, UNDER_CONTROLS - (black - over)) }
}
/** The same for a chapter of `count` pages, on whatever is open of it. */
export const flagOnSpread = (mark: AnimeMark | undefined, spread: Spread | null, count: number, wide: ReadonlySet<number>, high: number, rtl: boolean): PageFlagAt | null =>
  (mark && spread && count ? flagOver(spread, pageOfMark(mark, count, wide), high, rtl) : null)

/* ---------- read downwards ---------- */

export interface StripAnime {
  /** Said in the line between a chapter and the one before it, which the anime ends with. */
  above?: AnimeMark
  /** Stands over the page of this chapter that it ends on. */
  over?: AnimeMark
}
/** The pieces of a strip are no printed pages: there it is always the line between two chapters. */
const isOverPage = ({ page }: AnimeMark, isStrip: boolean): boolean => page !== null && !isStrip
export function animeInStrip(marks: AnimeMarks, id: string, before: string | undefined, isStrip: boolean): StripAnime {
  const own = marks.get(id), last = before === undefined ? undefined : marks.get(before)
  return { ...(last && !isOverPage(last, isStrip) ? { above: last } : {}), ...(own && isOverPage(own, isStrip) ? { over: own } : {}) }
}

/* ---------- after it ---------- */

/**
 * Where whoever has seen the anime reads on: at the page it ends on, else with the next chapter. `reached`: the last chapter its reader was
 * in, by its index, null before the first. Null for somebody who is there already, and where the next chapter is not here.
 */
export function afterAnime(chapters: readonly ListedChapter[], marks: AnimeMarks, reached: number | null): { id: string; page: number } | null {
  const stop = [...marks.values()].find(({ isStop }) => isStop), index = stop ? chapters.findIndex(({ id }) => id === stop.at) : -1
  if (!stop || index < 0 || (reached !== null && reached >= index)) return null
  if (stop.page !== null) return { id: stop.at, page: stop.page }
  const next = chapters.slice(index + 1).find(({ number }) => number !== null)
  return next && next.number! - chapters[index].number! <= 1 ? { id: next.id, page: 1 } : null
}

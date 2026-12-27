/**
 * Lines of a translated chapter that were mended, by the translator or by hand. They lie beside the translation and are laid over it when it is
 * shown: the translation itself stays as it came, so it can be made anew, corrected or taken back without them. Pure, shared with the tests.
 */
import { inArabicLetters } from './arabic-letters'
import type { LanguageId } from './languages/index'
import { cleanLine, type Box, type ChapterTranslation, type TranslatedLine, type TranslateTile } from './translate'

export type MendedBy = 'ai' | 'hand'

export interface MendedLine extends TranslatedLine {
  by: MendedBy
  /** What stood here before, the oldest first: the next try is to be another one. */
  tried?: string[]
}

/** Lines that stand together in the place of others. One line can become two, and two can become one. */
export interface Mend {
  page: number
  /** Where the lines stood that gave way. */
  over: Box[]
  /** Lines that lie on this one and stay: their bubble is another. */
  beside?: Box[]
  lines: MendedLine[]
}

/** The mended lines of a chapter as they were written, and as they are shown: with the names as they are spelled now. */
export interface MendsOfChapter {
  kept: Mend[]
  shown: Mend[]
}

/** One bubble to be translated anew: the piece of the page round it, and what is known of it. */
export interface MendRequest {
  /** The language the answer is in. */
  language: LanguageId
  /** The chapter's own address, and its work: names are kept for the whole work. */
  sourceUrl: string
  work: string
  title: string
  piece: TranslateTile
  /** Where the bad line stands in the piece, as shares of it. */
  box: Box
  /** The lines of the page in their order, which of them is the bad one, and those of the pages beside it. */
  lines: string[]
  bad: number
  before: string[]
  after: string[]
  tried: string[]
}

const MOST_MENDS = 4000
const MOST_LINES = 40
/** So many earlier tries go along with the next one. */
export const TRIES_KEPT = 8
/** Lines of each page beside it that go along. */
export const LINES_BESIDE = 40

/* ---------- places ---------- */

const area = ([l, t, r, b]: Box): number => Math.max(0, r - l) * Math.max(0, b - t)
const overlap = (one: Box, two: Box): number => area([Math.max(one[0], two[0]), Math.max(one[1], two[1]), Math.min(one[2], two[2]), Math.min(one[3], two[3])])
const isSameBox = (one: Box, two: Box): boolean => one.every((part, at) => part === two[at])
/** How much two places are one: 1 when they are the same. */
const alike = (one: Box, two: Box): number => { const both = overlap(one, two); return both / (area(one) + area(two) - both) }
/** The share of the smaller one that lies in the other. */
const meets = (one: Box, two: Box): number => overlap(one, two) / Math.min(area(one), area(two))
const round = (boxes: readonly Box[]): Box => [Math.min(...boxes.map(([l]) => l)), Math.min(...boxes.map(([, t]) => t)), Math.max(...boxes.map(([, , r]) => r)), Math.max(...boxes.map(([, , , b]) => b))]

/** Does this line lie where the mended ones stand now? `lines` never overlap much, so their shares can be added. */
const isUnder = (box: Box, lines: readonly TranslatedLine[]): boolean => lines.reduce((sum, line) => sum + overlap(box, line.box), 0) >= area(box) / 2

/**
 * Does a line of the translation give way to this mend? A new translation has its boxes a little otherwise, and may have joined two bubbles again.
 */
function givesWay(box: Box, { over, beside = [], lines }: Mend): boolean {
  if (beside.some((other) => alike(other, box) >= 0.5 && over.every((old) => alike(old, box) < alike(other, box)))) return false
  if (over.some((old) => alike(old, box) >= 0.5) || isUnder(box, lines)) return true
  const held = lines.reduce((sum, line) => sum + overlap(box, line.box), 0), all = lines.reduce((sum, line) => sum + area(line.box), 0)
  return held >= all / 2 && area(box) <= 2 * area(round(lines.map((line) => line.box)))
}

/* ---------- a page and its mends ---------- */

const byPlace = (one: TranslatedLine, two: TranslatedLine): number => one.box[1] - two.box[1]

/** The lines of a page with the mended ones in the place of theirs. */
export function pageWith(lines: readonly TranslatedLine[], mends: readonly Mend[]): TranslatedLine[] {
  return [...lines.filter(({ box }) => !mends.some((mend) => givesWay(box, mend))), ...mends.flatMap((mend) => mend.lines)].sort(byPlace)
}
/** The same as lines of a translation, which still say that they were mended. */
export const shownWith = (lines: readonly TranslatedLine[], mends: readonly Mend[]): TranslatedLine[] =>
  pageWith(lines, mends).map((line) => ({ box: line.box, text: line.text, ...('by' in line ? { mended: true } : {}) }))

/** A chapter with its mended lines. Pages without a translation stay without one. */
export function withMends(chapter: ChapterTranslation, mends: readonly Mend[]): ChapterTranslation {
  if (!mends.length) return chapter
  const pages = { ...chapter.pages }
  for (const page of new Set(mends.map((mend) => mend.page))) if (pages[page]) pages[page] = shownWith(pages[page], mends.filter((mend) => mend.page === page))
  return { ...chapter, pages }
}

/** The line that stands where another one stood, though its page was translated again meanwhile. */
export function lineAt(lines: readonly TranslatedLine[], old: Box): TranslatedLine | undefined {
  const [best] = lines.filter(({ box }) => alike(box, old) >= 0.5).sort((one, two) => alike(two.box, old) - alike(one.box, old))
  return best
}

/** The mend that a shown line belongs to. */
export const mendAt = (mends: readonly Mend[], page: number, box: Box): Mend | undefined => mends.find((mend) => mend.page === page && mend.lines.some((line) => isSameBox(line.box, box)))

/** What was tried for a line until now, with what it says at the moment. */
export function triedFor(mends: readonly Mend[], page: number, line: TranslatedLine): string[] {
  const own = mendAt(mends, page, line.box)?.lines.find(({ box }) => isSameBox(box, line.box))
  return [...new Set([...own?.tried ?? [], own?.text ?? line.text])].slice(-TRIES_KEPT)
}

export interface Mended {
  mends: Mend[]
  /** The new one, and those it took the place of: the way back. */
  made: Mend
  before: Mend[]
}

/**
 * Puts new lines in the place of a shown one, and of every other line whose place they take. Words written by hand stand in the box that was there,
 * so they take no other line's place. `lines`: the page as it came, without mends.
 */
export function mendLine(mends: readonly Mend[], lines: readonly TranslatedLine[], page: number, old: TranslatedLine, fresh: readonly TranslatedLine[], by: MendedBy): Mended {
  const tried = triedFor(mends, page, old)
  const written = fresh.flatMap(({ box, text }): MendedLine[] => { const clean = cleanLine(text); return clean ? [{ box, text: clean, by, tried }] : [] })
  if (!written.length) throw new Error('No words were found for this bubble.')
  const isGone = ({ box }: TranslatedLine): boolean => isSameBox(box, old.box) || (by === 'ai' && isUnder(box, written))
  const before = mends.filter((mend) => mend.page === page && mend.lines.some(isGone))
  const taken = [...before.flatMap((mend) => mend.over), ...lines.filter(isGone).map(({ box }) => box)]
  // None of them when its page was translated again since the line was pointed at.
  const over = (taken.length ? taken : [old.box]).filter((box, at, all) => all.findIndex((other) => isSameBox(other, box)) === at).slice(0, MOST_LINES)
  const beside = by === 'ai' ? [] : lines.map(({ box }) => box).filter((box) => isUnder(box, written) && !over.some((other) => isSameBox(other, box))).slice(0, MOST_LINES)
  const made: Mend = {
    page, over, ...(beside.length ? { beside } : {}),
    lines: [...before.flatMap((mend) => mend.lines.filter((line) => !isGone(line))), ...written].sort(byPlace).slice(0, MOST_LINES)
  }
  return { mends: [...mends.filter((mend) => !before.includes(mend)), made], made, before }
}

const isSameMend = (one: Mend, two: Mend): boolean => JSON.stringify(one) === JSON.stringify(two)

/** Takes one change back: `made` goes and `before` comes. Null when it was changed again since. */
export function takeBack(mends: readonly Mend[], made: Mend | null, before: readonly Mend[]): Mend[] | null {
  if (made && !mends.some((mend) => isSameMend(mend, made))) return null
  const others = made ? mends.filter((mend) => !isSameMend(mend, made)) : [...mends]
  // Somebody mended the place again after it went back to the translation.
  if (!made && before.some((old) => others.some((mend) => mend.page === old.page && mend.lines.some(({ box }) => givesWay(box, old))))) return null
  return [...others, ...before]
}

/**
 * What counts of an answer for one bubble, with places on the page. `others`: the lines beside the bad one, `piece`: the part of the page that was
 * sent. A bubble that has its line already is left alone, and so is one the piece cuts through.
 */
export function linesForBubble(answer: readonly TranslatedLine[], old: TranslatedLine, others: readonly TranslatedLine[], piece: Box): TranslatedLine[] {
  const near = 0.004, [l, t, r, b] = piece
  const isCut = (box: Box): boolean => (l > 0 && box[0] < l + near) || (t > 0 && box[1] < t + near) || (r < 1 && box[2] > r - near) || (b < 1 && box[3] > b - near)
  const ofNeighbour = (box: Box): boolean => others.some((other) => alike(other.box, box) >= 0.5 && alike(other.box, box) > alike(old.box, box))
  // A box as large as the piece says nothing about where the letters are.
  const placed = answer.map((line) => (area(line.box) > 0.7 * area(piece) ? { ...line, box: old.box } : line))
  const own = placed.filter(({ box }) => meets(box, old.box) >= 0.2), clear = own.filter(({ box }) => !ofNeighbour(box))
  const beside = placed.filter(({ box }) => meets(box, old.box) < 0.2 && !isCut(box) && !others.some((other) => meets(other.box, box) >= 0.25))
  // The box of the bad line may have been beside its words, but not somewhere else on the page.
  const [ol, ot, or, ob] = old.box, reach: Box = [2 * ol - or, 2 * ot - ob, 2 * or - ol, 2 * ob - ot]
  if (!own.length && !beside.some(({ box }) => overlap(box, reach) > 0)) return []
  const found = [...clear.length ? clear : own, ...beside]
  return found.filter(({ box }, at) => !found.slice(0, at).some((other) => alike(other.box, box) >= 0.5)).sort(byPlace)
}

/* ---------- the file ---------- */

const isBox = (raw: unknown): raw is Box => Array.isArray(raw) && raw.length === 4 && raw.every((part) => typeof part === 'number' && part >= 0 && part <= 1) && raw[2] > raw[0] && raw[3] > raw[1]

/** A list of mends out of a file or from the window, checked. What is none is left out. */
export function readMends(raw: unknown, pageCount: number, language: LanguageId = 'ar'): Mend[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MOST_MENDS).flatMap((one: Partial<Record<keyof Mend, unknown>> | null): Mend[] => {
    if (!Number.isInteger(one?.page) || Number(one!.page) < 1 || Number(one!.page) > pageCount || !Array.isArray(one!.lines) || !Array.isArray(one!.over)) return []
    const lines = one!.lines.slice(0, MOST_LINES).flatMap((line: Partial<Record<keyof MendedLine, unknown>> | null): MendedLine[] => {
      const text = cleanLine(line?.text), tried = (Array.isArray(line?.tried) ? line.tried : []).flatMap((words) => cleanLine(words) ?? []).slice(-TRIES_KEPT)
      return text && isBox(line?.box) ? [{ box: line.box, text: language === 'ar' ? inArabicLetters(text) : text, by: line.by === 'hand' ? 'hand' : 'ai', ...(tried.length ? { tried } : {}) }] : []
    })
    const beside = (Array.isArray(one!.beside) ? one!.beside : []).filter(isBox).slice(0, MOST_LINES)
    return lines.length ? [{ page: Number(one!.page), over: one!.over.filter(isBox).slice(0, MOST_LINES), ...(beside.length ? { beside } : {}), lines }] : []
  })
}

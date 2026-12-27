import { languageOf, type LanguageId, type LanguageTitles } from '../../../shared/languages/index'
import { INK, cutOut, grown, partsOf, type Colour, type Pixels, type Rect } from './cutout'
import type { OldLetters } from './old-letters'
import { TALL } from './pages'

/** Covers and title pages: what is written on their drawing belongs to it, and stays as it is. */

/** They are among so many first pages of a chapter: a volume begins with its cover, a word of its author, its title page and the list of its chapters. */
const TITLE_PAGES = 8
/** On a page 1600 pixels tall: how high a capital of a title is, and the side of the square each of its letters has. On a drawing, and on any ground: no print is that large. */
const ON_DRAWING = [38, 50] as const
const LOGO = [66, 75] as const

/** Can a title stand there? A strip has no first pages, only a beginning. `top`: where the part begins that is looked at. */
export const canHaveTitle = (page: number, { width, height }: { width: number; height: number }, top = 0): boolean =>
  (height > width * TALL ? page === 1 && top < width * TALL : page <= TITLE_PAGES)

/** A line as it is asked about here: `box`: what the translator gave, in pixels of the page. `field`: the colour of a plain ground round letters with a rim. `isMended`: somebody wants it to be there. */
export interface TitleLine { text: string; box: Rect; letters: OldLetters; field: Colour | null; isMended: boolean }

const area = ([l, t, r, b]: Rect): number => (r - l) * (b - t)
/** A logo can be drawn so that hardly any of its letters is found. Then only the box says how large it is. Low letters in a box full of paper are no logo. */
function isLost({ box: [l, t, r, b], letters: { cut, block, list, paper, tall } }: TitleLine): boolean {
  const all = area([l, t, r, b])
  if (!list.length || area(block) >= all / 4) return false
  if (tall > (b - t) / 2) return true
  let plain = 0
  for (let y = t - cut.y; y < b - cut.y; y++) for (let at = y * cut.width + l - cut.x, end = at + r - l; at < end; at++) plain += paper[at]
  return plain < all / 2
}
const isLarge = (line: TitleLine, unit: number, [high, roomy]: readonly [number, number]): boolean => {
  const { text, box, letters: { tall, block } } = line, lost = isLost(line)
  return (lost ? box[3] - box[1] : tall) > high * unit && area(lost ? box : block) > text.replace(/\s/g, '').length * (roomy * unit) ** 2
}
/** So far from its letters the paper of a bubble has come to an end, on a page 1600 pixels tall, and so near to them it is the paper they stand on. */
const BUBBLE = 240
const NEAR = 30
/** The paper ends all round, as in a bubble or a box. */
function isInBubble(page: Pixels, line: TitleLine, unit: number): boolean {
  const { letters: { cut, block: [l, t, r, b], colour, overDrawing }, field } = line
  if ((overDrawing && !field) || isLost(line)) return false
  const place: Rect = [l + cut.x, t + cut.y, r + cut.x, b + cut.y], { x, y, width, height, far } = cutOut(page, grown(place, Math.round(BUBBLE * unit), page.width, page.height), field ?? colour)
  const { of, list } = partsOf(far.map((step) => (step > INK ? 1 : 0)), width, height), seen = new Uint32Array(list.length), [nl, nt, nr, nb] = grown(place, Math.round(NEAR * unit), page.width, page.height)
  for (let row = nt - y; row < nb - y; row++) for (let at = row * width + nl - x; at < row * width + nr - x; at++) seen[of[at]]++
  const paper = list.filter(({ ink }) => !ink).reduce<(typeof list)[number] | null>((one, other) => (!one || seen[other.number] > seen[one.number] ? other : one), null)
  return paper !== null && !paper.open
}

/** Large letters on the drawing, or a logo on any ground. The title of a chapter in print on plain paper is none. */
function isTitle(page: Pixels, line: TitleLine, unit: number, { isSaid, isCry, isTime, isOfSentence }: LanguageTitles): boolean {
  const { text, letters, field } = line
  if (isSaid(text) || isCry(text) || isTime(text) || text.split(/\s+/).every(isOfSentence)) return false
  return (letters.overDrawing && !field && isLarge(line, unit, ON_DRAWING)) || (isLarge(line, unit, LOGO) && !isInBubble(page, line, unit))
}

/**
 * Which lines of a first page stay as they were drawn. With a title on it and nobody who says anything it is a cover or a title page, and all of it
 * stays. Otherwise the title stays, and what is only a number. When in doubt a line is something that is said, and gets its translation. What a line
 * says of itself depends on the language of its translation (`titles` in shared/languages).
 */
export function titlesOf(page: Pixels, lines: readonly TitleLine[], unit: number, language: LanguageId = 'ar'): boolean[] {
  const said = languageOf(language).titles, { isSaid, isCry, isName, isNumber } = said
  const titles = lines.map((line) => isTitle(page, line, unit, said))
  if (!titles.some(Boolean)) return titles
  const isNamed = ({ text }: TitleLine): boolean => !isSaid(text) && !isCry(text) && isName(text)
  const isCover = lines.every((line, at) => line.isMended || titles[at] || isNumber(line.text) || (isNamed(line) && !isInBubble(page, line, unit)))
  return lines.map(({ text, isMended }, at) => !isMended && (isCover || titles[at] || isNumber(text)))
}

import { INK, cutOut, grown, partsOf, type Colour, type Pixels, type Rect } from './cutout'
import type { OldLetters } from './old-letters'
import { TALL } from './pages'
import { LEANING } from './rows'

/** Covers and title pages: what is written on their drawing belongs to it, and stays as it is. */

/** They are among so many first pages of a chapter: a volume begins with its cover, a word of its author, its title page and the list of its chapters. */
const TITLE_PAGES = 8
/** On a page 1600 pixels tall: how high a capital of a title is, and the side of the square each of its letters has. On a drawing, and on any ground: no print is that large. */
const ON_DRAWING = [38, 50] as const
const LOGO = [66, 75] as const
/** A name or the names of the authors: no more words than this. */
const FEW = 4

/** Can a title stand there? A strip has no first pages, only a beginning. `top`: where the part begins that is looked at. */
export const canHaveTitle = (page: number, { width, height }: { width: number; height: number }, top = 0): boolean =>
  (height > width * TALL ? page === 1 && top < width * TALL : page <= TITLE_PAGES)

/** What is said ends with a mark, and so does a cry; dots and questions say it in the middle as well. */
const isSaid = (text: string): boolean => /[…!؟?]|\.{2}|[.،؛:»"~—–♪♥-]$/.test(text.trim())
/** A cry is drawn out, or says the same three times. Two names beside each other are none, nor is one that begins with two of a letter (وو). */
const isCry = (text: string): boolean => /(?<=\p{L})([اوي])\1|(\p{L}{1,3})\2{2}|(?<!\p{L})(\p{L}+)(?:\s+\3){2}(?!\p{L})/u.test(text)
/** "38 months later" can be as large as a title. */
const isTime = (text: string): boolean => /^(?:بعد|قبل|منذ) | لاحق\S*$/.test(text)
/** Words of a sentence and short cries, which no name has. */
const SENTENCE = new Set([...LEANING, ...'أنا أنت أنتم نحن هو هي هم قبل بعد كان كانت ليس اليوم الآن غدا غدًا أمس هنا هناك حين عندما بينما لقد نعم كلا آه أوه ها هاه هه هيه غاه كه'.split(' ')])
const isOfSentence = (word: string): boolean => SENTENCE.has(word) || SENTENCE.has(word.replace(/^[وف]/, ''))
/** A chapter, a volume or a credit is called what it is called, in as many words as that takes. */
const LABELLED = /^(?:(?:الفصل|المجلد|الجزء|الكتاب|الحلقة|العدد) (?:ال|[#\p{N}])|(?:قصة|رسم|رسوم|تأليف|ترجمة)(?: ورسو?م)?:|(?:قصة|تأليف) ورسو?م )/u
const isName = (text: string): boolean => { const words = text.split(/\s+/); return LABELLED.test(text) || (words.length <= FEW && !words.some(isOfSentence)) }
/** "#143" becomes "chapter 143" in a translation, and is only a number all the same. "3..." is counted aloud. */
const isNumber = (text: string): boolean => !/\.{2}/.test(text) && /^(?:(?:الفصل|المجلد|الجزء|العدد) )?[\s#]*\p{N}[\s\p{N}.,٫٬/-]*$/u.test(text)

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
function isTitle(page: Pixels, line: TitleLine, unit: number): boolean {
  const { text, letters, field } = line
  if (isSaid(text) || isCry(text) || isTime(text) || text.split(/\s+/).every(isOfSentence)) return false
  return (letters.overDrawing && !field && isLarge(line, unit, ON_DRAWING)) || (isLarge(line, unit, LOGO) && !isInBubble(page, line, unit))
}

/**
 * Which lines of a first page stay as they were drawn. With a title on it and nobody who says anything it is a cover or a title page, and all of it
 * stays. Otherwise the title stays, and what is only a number. When in doubt a line is something that is said, and gets its translation.
 */
export function titlesOf(page: Pixels, lines: readonly TitleLine[], unit: number): boolean[] {
  const titles = lines.map((line) => isTitle(page, line, unit))
  if (!titles.some(Boolean)) return titles
  const isNamed = ({ text }: TitleLine): boolean => !isSaid(text) && !isCry(text) && isName(text)
  const isCover = lines.every((line, at) => line.isMended || titles[at] || isNumber(line.text) || (isNamed(line) && !isInBubble(page, line, unit)))
  return lines.map(({ text, isMended }, at) => !isMended && (isCover || titles[at] || isNumber(text)))
}

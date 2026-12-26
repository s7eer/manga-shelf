import type { OldLetters } from './old-letters'
import { TALL } from './pages'
import { LEANING } from './rows'

/** Covers and title pages: what is written on their drawing belongs to it, and stays as it is. */

/** They are among so many first pages of a chapter. */
const TITLE_PAGES = 3
/** A title is this large: the side of the square each letter has, and the height of a capital, on a page 1600 pixels tall. */
const ROOMY = 50
const HIGH = 40
/** The names of the authors, a part, a volume: no more words than this. */
const FEW = 4

/** Can a title stand there? A strip has no first pages, only a beginning. `top`: where the part begins that is looked at. */
export const canHaveTitle = (page: number, { width, height }: { width: number; height: number }, top = 0): boolean =>
  (height > width * TALL ? page === 1 && top < width * TALL : page <= TITLE_PAGES)

/** What is said ends with a mark, and so does a cry; dots and questions say it in the middle as well. */
const isSaid = (text: string): boolean => /[…!؟?]|\.{2}|[.،؛:»"~—–♪♥-]$/.test(text.trim())
/** Words of a sentence, which no name has. */
const SENTENCE = new Set([...LEANING, ...'أنا أنت أنتم نحن هو هي هم قبل بعد كان كانت ليس اليوم الآن غدا غدًا أمس هنا هناك حين عندما بينما لقد'.split(' ')])
const isName = (text: string): boolean => { const words = text.split(' '); return words.length <= FEW && !words.some((word) => SENTENCE.has(word)) }
const isLarge = (text: string, { tall, block: [l, t, r, b] }: OldLetters, unit: number): boolean =>
  tall > HIGH * unit && (r - l) * (b - t) > text.replace(/\s/g, '').length * (ROOMY * unit) ** 2

/** A line as it is asked about here: `isField`: round it there is nothing but paper. `isMended`: somebody wants it to be there. */
export interface TitleLine { text: string; letters: OldLetters; isField: boolean; isMended: boolean }

/**
 * Which lines of a first page stay as they were drawn: a title in large letters straight on the drawing, and names that stand on the same drawing
 * with it, where nobody says anything. When in doubt it is something that is said, and gets its translation.
 */
export function titlesOf(lines: readonly TitleLine[], unit: number): boolean[] {
  const onDrawing = lines.map(({ text, letters, isField }) => letters.overDrawing && !isField && !isSaid(text))
  const titles = lines.map(({ text, letters }, at) => onDrawing[at] && isLarge(text, letters, unit))
  const isCover = titles.some(Boolean) && lines.every(({ isMended }, at) => onDrawing[at] || isMended)
  return lines.map(({ text, isMended }, at) => !isMended && (titles[at] || (isCover && isName(text))))
}

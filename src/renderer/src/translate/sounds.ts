import type { Rect } from './cutout'
import { CRY } from './letter-parts'
import type { OldLetters } from './old-letters'
import { LEANING } from './rows'

/** A sound can stay as it was drawn. A line of the story cannot. */

/** What people say in one word is as short as a sound, so it has to be known. */
const SAID = new Set([...LEANING, ...('أنا أنت أنتم نحن هو هي هم نعم أجل كلا بلى هيا مت موت جيد لكن أمي أبي أخي أختي آسف تعال اسمع انظر انتظر توقف خذ قف اذهب اخرس حاضر فهمت حسنا شكرا مهلا ' +
  'تبا رائع صحيح مذهل غريب هراء هدوء').split(' ')])
/** Up to so many letters a word can be a sound as it is. A longer one is drawn out, or says the same twice. */
const SHORT = 4
const DRAWN_OUT = /(\p{L})\1|(\p{L}{2,3})\2|[اوي]ه$/u
/** The article, the tanween and the ending of a noun: no sound has them. */
const OF_LANGUAGE = /^ال|ً|ة$/u

/** One word that asks nothing and trails off nowhere, and that is none of those people say. */
export function isSound(text: string): boolean {
  const said = text.replace(/[^\p{L}\p{M}]/gu, ''), word = said.replace(/\p{M}/gu, '')
  if (!word || /[\s…؟?]|\.{2}/.test(text.trim()) || SAID.has(word) || OF_LANGUAGE.test(said)) return false
  return word.length <= SHORT || DRAWN_OUT.test(word)
}
/** Marks alone, like !!! in large letters. */
const isMark = (text: string): boolean => /^[!\s]+$/.test(text)

/** Letters that fill so much more than the box of the translator are not the letters alone: their bubble was taken for one, or pieces of its outline were. */
const FAR_LARGER = 1.7
const HIGHER = 1.2
/** And those that fill less than this of its width or its height are not all of them. */
const FOUND = 0.7

/**
 * The old letters of a sound cannot be taken away whole, or only together with their bubble. Then it stays: a new word beside a rest of the old ones is worse.
 * `box` is what the translator gave, in pixels of the page.
 */
export function isLeftAlone(text: string, { block: [l, t, r, b], list, isPartial, overDrawing }: Pick<OldLetters, 'block' | 'list' | 'isPartial' | 'overDrawing'>, box: Rect): boolean {
  if (!list.length || !(isSound(text) || isMark(text))) return false
  const larger = (r - l) * (b - t) / ((box[2] - box[0]) * (box[3] - box[1])), higher = (b - t) / (box[3] - box[1])
  // On a drawing nothing says which of the other strokes are letters, only that their place is not full.
  if (overDrawing && (higher < FOUND || (r - l) / (box[2] - box[0]) < FOUND)) return true
  return isPartial || (larger > FAR_LARGER && (overDrawing || higher > HIGHER)) || (list.length < CRY && larger > HIGHER * 1.1 && higher > HIGHER)
}

/** So far from its old letters the word of a sound may stand where the paper is open, as a share of how large they are and at least in pixels of a page 1600 tall. */
const SHARE = 0.15
const LEAST = 8
/** Drawn letters are at least so tall on such a page. Printed ones stand in a bubble with more air. */
const LARGE = 30

/** How far away from the old letters there is room for the new ones: a bubble whose outline has a gap goes on in the next panel. */
export const reachOf = (text: string, { block: [l, t, r, b], tall }: Pick<OldLetters, 'block' | 'tall'>, unit: number): number => (isSound(text) && tall > LARGE * unit ? Math.max(LEAST * unit, Math.max(r - l, b - t) * SHARE) : Infinity)

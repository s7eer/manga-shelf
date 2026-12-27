import { languageOf, type LanguageId } from '../../../shared/languages/index'
import type { Rect } from './cutout'
import { CRY } from './letter-parts'
import type { OldLetters } from './old-letters'

/** A sound can stay as it was drawn. A line of the story cannot. */

/** One word that is a sound, and nothing that people say. */
export const isSound = (text: string, language: LanguageId = 'ar'): boolean => languageOf(language).isSound(text)
/** Marks alone, like !!! in large letters. */
const isMark = (text: string): boolean => /^[!\s]+$/.test(text)

/** Letters that fill so much more than the box of the translator are not the letters alone: their bubble was taken for one, or pieces of its outline were. */
const FAR_LARGER = 1.7
const HIGHER = 1.2
/** And those that fill less than this of its width or its height are not all of them. */
const FOUND = 0.7

/**
 * The old letters of a sound cannot be taken away whole, or only together with their bubble. Then it stays: a new word beside a rest of the old ones is worse.
 * `box` is what the translator gave, in pixels of the page, and `language` that of the text.
 */
export function isLeftAlone(text: string, { block: [l, t, r, b], list, isPartial, overDrawing }: Pick<OldLetters, 'block' | 'list' | 'isPartial' | 'overDrawing'>, box: Rect, language?: LanguageId): boolean {
  if (!list.length || !(isSound(text, language) || isMark(text))) return false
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
export const reachOf = (text: string, { block: [l, t, r, b], tall }: Pick<OldLetters, 'block' | 'tall'>, unit: number, language?: LanguageId): number => (isSound(text, language) && tall > LARGE * unit ? Math.max(LEAST * unit, Math.max(r - l, b - t) * SHARE) : Infinity)

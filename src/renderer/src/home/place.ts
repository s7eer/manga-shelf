/** What a place in a chapter is called on Home. Pure, no React. */
import { apart } from '../../../shared/apart'
import { countsPages, pageWords, partRead, type NextUp } from '../../../shared/next-up'
import { chapterPageCount } from '../../../shared/variants'

/** Strokes for a chapter whose pages nobody counts. */
const SOME_TICKS = 24

export interface PlaceFacts {
  /** "Chapter 73", "0A - The Black Swordsman" */
  chapter: string
  /** "page 10 of 25", "45% read", "not started" */
  inside: string
  /** For the strokes; null where there is nothing to count. */
  ticks: { part: number; total: number } | null
}

export function placeOf(next: NextUp): PlaceFacts {
  const total = chapterPageCount(next.chapter, next.variant)
  const inside = next.step === 'resume' ? pageWords(next, total) : next.step === 'done' ? 'read' : 'not started'
  return {
    chapter: apart(next.chapter.label),
    inside: inside.charAt(0).toLowerCase() + inside.slice(1),
    ticks: next.step === 'resume' && total && next.chapter.kind !== 'text' ? { part: partRead(next, total), total: countsPages(next, total) ? total : SOME_TICKS } : null
  }
}

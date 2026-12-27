import { apart } from '../../../shared/apart'
import { TRANSLATOR_NAMES, type TranslatorId } from '../../../shared/translate'

/** "Translate the next chapter too": when the next chapter is begun, and what the panel says of it. The work itself is in next-chapter.ts. */

/** Whoever leafs through chapters is not reading yet. */
export const QUIET_MS = 10_000
/** A chapter that was begun already goes on when it is opened. Somebody waits for that one. */
export const REOPENED_MS = 2000
/** After a usage limit nothing is asked by itself for so long. */
export const LIMIT_REST_MS = 60 * 60_000

/**
 * What became of a chapter that was begun ahead and is not whole. `paused`: something else came first, or a limit. `partly`: only pages that
 * cannot be read are missing.
 */
export type Unfinished = 'failed' | 'paused' | 'partly'

/** What is known of a chapter. */
export interface ChapterFacts {
  /** It is in the reader's language as it is. */
  already: boolean
  /** Every page that can be read has its translation. */
  isWhole: boolean
  /** Somebody pressed Stop. It is not begun again by itself. */
  isStopped: boolean
  /** For the open one: only until it was tried again. */
  unfinished?: Unfinished
}

export interface NextFacts {
  isOn: boolean
  /** Translations are shown, not the originals. */
  isShown: boolean
  open: ChapterFacts
  /** Null: there is none, or it is locked. Undefined: not known yet. */
  next: ChapterFacts | null | undefined
  /** How long the open chapter has been open. */
  openMs: number
  /** How long ago somebody last asked for something, or turned the switch. */
  restMs: number
  /** How long ago a usage limit was reached. */
  limitMs?: number
  /** Something is being translated, or somebody has just asked for it. */
  isBusy: boolean
}

export type WhyNot = 'off' | 'already' | 'originals' | 'untranslated' | 'unknown' | 'last' | 'ready' | 'stopped' | 'failed' | 'limit' | 'quiet' | 'busy'
/** `again`: look once more after so many milliseconds. Every other change is told. */
export type NextStep = { begin: 'open' | 'next' } | { not: WhyNot; again?: number }

/** Why a chapter that is wanted cannot begin now. */
function heldBack({ openMs, limitMs, isBusy }: NextFacts, quietMs: number): NextStep | null {
  if (limitMs !== undefined && limitMs < LIMIT_REST_MS) return { not: 'limit', again: LIMIT_REST_MS - limitMs }
  if (openMs < quietMs) return { not: 'quiet', again: quietMs - openMs }
  return isBusy ? { not: 'busy' } : null
}

export function nextStep(facts: NextFacts): NextStep {
  const { isOn, isShown, open, next } = facts
  if (!isOn) return { not: 'off' }
  if (open.already) return { not: 'already' }
  if (!isShown) return { not: 'originals' }
  if (!open.isWhole) {
    if (open.isStopped) return { not: 'stopped' }
    return open.unfinished ? heldBack(facts, REOPENED_MS) ?? { begin: 'open' } : { not: 'untranslated' }
  }
  if (!next) return { not: next === null ? 'last' : 'unknown' }
  if (next.already) return { not: 'already' }
  if (next.isWhole) return { not: 'ready' }
  if (next.isStopped) return { not: 'stopped' }
  if (next.unfinished === 'failed' || next.unfinished === 'partly') return { not: 'failed' }
  // Each time it ends in the middle, pages are sent for nothing: whoever presses this and that is let finish.
  const openMs = next.unfinished === 'paused' ? Math.min(facts.openMs, facts.restMs) : facts.openMs
  return heldBack({ ...facts, openMs }, QUIET_MS) ?? { begin: 'next' }
}

export interface LineFacts {
  isOn: boolean
  /** The one that is chosen; null until that is known. */
  translator: TranslatorId | null
  /** Whose limit was reached less than an hour ago. */
  limited: TranslatorId | null
  next: (Pick<ChapterFacts, 'already' | 'isWhole' | 'unfinished'> & { label: string; isWorking: boolean; donePages: number; pageCount: number }) | null | undefined
}

/** The small line under the switch. */
export function nextLine({ isOn, translator, limited, next }: LineFacts): string {
  if (!isOn) return translator ? `Uses your ${TRANSLATOR_NAMES[translator]} plan while you read.` : ''
  if (next === null) return 'This is the last chapter.'
  if (next && (next.already || next.isWhole)) return `${apart(next.label)} is ready.`
  if (limited) return `Paused: your ${TRANSLATOR_NAMES[limited]} usage limit is reached.`
  if (next?.unfinished === 'failed' && !next.isWorking) return `${apart(next.label)} could not be translated. It is tried again when you open it.`
  if (next && next.pageCount && (next.isWorking || next.donePages)) return `${apart(next.label)}: ${next.donePages} of ${next.pageCount} pages are ready.`
  return 'Starts when this chapter is translated.'
}

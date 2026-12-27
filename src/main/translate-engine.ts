import type { LanguageId } from '../shared/languages/index'
import { readAnswer, readNames, type KnownName, type TranslatedLine, type TranslateReply, type TranslatorState } from '../shared/translate'
import type { Question, TextQuestion } from './translate-prompt'

/** Why there is no translation, in words for the reader. */
export type Refusal = Extract<TranslateReply, { ok: false }>

/** A page that is translated while others are still being written: which tile of the question, its lines, and the names that are new on it. */
export interface WrittenPage {
  tile: number
  lines: TranslatedLine[]
  names: KnownName[]
}

/** One AI program that can translate pages. */
export interface Engine {
  state(): Promise<TranslatorState>
  /** `onPage` is for programs that hand the answer over while they write it (Claude Code); the others never call it. */
  ask(question: Question, timeoutMs: number, signal: AbortSignal, onPage?: (page: WrittenPage) => void): Promise<TranslateReply>
  stopAll(): void
}

/** Hears an answer while it is being written: its JSON, piece by piece, and null when a new one begins. */
export type AnswerListener = (piece: string | null) => void

/**
 * The same program for a question in words (novels). `read` makes something of the answer, or null when there was none.
 * `listen` is for programs that hand the answer over while they write it (Claude Code); the others never call it.
 */
export interface TextEngine {
  askText<T>(question: TextQuestion, read: (answer: unknown) => T | null, timeoutMs: number, signal: AbortSignal, listen?: AnswerListener): Promise<T | Refusal>
}

/** A model's answer (an object, or its JSON text) as a reply. Null when it is not an answer. */
export function replyFrom(answer: unknown, tiles: { width: number; height: number }[], language: LanguageId = 'ar'): TranslateReply | null {
  let value = answer
  if (typeof value === 'string') try { value = JSON.parse(value) } catch { return null }
  const read = readAnswer(value, tiles, language)
  if (!read) return null
  // The names stand beside the pages, or with the page each of them is new on.
  const { pages } = value as { pages: unknown }
  const lists = [value, ...(Array.isArray(pages) ? pages : [])].flatMap((part) => (part as { names?: unknown } | null)?.names ?? [])
  return { ok: true, tiles: read, names: readNames(lists, undefined, language) }
}

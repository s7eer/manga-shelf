import { readAnswer, readNames, type TranslateReply, type TranslatorState } from '../shared/translate'
import type { Question } from './translate-prompt'

/** One AI program that can translate pages. */
export interface Engine {
  state(): Promise<TranslatorState>
  ask(question: Question, timeoutMs: number, signal: AbortSignal): Promise<TranslateReply>
  stopAll(): void
}

/** A model's answer (an object, or its JSON text) as a reply. Null when it is not an answer. */
export function replyFrom(answer: unknown, tiles: { width: number; height: number }[]): TranslateReply | null {
  let value = answer
  if (typeof value === 'string') try { value = JSON.parse(value) } catch { return null }
  const read = readAnswer(value, tiles)
  return read && { ok: true, tiles: read, names: readNames((value as { names?: unknown }).names) }
}

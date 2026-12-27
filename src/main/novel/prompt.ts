import type { KnownName } from '../../shared/translate'
import { languageOf, type LanguageId } from '../../shared/languages/index'
import { GENDER, toldNames, type TextQuestion } from '../translate-prompt'
import type { Teller } from '../work-names'

/** One part of a chapter, with what is known of its work already. */
export interface NovelQuestion {
  /** Work and chapter. */
  title: string
  /** Words in italics stand between <i> and </i>. */
  paragraphs: string[]
  /** Paragraphs just before these, in the reader's language. */
  before: string[]
  /** What comes right after them, as it was written: who "the captain" is may only be said there. */
  after: string
  /** Those the paragraphs are about, as far as they are known. */
  names: KnownName[]
  /** Who said "I" in the telling, the last time. */
  teller: Teller | null
  /** The reader's own instructions, or nothing. */
  notes: string
  /** The language the answer is in; Arabic when not given. */
  language?: LanguageId
  /** What was wrong with the last answer, when it is asked a second time. */
  again?: string
}

const text = { type: 'string' } as const
const shape = <T extends Record<string, unknown>>(properties: T) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties }) as const

/**
 * Every paragraph comes back with its number, so one that was joined, split or left out is noticed. They come
 * first: they are shown while the rest is still being written.
 */
function buildNovelSchema(language: LanguageId) {
  const key = languageOf(language).key
  return shape({
    paragraphs: { type: 'array', items: shape({ n: { type: 'integer' }, [key]: text }) },
    names: { type: 'array', items: shape({ name: text, [key]: text, gender: GENDER }) },
    teller: shape({ name: text, gender: GENDER })
  })
}
export type NovelSchema = ReturnType<typeof buildNovelSchema>
export const NOVEL_SCHEMA: NovelSchema = buildNovelSchema('ar')
const schemas = new Map<LanguageId, NovelSchema>([['ar', NOVEL_SCHEMA]])
/** The shape of a novel's answer for one language. */
export function novelSchema(language: LanguageId = 'ar'): NovelSchema {
  const id = languageOf(language).id
  let schema = schemas.get(id)
  if (!schema) { schema = buildNovelSchema(id); schemas.set(id, schema) }
  return schema
}

export const novelPrompt = (notes: string, language?: LanguageId): string => {
  const row = languageOf(language), n = row.novel
  return `${n.heading}
${n.waiting}
${n.readAll}
${n.literary}
${n.faithful}
${n.editor}
${n.actors}
${n.numbered}
${n.quotes}
${n.punctuation}
${n.names}
${n.teller}${n.wishes(notes)}`
}

/** The part to translate, as data: JSON, so no line of a book can pass for one of ours. */
function novelMessage({ title, paragraphs, before, after, names, teller, again, language }: NovelQuestion): string {
  const row = languageOf(language)
  const parts = [`The book and its chapter: ${JSON.stringify(title)}.`, ...toldNames(names, row.id)]
  if (teller) parts.push(`Who said "I" in the telling before this. It may be somebody else by now:\n${JSON.stringify({ name: teller.name, is: teller.gender === 'f' ? 'a woman' : 'a man' })}`)
  if (before.length) parts.push(`${row.novel.before}\n${JSON.stringify(before)}`)
  parts.push(`${row.novel.ask(paragraphs.length)}\n${JSON.stringify(paragraphs.map((line, index) => ({ n: index + 1, text: line })))}`)
  if (after) parts.push(`What comes right after them, only so you know who and what is meant. Do not translate it:\n${JSON.stringify(after)}`)
  if (again) parts.push(again)
  return parts.join('\n\n')
}

export const novelText = (question: NovelQuestion): TextQuestion =>
  ({ system: novelPrompt(question.notes, question.language), schema: novelSchema(question.language), message: novelMessage(question) })

import type { MendRequest } from '../shared/mends'
import type { KnownName, TranslateRequest } from '../shared/translate'
import type { TranslateStyle } from '../shared/translate-prefs'
import { languageOf, type LanguageId, type LanguageRow } from '../shared/languages/index'

/** One request, with the names this work already has in the reader's language. */
export interface Question extends Pick<TranslateRequest, 'title' | 'tiles' | 'context'> {
  names: KnownName[]
  style: TranslateStyle
  /** The reader's own instructions, or nothing. */
  notes: string
  /** The language the answer is in; Arabic when not given. */
  language?: LanguageId
  /** Other rules for a page, which are being tried (scripts/try-words.mjs). {box} stands where they say how a box is given. */
  rules?: string
  /** Only one bubble is asked for: the picture is the piece of the page round it. */
  mend?: Pick<MendRequest, 'box' | 'lines' | 'bad' | 'after' | 'tried'>
}

/** A question in words, answered in the shape of `schema` (novels, see novel/prompt.ts). */
export interface TextQuestion {
  /** Ours alone, as it goes on a command line: never a book's text. */
  system: string
  schema: object
  /** What is asked, with the text itself: it goes through standard input. */
  message: string
}

/** The model asked for. Claude Code falls back to its current Sonnet when the plan does not have it. */
export const TRANSLATE_MODEL = 'claude-opus-5-6'
export const TRANSLATE_FALLBACK = 'sonnet'

/** ChatGPT's model: the lighter ones put lines in the wrong place, and cost about as much. */
export const CHATGPT_MODEL = 'gpt-6.3-astra'

/** m and f for a person, ? while the story does not say, - for everything that is no person. */
export const GENDER = { type: 'string', enum: ['m', 'f', '?', '-'] } as const

const text = { type: 'string' } as const
function namesSchema(key: string) {
  return {
    type: 'array',
    items: {
      type: 'object', additionalProperties: false, required: ['name', key, 'gender'],
      properties: { name: text, [key]: text, gender: GENDER }
    }
  } as const
}
function itemsSchema(key: string) {
  return {
    type: 'array',
    items: {
      type: 'object', additionalProperties: false, required: ['box', key],
      properties: { box: { type: 'array', items: { type: 'integer' } }, [key]: text }
    }
  } as const
}
/** The shape of an answer for one language: the key of its language holds every line and every spelling. */
export function answerSchema(language: LanguageId = 'ar') {
  const key = languageOf(language).key
  return {
    type: 'object', additionalProperties: false, required: ['pages', 'names'],
    properties: {
      names: namesSchema(key),
      pages: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['page', 'items'], properties: { page: { type: 'integer' }, items: itemsSchema(key) } } }
    }
  } as const
}

/** For an answer that is read while it is written. Every page has the names that are new on it before its lines, so it can be put right and shown when it is there. */
export function pageByPageSchema(language: LanguageId = 'ar') {
  const key = languageOf(language).key
  return {
    type: 'object', additionalProperties: false, required: ['pages'],
    properties: {
      pages: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['page', 'names', 'items'], properties: { page: { type: 'integer' }, names: namesSchema(key), items: itemsSchema(key) } } }
    }
  } as const
}

export const ANSWER_SCHEMA = answerSchema('ar')
export const PAGE_BY_PAGE_SCHEMA = pageByPageSchema('ar')

const rowOf = (language: LanguageId | undefined): LanguageRow => languageOf(language)
const styleOf = (row: LanguageRow, style: TranslateStyle): string => (row.styles.find((entry) => entry.id === style) ?? row.styles[0]).rule

/** How the words of a bubble have to read, in the question for pages and in the one for a single bubble. */
const wording = (row: LanguageRow, style: TranslateStyle): string => `A sentence split over several bubbles must read as one sentence across them. Short enough for the bubble. ${row.signs(style)}`

/** What a page needs beside the style. Every sentence stands for something that went wrong without it, on chapters of different works; scripts/try-words.mjs tries other ones. */
const rules = (row: LanguageRow, boxUnit: string, style: TranslateStyle): string => `- ${wording(row, style)}\n${row.pageRules(boxUnit)}`

const prompt = (boxUnit: string, { style, notes, rules: tried, language }: Pick<Question, 'style' | 'notes' | 'rules' | 'language'>, pageByPage = false): string => {
  const row = rowOf(language)
  return `${row.pageHeading}
${row.pageReadAll}${pageByPage ? `\n${row.pageWaiting}` : ''}
- ${styleOf(row, style)}
${tried?.replaceAll('{box}', boxUnit) ?? rules(row, boxUnit, style)}
- ${row.namesRule(pageByPage)}${row.wishes(notes)}`
}

/** For one bubble. The answer has the shape of any other, with the picture as its only page. */
const mendPrompt = (boxUnit: string, { style, notes, language }: Pick<Question, 'style' | 'notes' | 'language'>): string => {
  const row = rowOf(language)
  return `${row.mendHeading}
- ${row.mendBad}
- ${styleOf(row, style)}
- It has to go with the lines before and after it. ${wording(row, style)}
${row.mendRules(boxUnit)}
- ${row.namesRule(false)}${row.wishes(notes)}`
}

type Wording = Pick<Question, 'style' | 'notes' | 'mend' | 'rules' | 'language'>
const CLAUDE_BOX = "in pixels of that page's image", CHATGPT_BOX = "on a 0-1000 scale of that page's own width and height"
export const claudePrompt = (wording: Wording, pageByPage = false): string => (wording.mend ? mendPrompt(CLAUDE_BOX, wording) : prompt(CLAUDE_BOX, wording, pageByPage))
export const chatgptPrompt = (wording: Wording): string => (wording.mend ? mendPrompt : prompt)(CHATGPT_BOX, wording)

/** The names a request is told: how each is written, and who is a woman and who is a man, for Arabic has no "said" without that. */
export function toldNames(names: readonly KnownName[], language?: LanguageId): string[] {
  const row = rowOf(language)
  const who = { women: names.filter((entry) => entry.gender === 'f').map(({ name }) => name), men: names.filter((entry) => entry.gender === 'm').map(({ name }) => name) }
  return [
    ...(names.length ? [`Names of this work and their ${row.name}, already used in it:\n${JSON.stringify(Object.fromEntries(names.map(({ name, written }) => [name, written])))}`] : []),
    ...(who.women.length || who.men.length ? [`Who of them is a woman and who is a man, as the story has it so far:\n${JSON.stringify(who)}`] : [])
  ]
}

/** What to do with one bubble. `scale` is how wide and tall the image is in the unit of the boxes. */
function mendInstruction({ title, context, names, language }: Question, { box, lines, bad, after, tried }: NonNullable<Question['mend']>, [wide, tall]: [number, number]): string {
  const row = rowOf(language)
  const place = box.map((part, at) => Math.round(part * (at % 2 ? tall : wide)))
  return [
    `Mend one bubble on page 1. The work: ${JSON.stringify(title)}.`,
    `The bad line stood at ${JSON.stringify(place)}. It says: ${JSON.stringify(lines[bad])}`,
    ...(tried.length ? [`Already tried for this bubble, and not good either:\n${JSON.stringify(tried)}`] : []),
    `All ${row.name} lines of its page in their order, the bad one marked with >>>:\n${JSON.stringify(lines.map((line, at) => (at === bad ? `>>> ${line}` : line)))}`,
    ...(context.length ? [`The ${row.name} lines of the page before:\n${JSON.stringify(context)}`] : []),
    ...(after.length ? [`The ${row.name} lines of the page after:\n${JSON.stringify(after)}`] : []),
    ...toldNames(names, row.id)
  ].join('\n')
}

/** What to do, after the pages themselves. */
function instruction(question: Question, scale: [number, number]): string {
  const { title, tiles, context, names, mend, language } = question
  if (mend) return mendInstruction(question, mend, scale)
  const row = rowOf(language)
  const before = context.length ? [`The ${row.name} lines of the pages before these, for the same names, terms and voices:\n${JSON.stringify(context)}`] : []
  return [`Translate these ${tiles.length} pages. The work: ${JSON.stringify(title)}.`, ...toldNames(names, row.id), ...before].join('\n')
}

/** The one message for Claude Code: each page's number and size, its image, then what to do. */
export function claudeMessage(question: Question): string {
  const content: unknown[] = question.tiles.flatMap((tile, index) => [
    { type: 'text', text: `Page ${index + 1} (${tile.width} x ${tile.height} pixels):` },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from(tile.jpeg).toString('base64') } }
  ])
  content.push({ type: 'text', text: instruction(question, [question.tiles[0]?.width, question.tiles[0]?.height]) })
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`
}

/** The message for Codex, which takes the pages as files next to it. */
export const chatgptMessage = (question: Question): string =>
  `The attached images are pages 1 to ${question.tiles.length}, in order. ${instruction(question, [1000, 1000])}`

/** One question, no tools, none of the person's own instructions or servers, nothing kept in their history. */
export const claudeTextArgs = ({ system, schema }: Pick<TextQuestion, 'system' | 'schema'>): string[] => [
  '-p', '--model', TRANSLATE_MODEL, '--fallback-model', TRANSLATE_FALLBACK, '--effort', 'low',
  '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', '', '--no-session-persistence',
  '--system-prompt', system, '--json-schema', JSON.stringify(schema),
  '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'
]
export const claudeArgs = (wording: Wording, pageByPage = false): string[] =>
  claudeTextArgs({ system: claudePrompt(wording, pageByPage), schema: pageByPage ? pageByPageSchema(wording.language) : answerSchema(wording.language) })

/** The one message for Claude Code when there are no pages. */
export const claudeText = ({ message }: Pick<TextQuestion, 'message'>): string =>
  `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: message }] } })}\n`

/**
 * Everything Codex adds for programming work is left out: its tools and texts
 * were a quarter of what a chapter used.
 */
const CODEX_OFF = [
  ...['shell_tool', 'unified_exec', 'view_image', 'apps', 'plugins', 'multi_agent', 'image_generation', 'browser_use', 'browser_use_external',
    'in_app_browser', 'computer_use', 'code_mode_host', 'goals', 'hooks', 'skill_search', 'tool_suggest', 'sleep_tool', 'shell_snapshot',
    'remote_plugin', 'plugin_sharing', 'workspace_dependencies', 'skill_mcp_dependency_install'].map((feature) => `features.${feature}=false`),
  'include_permissions_instructions=false', 'include_apps_instructions=false', 'include_environment_context=false',
  'include_collaboration_mode_instructions=false', 'skills.include_instructions=false', 'skills.bundled.enabled=false',
  'project_doc_max_bytes=0', 'web_search="disabled"'
]

/** One question, nothing it may change, none of the person's own settings, nothing kept in their history. */
export const codexArgs = (files: { instructions: string; schema: string }, images: string[]): string[] => [
  'exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-m', CHATGPT_MODEL,
  ...[...CODEX_OFF, 'model_reasoning_effort="low"', `model_instructions_file=${JSON.stringify(files.instructions)}`].flatMap((setting) => ['-c', setting]),
  '--json', '--output-schema', files.schema, ...images.flatMap((image) => ['-i', image]), '-'
]

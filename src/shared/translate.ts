/**
 * Chapter translation: the shapes and rules shared by the reader, the main
 * process and the tests. The reader cuts a chapter into tiles, an AI account of
 * the person reading translates them, and every line comes back with its place.
 */
import { inArabicLetters } from './arabic-letters'
import { languageOf, type LanguageId } from './languages/index'

/** Longest side of a tile sent for translation: sharp enough for small lettering, no larger. */
export const TILE_MAX = 1600
/** Tiles in one request. Long chapters take several. */
export const TILES_PER_REQUEST = 24
/** Largest JPEG accepted for one tile. */
export const TILE_MAX_BYTES = 4 * 1024 * 1024
export const LINE_MAX = 600
/** Names sent along with one request, and taken from one answer. */
export const NAMES_SENT = 150
/** Names kept for one work: a novel of a thousand chapters has many more than fit into a request. */
export const NAMES_KEPT = 3000
const NAME_MAX = 60
/** Lines of the pages before that are sent along, so names and terms stay the same. */
export const CONTEXT_LINES = 120

/** [left, top, right, bottom] as fractions (0 to 1) of the page. */
export type Box = [number, number, number, number]

export interface TranslatedLine {
  box: Box
  text: string
  /** Somebody had it mended or wrote it. Only while it is shown: no file has it. */
  mended?: true
}

/** The translation of one chapter, by page number. Pages not translated yet are missing. */
export interface ChapterTranslation {
  version: 1
  pageCount: number
  pages: Record<string, TranslatedLine[]>
}

/** One translated page, kept to show the lettering choices on. */
export interface TranslationSample {
  jpeg: Uint8Array
  lines: TranslatedLine[]
}

/** Which chapter: its source URL (the reader's own key), page count and language. */
export interface TranslationKey {
  language: LanguageId
  sourceUrl: string
  pageCount: number
}

/** The AI programs that can translate, each with the reader's own sign-in. */
export const TRANSLATORS = ['claude', 'chatgpt'] as const
export type TranslatorId = (typeof TRANSLATORS)[number]
export const TRANSLATOR_NAMES: Record<TranslatorId, string> = { claude: 'Claude', chatgpt: 'ChatGPT' }
/** Hands over what it has written so far, so nobody waits for the end of an answer. */
export const WRITES_ALONG: Record<TranslatorId, boolean> = { claude: true, chatgpt: false }
/**
 * Each page is shown as soon as it is translated, while the rest of the answer is still being written. It asks in another
 * way, and that has not been tried with the real program yet: until then an answer is read when it is whole.
 */
export const PAGES_ARRIVE_EARLY = false
/** Longest side of an ordinary page as sent to each: ChatGPT reads smaller pages as well, for half the usage. */
export const PAGE_MAX: Record<TranslatorId, number> = { claude: TILE_MAX, chatgpt: 1200 }

export const isTranslator = (value: unknown): value is TranslatorId => TRANSLATORS.includes(value as TranslatorId)

/** Arabic has no word for "said" that does not say who: a man or a woman. */
export type Gender = 'm' | 'f'
export const isGender = (value: unknown): value is Gender => value === 'm' || value === 'f'

/** A name of the work and how it is written in the reader's language. */
export interface KnownName {
  name: string
  written: string
  /** Of a person, once the story has said it (novels). */
  gender?: Gender
}

export interface TranslateTile {
  width: number
  height: number
  jpeg: Uint8Array
}

export interface TranslateRequest {
  /** Its number, for the pages that arrive before the answer is whole. */
  id?: number
  translator: TranslatorId
  /** The language the answer is in. */
  language: LanguageId
  /** The chapter's own address, and its work: names are kept for the whole work. */
  sourceUrl: string
  work: string
  /** Work and chapter name, as a hint for names. */
  title: string
  tiles: TranslateTile[]
  /** Translated lines of the pages before. */
  context: string[]
}

/** Lines of each tile, in the order the tiles were sent, boxes as fractions of the tile. */
export type TranslateReply =
  | { ok: true; tiles: TranslatedLine[][]; names: KnownName[] }
  | { ok: false; reason: TranslateFailure; message: string }

/** A tile of a request that is translated while the others are still being written. */
export interface PageArrival {
  request: number
  /** Its place in the request, and its lines as in a reply. */
  tile: number
  lines: TranslatedLine[]
}

export type TranslateFailure = 'not-installed' | 'signed-out' | 'limit' | 'cancelled' | 'failed'

export type TranslatorState = 'ready' | 'signed-out' | 'not-installed'

/** The translator in use, and how each one stands on this computer. */
export interface TranslatorStatus {
  chosen: TranslatorId
  states: Record<TranslatorId, TranslatorState>
}

/**
 * The translator to use when none was chosen: the one that is ready, Claude
 * first, then the one that is at least installed.
 */
export const defaultTranslator = (states: Record<TranslatorId, TranslatorState>): TranslatorId =>
  TRANSLATORS.find((id) => states[id] === 'ready') ?? TRANSLATORS.find((id) => states[id] === 'signed-out') ?? 'claude'

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

/** Text safe to draw: no control characters, single spaces, a sane length. Null when nothing is left. */
export function cleanLine(value: unknown): string | null {
  if (typeof value !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim()
  return text && text.length <= LINE_MAX ? text : null
}

/** A box in tile pixels as fractions, or null when it is not a usable box. */
export function toFractions(value: unknown, width: number, height: number): Box | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((item) => typeof item === 'number' && Number.isFinite(item))) return null
  const [left, top, right, bottom] = value as number[]
  const clamp = (part: number): number => Math.min(1, Math.max(0, part))
  const box: Box = [clamp(left / width), clamp(top / height), clamp(right / width), clamp(bottom / height)]
  return (box[2] - box[0]) * width >= 3 && (box[3] - box[1]) * height >= 3 ? box : null
}

/** One page of a model's answer: which tile it is, its lines, and the names that came with it. Null when it is none; single bad lines are dropped. */
export function readPage(value: unknown, tiles: readonly { width: number; height: number }[], language: LanguageId = 'ar'): { tile: number; lines: TranslatedLine[]; names: KnownName[] } | null {
  const page = record(value)
  const tile = typeof page?.page === 'number' ? page.page - 1 : -1
  const key = languageOf(language).key
  if (!tiles[tile] || !Array.isArray(page?.items)) return null
  const lines = page.items.flatMap((raw): TranslatedLine[] => {
    const item = record(raw)
    const text = cleanLine(item?.[key])
    const box = toFractions(item?.box, tiles[tile].width, tiles[tile].height)
    return text && box ? [{ box, text: language === 'ar' ? inArabicLetters(text) : text }] : []
  })
  return { tile, lines, names: readNames(page.names, NAMES_SENT, language) }
}

/** Read the model's answer. Null when it is not an answer at all. */
export function readAnswer(value: unknown, tiles: readonly { width: number; height: number }[], language: LanguageId = 'ar'): TranslatedLine[][] | null {
  const pages = record(value)?.pages
  if (!Array.isArray(pages)) return null
  const out: TranslatedLine[][] = tiles.map(() => [])
  for (const page of pages.flatMap((entry) => readPage(entry, tiles, language) ?? [])) out[page.tile].push(...page.lines)
  return out
}

/** Names out of a model's answer or a saved list; whatever is not a name is dropped. */
export function readNames(value: unknown, most = NAMES_SENT, language: LanguageId = 'ar'): KnownName[] {
  if (!Array.isArray(value)) return []
  const key = languageOf(language).key
  return value.flatMap((raw) => {
    const name = cleanLine(record(raw)?.name)
    const written = cleanLine(record(raw)?.[key])
    const gender = record(raw)?.gender
    return name && written && name.length <= NAME_MAX && written.length <= NAME_MAX ? [{ name, written: language === 'ar' ? inArabicLetters(written) : written, ...(isGender(gender) ? { gender } : {}) }] : []
  }).slice(0, most)
}

/** A saved translation, checked. Null when the file is not one. */
export function readTranslation(value: unknown, pageCount: number, language: LanguageId = 'ar'): ChapterTranslation | null {
  const saved = record(value)
  const pages = record(saved?.pages)
  if (saved?.version !== 1 || saved.pageCount !== pageCount || !pages) return null
  const out: ChapterTranslation = { version: 1, pageCount, pages: {} }
  for (const [key, lines] of Object.entries(pages)) {
    const page = Number(key)
    if (!Number.isInteger(page) || page < 1 || page > pageCount || !Array.isArray(lines)) continue
    out.pages[page] = lines.flatMap((raw) => {
      const line = record(raw)
      const text = cleanLine(line?.text)
      const box = line?.box as Box
      const placed = Array.isArray(box) && box.length === 4 && box.every((part) => typeof part === 'number' && part >= 0 && part <= 1) && box[2] > box[0] && box[3] > box[1]
      return text && placed ? [{ box, text: language === 'ar' ? inArabicLetters(text) : text }] : []
    })
  }
  return out
}

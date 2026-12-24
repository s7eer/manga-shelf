import type { SourceId } from './sources'
import type { TranslatorId, KnownName } from './translate'

/**
 * Novels: the text of a chapter as the reader shows it. Whatever it came from
 * (EPUB, TXT, a site) is turned into these few blocks in the main process, so
 * no HTML of a stranger ever reaches the page.
 *
 * In the library a novel is a series whose chapters have `kind: 'text'`:
 * - from a file: `file` is "<file name>#<chapter id>" (Chapter.absolutePath holds
 *   the whole path when the file lies outside the series folder);
 * - from a site: `file` is the chapter's address, as for manga.
 * The reading place is the number of the paragraph (from 1), kept in Progress.page.
 */

/** Bold or italic from character `start` to before `end`. */
export type NovelMark = [start: number, end: number, style: 'b' | 'i']

export type NovelBlock =
  | { k: 'p' | 'quote'; t: string; m?: NovelMark[] }
  | { k: 'h'; t: string }
  /** `src` is ready to show (manga://novel/... or manga://web/...). */
  | { k: 'img'; src: string; alt?: string; w?: number; h?: number }
  /** A pause between scenes. */
  | { k: 'break' }

export type TextDirection = 'rtl' | 'ltr'

export interface NovelText {
  title: string
  blocks: NovelBlock[]
  /** Language as the book says it ("en", "ar", "ja"), when known. */
  lang: string | null
  dir: TextDirection
}

/** Limits every reader of strange files keeps to. */
export const NOVEL_LIMITS = {
  /** Largest book file, and largest single part of it when unpacked. */
  bookBytes: 200 * 1024 * 1024,
  partBytes: 8 * 1024 * 1024,
  chaptersPerBook: 5000,
  blocksPerChapter: 20_000,
  blockChars: 20_000
} as const

/** Splits "<file name>#<chapter id>". The id never holds a '#'; the file name may. */
export function splitNovelFile(file: string): { name: string; id: string } | null {
  const at = file.lastIndexOf('#')
  return at > 0 && at < file.length - 1 ? { name: file.slice(0, at), id: file.slice(at + 1) } : null
}

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/g
const LETTER = /\p{L}/gu

/** Which way a text runs, judged by its own letters: files often do not say, or say it wrong. */
export function directionOf(text: string): TextDirection {
  const sample = text.slice(0, 4000)
  const letters = sample.match(LETTER)?.length ?? 0
  return letters > 0 && (sample.match(RTL)?.length ?? 0) / letters > 0.4 ? 'rtl' : 'ltr'
}

/** How a paragraph is counted: only text blocks have a number, starting at 1. */
export const isParagraph = (block: NovelBlock): block is Extract<NovelBlock, { t: string }> =>
  block.k === 'p' || block.k === 'quote' || block.k === 'h'

/** Which chapter: a book file on disk, or a chapter on a site. */
export type NovelRef =
  | { from: 'file'; path: string; id: string }
  | { from: 'site'; sourceId: SourceId; url: string }

/** One stable name for a chapter, used for its kept translation. */
export const novelRefKey = (ref: NovelRef): string =>
  ref.from === 'file' ? `file:${ref.path.replace(/\\/g, '/').toLowerCase()}#${ref.id}` : `site:${ref.sourceId}:${ref.url}`

/* ---------- translation ---------- */

/** Paragraphs sent in one request, so a chapter arrives in readable parts. */
export interface NovelTranslateRequest {
  translator: TranslatorId
  /** The work, so its names stay the same in every chapter. */
  work: string
  title: string
  /** Paragraph texts in order. */
  paragraphs: string[]
  names: KnownName[]
  /** The last paragraphs before these, already in Arabic. */
  before: string[]
}

export type NovelTranslateReply =
  | { ok: true; paragraphs: string[]; names: KnownName[] }
  | { ok: false; reason: 'not-installed' | 'signed-out' | 'limit' | 'busy' | 'cancelled' | 'failed'; message: string }

/** Kept per chapter: Arabic by paragraph number. Paragraphs not translated yet are missing. */
export interface NovelTranslation {
  version: 1
  /** Paragraphs of the chapter when it was translated: another count means the text changed. */
  count: number
  paragraphs: Record<string, string>
}

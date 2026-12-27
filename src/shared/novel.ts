import { inArabicLetters } from './arabic-letters'
import type { LanguageId } from './languages/index'
import type { SourceId } from './sources'
import type { TranslatorId, KnownName } from './translate'
import type { Chapter, Series } from './types'
import { variantSourcePath } from './variants'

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
  /** `src` is ready to show (manga://novel/... or manga://web/..., or the picture itself where a page holds it: see isPictureInText). */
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
  /** What is more than that stays in the last one: nothing of a book is ever left out without a word. */
  chaptersPerBook: 12_000,
  blocksPerChapter: 90_000,
  blockChars: 20_000,
  /** A picture that stands in the text itself, written in letters. */
  pictureChars: 6_000_000
} as const

/** A picture written in letters, of a kind that is only a picture (an SVG is a document). */
export const isPictureInText = (src: string): boolean =>
  src.length <= NOVEL_LIMITS.pictureChars && /^data:image\/(?:jpeg|png|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/.test(src)

/** Splits "<file name>#<chapter id>". The id never holds a '#'; the file name may. */
export function splitNovelFile(file: string): { name: string; id: string } | null {
  const at = file.lastIndexOf('#')
  return at > 0 && at < file.length - 1 ? { name: file.slice(0, at), id: file.slice(at + 1) } : null
}

/** "Mushoku Tensei - Volume 03.epub" says which volume it is: "3". */
export const volumeOfBook = (name: string): string | null => /(?:\bvol(?:ume)?|\bv|المجلد|الجزء)[\s._-]*0*(\d{1,3})(?!\d)/i.exec(name)?.[1] ?? null

/** A work made of text, whatever its kind is said to be: a novel can also be scanned as pictures. */
export const isOfText = ({ chapters }: { chapters: readonly { kind?: string }[] }): boolean => chapters.some(({ kind }) => kind === 'text')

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

/** One stable name for a chapter, used for its kept translation. A book that lies elsewhere from now on takes that along (state/carry-there.ts). */
export const novelRefKey = (ref: NovelRef): string =>
  ref.from === 'file' ? `file:${ref.path.replace(/\\/g, '/').toLowerCase()}#${ref.id}` : `site:${ref.sourceId}:${ref.url}`

/** Where a chapter's text comes from: its site, or a book file. */
export function novelRefOf(series: Pick<Series, 'rootPath' | 'web'>, chapter: Pick<Chapter, 'file' | 'absolutePath'>): NovelRef {
  if (series.web) return { from: 'site', sourceId: series.web.sourceId, url: chapter.file }
  const { name, id } = splitNovelFile(chapter.file) ?? { name: chapter.file, id: '1' }
  return { from: 'file', path: variantSourcePath(series.rootPath, name, chapter.absolutePath), id }
}

/* ---------- translation ---------- */

/** What one request may hold: a chapter is translated in readable parts (see novel/parts.ts in the reader). */
export const NOVEL_PART = {
  /**
   * Words of a part: most chapters of web novels go in one piece, and nothing can go wrong between two. The first
   * one is shorter where an answer only comes when it is finished (ChatGPT), so there is something to read soon.
   */
  words: 1800,
  firstWords: 600,
  paragraphs: 160,
  /** Characters accepted in one request: a single paragraph may be this long. */
  chars: 60_000,
  /** Translated paragraphs before a part that are sent along, for the tone and who is speaking. */
  before: 6,
  /** Letters of what comes after a part that are sent along, for who and what is meant at its end. */
  after: 1500
} as const

/** Paragraphs sent in one request. The names of the work are added in the main process, which keeps them. */
export interface NovelTranslateRequest {
  translator: TranslatorId
  /** The language the answer is in. */
  language: LanguageId
  /** The work, so its names stay the same in every chapter. */
  work: string
  /** The chapter (novelRefKey): the names it brings are known to be from it. */
  chapter: string
  /** Work and chapter name, as a hint. */
  title: string
  /** Paragraph texts in order. */
  paragraphs: string[]
  /** The last paragraphs before these, translated already. */
  before: string[]
  /** The beginning of what comes after these, as it was written. */
  after?: string
}

export type NovelTranslateReply =
  /** `names`: every name of the work that was sent along or came back. */
  | { ok: true; paragraphs: string[]; names: KnownName[] }
  | { ok: false; reason: 'not-installed' | 'signed-out' | 'limit' | 'busy' | 'cancelled' | 'failed'; message: string }

/** What has arrived of a part while the rest of it is still being written. */
export interface NovelArrival {
  /** The chapter of the request, and the language it was asked in. */
  chapter: string
  language: LanguageId
  /** Place in the request's list, and its words. Null: the answer was wrong, what arrived of it does not count, and it is asked for again. */
  paragraphs: [index: number, text: string][] | null
}

/** Kept per chapter and language: the translation by paragraph number (0 is the chapter's name). Paragraphs not translated yet are missing. */
export interface NovelTranslation {
  version: 1
  /** Paragraphs of the chapter when it was translated: another count means the text changed. */
  count: number
  paragraphs: Record<string, string>
  /** A mark (textHash) of each paragraph's original: a site may change a text without changing its length. */
  marks?: Record<string, string>
  /** The names in this chapter as they were written in it, so a name corrected later is corrected here too. */
  names?: Record<string, string>
}

/** Text of a model or a file that is safe to show: no control or direction characters, single spaces, lines kept. */
export function cleanParagraph(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]+/g, ' ')
    .replace(/[ \u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim()
}

const textRecord = (value: unknown, key: RegExp, most: number): Record<string, string> =>
  Object.fromEntries(Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {})
    .filter((entry): entry is [string, string] => key.test(entry[0]) && typeof entry[1] === 'string' && entry[1] !== '' && entry[1].length <= most))

const inLetters = (texts: Record<string, string>, language: LanguageId): Record<string, string> =>
  (language === 'ar' ? Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, inArabicLetters(text)])) : texts)

/** A kept translation, checked. Null when it is not one. */
export function readNovelTranslation(value: unknown, language: LanguageId = 'ar'): NovelTranslation | null {
  const raw = value as Partial<NovelTranslation> | null
  if (!raw || typeof raw !== 'object' || raw.version !== 1 || !Number.isInteger(raw.count) || raw.count! < 1 || raw.count! > NOVEL_LIMITS.blocksPerChapter) return null
  const numbered = (entries: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(entries).filter(([number]) => Number(number) <= raw.count!))
  return {
    version: 1,
    count: raw.count!,
    paragraphs: inLetters(numbered(textRecord(raw.paragraphs, /^\d{1,5}$/, NOVEL_LIMITS.blockChars * 2)), language),
    marks: numbered(textRecord(raw.marks, /^\d{1,5}$/, 20)),
    names: inLetters(textRecord(raw.names, /^.{1,60}$/, 60), language)
  }
}

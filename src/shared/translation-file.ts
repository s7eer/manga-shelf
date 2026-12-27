/**
 * A finished translation as a file: one person translates with a plan of their own, and everybody who has the same
 * chapters can read it. It holds text and its places, never a picture, and nothing about the person or their PC.
 * What the app does with it: docs/translation-files.md.
 *
 * The file comes from somebody else, so nothing in it is believed: `readTranslationFile` checks every field, and what it
 * gives back has the shapes and the limits of a translation that was made here.
 */
import { isLanguageId, languageOf, type LanguageId } from './languages/index'
import { cleanParagraph, readNovelTranslation, type NovelTranslation } from './novel'
import { publicAddress } from './public-address'
import { isSourceId, type SourceId } from './sources'
import { NAMES_KEPT, cleanLine, readNames, readTranslation, type Box, type ChapterTranslation, type KnownName, type TranslatedLine } from './translate'

const FORMAT = 'manga-shelf-translation'
/** Goes up only when an older app must not open the file. What is added keeps it: a field an app does not know is passed over. */
const VERSION = 1

export const FILE_LIMITS = {
  /** About a thousand chapters of a novel. */
  bytes: 32 * 1024 * 1024,
  chapters: 3000,
  /** Lines of one page. A strip of thirty windows has about a hundred. */
  lines: 300,
  /** Letters of one chapter: a whole book can be one. */
  letters: 4_000_000,
  title: 200,
  name: 120,
  also: 20
} as const

interface ChapterInFile {
  /** Null for a special: that is known by its name. */
  number: number | null
  name: string
  /** Its address, when it is read on a site. */
  url?: string
}
export interface PagesInFile extends ChapterInFile {
  kind: 'pages'
  translation: ChapterTranslation
  /** Width by height of every page, the first at 0. 0 where it is not known; empty when none is. */
  shapes: number[]
}
export interface TextInFile extends ChapterInFile {
  kind: 'text'
  translation: NovelTranslation
}
export type FileChapter = PagesInFile | TextInFile

export interface TranslationFile {
  /** The language its lines and names are in. */
  language: LanguageId
  title: string
  /** Other titles of the work, and its entry at AniList: somebody else may know it by one of these. */
  also: string[]
  anilist?: number
  /** The site it is read on, and its page there. */
  site?: { id: SourceId; url: string }
  /** Names in these chapters and how they are written. */
  names: KnownName[]
  chapters: FileChapter[]
}

/** other: no such file. damaged: one that was cut off. newer: only a later version can read it. empty: there is no line in it. */
export type FileProblem = 'other' | 'damaged' | 'newer' | 'empty'
export type FileRead = { ok: true; file: TranslationFile } | { ok: false; problem: FileProblem }

/* ---------- writing ---------- */

const round = (value: number): number => Math.round(value * 1e5) / 1e5

function rawChapter(chapter: FileChapter): unknown {
  const { kind, number, name, translation } = chapter
  const url = publicAddress(chapter.url)
  const head = { kind, number, name, ...(url ? { url } : {}) }
  if (chapter.kind === 'text') {
    const { count, paragraphs, marks = {}, names = {} } = chapter.translation
    return { ...head, paragraphs: count, text: paragraphs, marks, names }
  }
  const { pageCount, pages } = translation as ChapterTranslation
  const lines = Object.fromEntries(Object.entries(pages).map(([page, list]) => [page, list.map(({ box, text }) => ({ box: box.map(round), text }))]))
  return { ...head, pages: pageCount, shapes: chapter.shapes.map((shape) => Number(shape.toPrecision(4))), lines }
}

/** Every field is named here, so nothing gets into the file by being part of something else. */
export function writeTranslationFile({ language, title, also, anilist, site, names, chapters }: TranslationFile): string {
  const url = publicAddress(site?.url)
  const key = languageOf(language).key
  const head = {
    format: FORMAT, version: VERSION, language, title, also,
    ...(anilist ? { anilist } : {}), ...(site && url ? { site: { id: site.id, url } } : {}),
    names: names.map(({ name, written, gender }) => ({ name, [key]: written, ...(gender ? { gender } : {}) }))
  }
  // A chapter in each line: whoever wants to know what is in the file can read it.
  return `${JSON.stringify(head).slice(0, -1)},"chapters":[\n${chapters.map((chapter) => JSON.stringify(rawChapter(chapter))).join(',\n')}\n]}\n`
}

type Called = Pick<FileChapter, 'number' | 'name'>
/** A file that holds a whole volume: the app calls it by that name. */
export const isWholeVolume = ({ number, name }: Called): boolean => name === `Volume ${number}`

const MOST_RUNS = 3
/** "307-309, 312" for these numbers. What lies between two chapters, as 10.5 does, belongs to them. Null when that says less than how many there are. */
function runsOf(numbers: readonly number[]): string | null {
  const runs: [from: number, to: number][] = []
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const open = runs.at(-1)
    if (open && number - open[1] <= 1) open[1] = number
    else runs.push([number, number])
  }
  return runs.length > MOST_RUNS ? null : runs.map(([from, to]) => (from === to ? from : `${from}-${to}`)).join(', ')
}

/** Which chapters these are, in a word or two: "307-309, 312", "Volumes 1-3", the name of a single special, or "7 chapters". */
export function chaptersInShort(chapters: readonly Called[]): string {
  const numbers = chapters.flatMap(({ number }) => number ?? [])
  const volumes = chapters.filter(isWholeVolume).length
  if (chapters.length === 1) return numbers.length && !volumes ? String(numbers[0]) : chapters[0].name
  const runs = numbers.length === chapters.length && (!volumes || volumes === chapters.length) ? runsOf(numbers) : null
  return runs ? `${volumes ? 'Volumes ' : ''}${runs}` : `${chapters.length} chapters`
}

/** So much of a title says which work it is, and leaves room for the chapters. */
const TITLE_SHOWN = 60
/** What the file is called, without its ending. */
export const translationFileName = ({ language, title, chapters }: { language: LanguageId; title: string; chapters: readonly Called[] }): string =>
  `${[...title].slice(0, TITLE_SHOWN).join('').trim()} ${chaptersInShort(chapters)} ${languageOf(language).name}`

/* ---------- reading ---------- */

type Raw = Record<string, unknown>
const record = (value: unknown): Raw => (value && typeof value === 'object' && !Array.isArray(value) ? value as Raw : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const words = (value: unknown, most: number): string => [...cleanLine(typeof value === 'string' ? value.slice(0, 600) : value) ?? ''].slice(0, most).join('')
const within = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && value >= least && value <= most

const isTooLong = (texts: readonly string[]): boolean => texts.reduce((sum, text) => sum + text.length, 0) > FILE_LIMITS.letters
const shapesOf = (value: unknown, count: number): number[] => (Array.isArray(value) && value.length === count ? value.map((shape) => (within(shape, 0.002, 500) ? shape : 0)) : [])

/** A page is cut into parts of this many times its width, at most, before it is translated. No line is taller than that. */
const PART = 2.4
/** A page this many times taller than wide is a strip. */
const TALL = 2.2
/**
 * What is drawn over a page is kept in memory, so its boxes may only cover so much of it: all of a page, half of a strip.
 * Nothing that was translated comes near that.
 */
function roomOf(lines: TranslatedLine[], shape: number): TranslatedLine[] {
  const tall = shape > 0 && 1 / shape > TALL
  let room = tall ? 0.5 : 1
  return lines.slice(0, FILE_LIMITS.lines).filter(({ box: [left, top, right, bottom] }) => {
    const [width, height] = [right - left, bottom - top]
    if (width < 0.002 || (shape > 0 && height / shape > PART) || width * height > room + 1e-9) return false
    room -= width * height
    return true
  })
}

function readPages(raw: Raw, language: LanguageId): Pick<PagesInFile, 'kind' | 'translation' | 'shapes'> | null {
  if (!within(raw.pages, 1, 5000) || !Number.isInteger(raw.pages)) return null
  const translation = readTranslation({ version: 1, pageCount: raw.pages, pages: raw.lines }, raw.pages, language)
  if (!translation) return null
  const shapes = shapesOf(raw.shapes, raw.pages)
  if (isTooLong(Object.values(translation.pages).flatMap((lines) => lines.map(({ text }) => text)))) return null
  for (const [page, lines] of Object.entries(translation.pages)) translation.pages[page] = roomOf(lines.map(({ box, text }) => ({ box: [...box] as Box, text })), shapes[Number(page) - 1] ?? 0)
  return Object.values(translation.pages).some((lines) => lines.length) ? { kind: 'pages', translation, shapes } : null
}

function readText(raw: Raw, language: LanguageId): Pick<TextInFile, 'kind' | 'translation'> | null {
  const read = readNovelTranslation({ version: 1, count: raw.paragraphs, paragraphs: raw.text, marks: raw.marks }, language)
  if (!read) return null
  const paragraphs = Object.fromEntries(Object.entries(read.paragraphs).flatMap(([number, text]) => { const clean = cleanParagraph(text); return clean ? [[number, clean]] : [] }))
  const key = languageOf(language).key
  const names = Object.fromEntries(readNames(Object.entries(record(raw.names)).map(([name, written]) => ({ name, [key]: written })), undefined, language).map(({ name, written }) => [name, written]))
  return Object.keys(paragraphs).length && !isTooLong(Object.values(paragraphs)) ? { kind: 'text', translation: { ...read, paragraphs, names } } : null
}

function readChapter(value: unknown, language: LanguageId): FileChapter[] {
  const raw = record(value)
  const read = raw.kind === 'pages' ? readPages(raw, language) : raw.kind === 'text' ? readText(raw, language) : null
  if (!read) return []
  const url = publicAddress(raw.url)
  return [{ number: within(raw.number, 0, 1e6) ? raw.number : null, name: words(raw.name, FILE_LIMITS.name), ...(url ? { url } : {}), ...read }]
}

export function readTranslationFile(text: string): FileRead {
  const problem = (kind: FileProblem): FileRead => ({ ok: false, problem: kind })
  const plain = text.replace(/^\ufeff/, '')
  let raw: Raw
  try {
    raw = record(JSON.parse(plain))
  } catch {
    // Its first words are there, its end is not.
    return problem(plain.slice(0, 200).includes(`"${FORMAT}"`) ? 'damaged' : 'other')
  }
  if (raw.format !== FORMAT || !Number.isInteger(raw.version) || Number(raw.version) < 1) return problem('other')
  if (Number(raw.version) > VERSION || !isLanguageId(raw.language)) return problem('newer')
  const language = raw.language
  const chapters = list(raw.chapters).slice(0, FILE_LIMITS.chapters).flatMap((chapter) => readChapter(chapter, language))
  if (!chapters.length) return problem('empty')
  const site = record(raw.site)
  const url = publicAddress(site.url)
  return {
    ok: true,
    file: {
      language,
      title: words(raw.title, FILE_LIMITS.title),
      also: list(raw.also).slice(0, FILE_LIMITS.also).map((name) => words(name, FILE_LIMITS.title)).filter(Boolean),
      ...(within(raw.anilist, 1, 1e9) && Number.isInteger(raw.anilist) ? { anilist: raw.anilist } : {}),
      ...(isSourceId(site.id) && url ? { site: { id: site.id, url } } : {}),
      names: readNames(raw.names, NAMES_KEPT, language), chapters
    }
  }
}

/* ---------- between the window and the main process ---------- */

/** Under what the translation of a chapter is kept: its language, its file or its address, and how many pages it has; for a novel its own name (novelRefKey). */
export type KeptKey =
  | { kind: 'pages'; language: LanguageId; sourceUrl: string; pageCount?: number }
  | { kind: 'text'; language: LanguageId; chapter: string }

export interface KeptTranslation {
  /** Its pages, and how many of them are translated. Of a text the hundredths. */
  pages: number
  done: number
}
/** With so many of its paragraphs a text is whole: nobody translates the stars between two parts. */
export const MOST_OF_TEXT = 0.8

/** The chapters that go into a file; their translations are taken from what is kept. */
export interface SaveTranslations extends Omit<TranslationFile, 'chapters' | 'names'> {
  /** The title the names of the work are kept under. */
  work: string
  chapters: (ChapterInFile & { key: KeptKey; shapes: number[] })[]
}

/** Translations that belong to chapters here, and the names that came with them. */
export interface KeepTranslations {
  /** The language of the file they came in: they are kept under it, whatever the reader reads in now. */
  language: LanguageId
  work: string
  names: KnownName[]
  chapters: { key: KeptKey; translation: ChapterTranslation | NovelTranslation }[]
}

export interface TranslationFileApi {
  /** What is translated of these chapters; null for one that is not. */
  keptTranslations(keys: KeptKey[]): Promise<(KeptTranslation | null)[]>
  /** The addresses of a chapter's pages on its site, as far as they are known on this PC. */
  pagesHere(sourceId: SourceId, chapterUrl: string): Promise<string[] | null>
  /** Asks where to, and writes them into one file. Answers with its name, or null when somebody changed their mind. */
  saveTranslationFile(wish: SaveTranslations): Promise<string | null>
  /** Shows the file that was saved last in its folder. */
  showTranslationFile(): void
  /** Reads a file that was dropped, or asks which one. Null when somebody changed their mind. */
  openTranslationFile(path?: string): Promise<FileRead | null>
  keepTranslations(wish: KeepTranslations): Promise<void>
  /** Takes them out, and with them the names they brought. `others`: the chapters of the work that stay, with the names they have. */
  removeTranslations(keys: KeptKey[], work: string, others?: KeptKey[]): Promise<void>
}

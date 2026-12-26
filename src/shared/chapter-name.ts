import { arabicNumberAt, HAN_NUMBER, hanNumber } from './number-words'
import type { Chapter } from './types'

/**
 * One reading of a chapter's name, for files, folders, download folders and the
 * lists of sites alike, so the same chapter has the same number wherever it is
 * met. Tried on real names from Mihon, Suwayomi, Kotatsu, HakuNeko, FMD2,
 * gallery-dl, release groups, webtoons and Arabic teams (tests/chapter-name.test.ts).
 */
export interface ChapterName {
  /** The chapter's own number; null when the name has none ("Oneshot") or is a whole volume. */
  number: number | null
  season: number | null
  volume: number | null
  /** A piece of a chapter: 2 for "Chapter 12 Part 2" and for "12b". */
  part: number | null
  /** That piece as the name writes it: "Part 2" or "B". */
  piece: string | null
  /** "Special 3", "Side Story 4": counted on their own, never as chapter 3 or 4. */
  special: boolean
  /** The name says that this is a chapter: "Chapter 12", "Ep. 12", "الفصل ١٢", "#12", "S2E12". */
  said: boolean
  /** What stands before all of that: the title of the work, when the name has it. */
  title: string
  /** The 5 of "chapter-1-5": chapters 1 to 5, or 1.5 where a file of chapter 1 lies beside it (scan-rules.ts). */
  half?: number
  /** The numbers no word explains, each with what stands before it: which of them counts is often seen only beside other names (chapter-counter.ts). */
  plain: { value: number; before: string }[]
}

/** File endings a chapter or a book can have; the name is read without them. */
export const FILE_ENDING = /\.(?:pdf|cbz|zip|cbr|rar|cb7|7z|cbt|tar|epub|txt)$/i

const DIGITS = String.raw`0*(\d{1,5}(?:\.\d{1,3})?)(?!\d)`
/** Between a word and its number: ". ", ": ", "#", "No.", "رقم". */
const GAP = String.raw`[\s.:#\-–—]*(?:(?:no|nr|num|number|رقم)[\s.:]*)?`
/** An Arabic word as people draw it: stretched ("الفصـــل"), or with its vowel signs ("الفَصْل"). */
const loose = (word: string): string => [...word].map((letter) => String.raw`${letter}[\u0640\p{M}]*`).join('')
const ARABIC_WORDS = `(?:${loose('ال')})?(?:${loose('فصل')}|${loose('حلق')}[ةه]|${loose('شابتر')})|${loose('تشابتر')}`
/** The usual word in novels from Saudi Arabia and the Gulf. Beside "الفصل" it is a piece of that chapter. */
const ARABIC_PART = `(?:${loose('ال')})?${loose('بارت')}`
const WORDS = String.raw`chapters?|chapitres?|chap|chpt?|ch|[eé]pisodes?|episodio|epis|eps?|cap[ií]tulos?|capitolo|cap|kapitel|b[öo]l[üu]m|bab|ch[ưu][ơo]ng|rozdzia[łl]|глава|эпизод|${ARABIC_WORDS}|ตอนที่|ตอน|บทที่`
const CHAPTER = new RegExp([
  String.raw`(?<!\p{L})(?:${WORDS})${GAP}${DIGITS}`,
  String.raw`(?<!\p{L})c\.?${DIGITS}`,
  String.raw`(?<=s\d{1,2}\s?|^)e${DIGITS}`,
  String.raw`第\s*${DIGITS}\s*[話话回章節节]`, String.raw`제?\s*${DIGITS}\s*[화회話话]`,
  String.raw`${DIGITS}\s*\.?\s*(?:b[öo]l[üu]m|kapitel)(?!\p{L})`,
  String.raw`#\s*${DIGITS}`
].join('|'), 'iu')
/** "الفصل الثاني عشر", "第十二話" */
const CHAPTER_IN_WORDS = new RegExp(String.raw`(?<!\p{L})(?:${ARABIC_WORDS})\s+(?=\p{L})|第(${HAN_NUMBER})[話话回章]`, 'u')
/** "البارت 12", "البارت الثاني عشر" */
const PART = new RegExp(String.raw`(?<!\p{L})${ARABIC_PART}${GAP}[([]?${DIGITS}`, 'u')
const PART_IN_WORDS = new RegExp(String.raw`(?<!\p{L})${ARABIC_PART}\s+(?=\p{L})`, 'u')

const SEASON = /(?<![\p{L}\p{N}])(?:(?:season|saison|temporada|staffel|сезон|(?:ال)?موسم|시즌)[\s.:]*(\d{1,2})|s(\d{1,2}))(?=$|[^\p{L}\p{N}]|\s?e\d|\s?ep)|(?<!\d)(\d{1,2})(?:st|nd|rd|th)\s+season(?!\p{L})/iu
const SEASON_IN_WORDS = /(?<!\p{L})(?:ال)?موسم\s+(?=\p{L})/u
/** "Vol 1-3" and "Volumes 1 - 3" are three volumes; "Vol. 1 - 12" is chapter 12 of the first. */
const VOLUME = new RegExp(String.raw`(?<!\p{L})(?:volumes|vols)${GAP}(\d{1,3})\s?-\s?\d{1,3}(?!\d)|(?<!\p{L})(?:(?:volumen?|volumes?|vols?|tome|tomo|band|том|(?:ال)?مجلد|(?:ال)?جزء)${GAP}|v)(\d{1,3})(?:-\d{1,3})?(?=$|[^\p{L}\p{N}]|c)|第\s*(\d{1,3})\s*[巻卷]|(?<!\d)(\d{1,3})\s*권`, 'iu')
const VOLUME_IN_WORDS = /(?<!\p{L})(?:ال)?(?:مجلد|جزء)\s+(?=\p{L})/u

const SPECIAL = /(?<!\p{L})(?:specials?|extras?|bonus|omake|side ?stor(?:y|ies)|prologue|epilogue|sp(?=\d{1,3}(?![\p{L}\p{N}]))|خاص[ةه]?|إضافي[ةه]?|اضافي[ةه]?)(?!\p{L})/iu
/** What may stand between such a word and its number: "Special Episode 2". In "Special A - Ch 12" the word belongs to the title. */
const SPECIAL_COUNT = /^(?:[\s\p{P}]|chapters?|episodes?|stor(?:y|ies)|editions?|comics?|parts?|issue|chap|ch|eps?|no|فصل|حلق[ةه]|بارت)*$/iu
/** Things that lie beside chapters; a number in their name is a year or a count. */
const NOT_A_CHAPTER = /(?<!\p{L})(?:art ?book|fan ?book|data ?book|guide ?book|illustrations?|notice|calendar|one-?shots?|ون شوت)(?!\p{L})/iu
/** Before the first chapter. */
export const PROLOGUE = /^[\s\p{P}\d]*(?:prologue|prolog|prólogo|(?:ال)?مقدم[ةه]|(?:ال)?تمهيد|ال?برولوج)(?!\p{L})/iu
const PART_NEXT = /^[\s\-–—:,.([]*(?:part|pt|(?:ال)?(?:جزء|بارت))[\s.]*(\d{1,2})(?!\d)/iu
const DATE = /(?<!\d)(?:19|20)\d\d[-./]\d{1,2}[-./]\d{1,2}(?!\d)|(?<!\d)\d{1,2}[-./]\d{1,2}[-./](?:19|20)\d\d(?!\d)/g

/** Latin digits, a point for halves, plain spaces, no direction marks, no file ending. */
export function plainName(name: string): string {
  return name.replace(FILE_ENDING, '').replace(/½/g, '.5').normalize('NFKC')
    .replace(/[\u200b-\u200f\u061c\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/(?<=\d),(?=\d{3}(?!\d))/g, '').replace(/(?<=\d)[,٫](?=\d{1,2}(?!\d))/g, '.')
    .replace(/(?<=\d)_(?=\d(?![\p{L}\p{N}]))/gu, '.')
    .replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Without what stands in brackets: a group, a language, a date. */
export const withoutBrackets = (text: string): string => text.replace(/[[(【{][^\])】}]*[\])】}]/g, ' ').replace(/\s+/g, ' ').trim()
const tidyTitle = (text: string): string =>
  withoutBrackets(text).replace(/[._]+/g, ' ').replace(/[\s\-–—:,]+$/, '').replace(/^[\s\-–—:,]+/, '').replace(/\s+/g, ' ').trim()

/** The name without the title of its series, so that "Mob Psycho 100 Extra" is not chapter 100. */
function withoutSeries(text: string, series: string): string {
  const title = [...plainName(series).toLowerCase()].filter((sign) => /[\p{L}\p{N}]/u.test(sign))
  if (!title.length) return text
  let at = 0
  for (let index = 0; index < text.length; index++) {
    if (!/[\p{L}\p{N}]/u.test(text[index])) continue
    if (text[index].toLowerCase() !== title[at]) return text
    at++
    if (at < title.length) continue
    const rest = text.slice(index + 1)
    // "Gantz 12" in the folder "Gantz 1" goes on with the same number.
    return /^\d/.test(rest) && /\d$/.test(title.join('')) ? text : /[\p{L}\p{N}]/u.test(rest) ? rest.trim() : text
  }
  return text
}

const group = (match: RegExpExecArray | null): string | undefined => match?.slice(1).find((value) => value !== undefined)

/** A word such as "الموسم" with its number behind it, as digits or in words. */
function numberAfter(text: string, digits: RegExp, words: RegExp): { value: number; index: number; end: number } | null {
  const plain = digits.exec(text)
  if (plain) return { value: Number(group(plain)), index: plain.index, end: plain.index + plain[0].length }
  const said = words.exec(text)
  const spelled = said && arabicNumberAt(text.slice(said.index + said[0].length))
  return said && spelled ? { value: spelled.value, index: said.index, end: said.index + said[0].length + spelled.length } : null
}

function chapterIn(text: string): { value: number; index: number; end: number } | null {
  const plain = CHAPTER.exec(text)
  if (plain) return { value: Number(group(plain)), index: plain.index, end: plain.index + plain[0].length }
  const said = CHAPTER_IN_WORDS.exec(text)
  if (said?.[1]) return { value: hanNumber(said[1]), index: said.index, end: said.index + said[0].length }
  return (said ? numberAfter(text, /(?!)/, CHAPTER_IN_WORDS) : null) ?? numberAfter(text, PART, PART_IN_WORDS)
}

interface Place { value: number; index: number; end: number }

/** The numbers that no word explains, in order: "7" and "12" in "7 Seeds 12". A year behind a title is a date, when there is another number. */
function plainNumbers(text: string): Place[] {
  const all = [...text.matchAll(/(?<![\p{L}\p{N}]|\d\.)(\d{1,5}(?:\.\d{1,3})?)(?![\p{L}\p{N}%])/gu)].map((match): Place => ({ value: Number(match[1]), index: match.index, end: match.index + match[0].length }))
  const others = /\p{L}/u.test(text) ? all.filter((place) => !isYear(text, place)) : all
  return others.length ? others : all
}
const isYear = (text: string, { index, end }: Place): boolean => /^(?:19[5-9]|20\d)\d$/.test(text.slice(index, end))

/** Which of them counts the chapters, when only this one name is known: "012", "354 - Title", "One Piece 1100 (Digital)". */
function likelyNumber(text: string, numbers: Place[]): Place | null {
  if (!numbers.length) return null
  // "012" was written by a program that counts chapters; then "3 - Title" at the start; then the last number of all.
  const padded = numbers.filter(({ index }) => /^0\d/.test(text.slice(index))).pop()
  if (padded) return padded
  const [first] = numbers
  if (!text.slice(0, first.index).trim() && /^\s*[-–—:]\s/.test(text.slice(first.end))) return first
  const last = numbers[numbers.length - 1]
  return isYear(text, last) && /\p{L}/u.test(text) ? null : last
}

/** Digits that are glued to letters: "JJK12", "12ar", "ناروتو12". They count when there is nothing else, but not sizes and the signs a program put behind the name. */
function gluedNumber(text: string): Place | null {
  const plain = text.replace(/\s(?=[a-f]*\d)(?=\d*[a-f])[\da-f]{6}$/, (sign) => ' '.repeat(sign.length))
  const match = [...plain.matchAll(/(?<![\d.])(\d{1,4}(?:\.\d{1,2})?)(?![\d%])(?!(?:p|px|dpi|k|[kmg]b)(?!\p{L}))/giu)]
    .filter(({ 0: digits, index }) => /\p{L}$/u.test(plain.slice(0, index)) || /^\p{L}/u.test(plain.slice(index + digits.length))).pop()
  return match ? { value: Number(match[1]), index: match.index, end: match.index + match[0].length } : null
}

/** A name taken apart, before it is decided which number counts. */
interface Parts {
  whole: string
  /** Without what stands in brackets, unless the only number is there: "One Piece [1100]". */
  text: string
  chapter: Place | null
  chapterInAll: Place | null
  season: Place | null
  volume: Place | null
  /** The text without dates, versions, the season and the volume. Everything stands where it was. */
  body: string
  numbers: Place[]
}

function takeApart(name: string, series: string): Parts {
  const whole = withoutSeries(plainName(name), series)
  const outside = withoutBrackets(whole)
  const text = /\d/.test(outside) || !/\d/.test(whole) ? outside : whole.replace(/[[\](){}【】]/g, ' ')
  const chapter = chapterIn(text)
  // "Chapter 200 [Season 1 End]" is not in season 1: only what comes before the number counts.
  const chapterAt = chapter?.index ?? Infinity
  const seasonHere = numberAfter(text, SEASON, SEASON_IN_WORDS)
  const season = seasonHere && seasonHere.index < chapterAt ? seasonHere : null
  const volumeHere = numberAfter(text, VOLUME, VOLUME_IN_WORDS)
  // "012v2" is a second version, not volume 2; "Mob Psycho 100 v02" is a volume.
  const isVersion = volumeHere && /\d\s?$/.test(text.slice(0, volumeHere.index)) && /^v[1-9]$/i.test(text.slice(volumeHere.index, volumeHere.end))
  const volume = volumeHere && volumeHere.index < chapterAt && !isVersion ? volumeHere : null
  let body = ''
  let numbers: Place[] = []
  if (!chapter && !NOT_A_CHAPTER.test(text)) {
    // Blanks of the same length keep every place in the text where it was.
    const blank = (match: string) => ' '.repeat(match.length)
    body = text.replace(DATE, blank).replace(/(?<=\d)\s?v\d{1,2}(?!\d)/gi, blank).replace(/(?<=\d)-\d+(?!\d)/g, blank).replace(/(?<=\d)\s(?:of|من)\s\d{1,4}(?!\d)/giu, blank)
    for (const known of [season, volume]) if (known) body = body.slice(0, known.index) + ' '.repeat(known.end - known.index) + body.slice(known.end)
    // "Berserk 364 Part 2"
    const pieces = body.replace(/(?<=\d)[\s\-–—,([]+(?:part|pt|(?:ال)?جزء)[\s.]*\d{1,2}(?!\d)/giu, blank)
    numbers = plainNumbers(pieces)
    if (!numbers.length) numbers = plainNumbers(body)
    // "Mob Psycho 100 v01": what stands before the volume belongs to the title, unless a program wrote it ("012") or nothing is in front of it.
    if (volume) numbers = numbers.filter(({ index }) => index > volume.index || /^0\d/.test(body.slice(index)) || !/[\p{L}\p{N}]/u.test(body.slice(0, index)))
  }
  return { whole, text, chapter, chapterInAll: chapterIn(whole), season, volume, body, numbers }
}

/**
 * `series` is the name of the folder the file lies in, when it is the series' own.
 * `counter` says which of the numbers without a word counts the chapters, when the
 * names beside this one have shown it.
 */
export function readChapterName(name: string, series = '', counter?: number): ChapterName {
  const { whole, text, chapter, chapterInAll, season, volume, body, numbers } = takeApart(name, series)
  const result: ChapterName = {
    number: null, season: null, volume: volume?.value ?? null, part: null, piece: null, special: false, said: chapter !== null, title: '',
    plain: numbers.map(({ value, index }) => ({ value, before: body.slice(0, index).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') }))
  }
  const inBrackets = season ? null : numberAfter(whole, SEASON, SEASON_IN_WORDS)
  result.season = season?.value ?? (inBrackets && inBrackets.index < (chapterInAll?.index ?? Infinity) ? inBrackets.value : null)

  let found = chapter ?? (counter === undefined ? null : numbers[counter]) ?? likelyNumber(body, numbers)
  if (!found && !volume && body) {
    // "0B - The Brand": chapter 0, piece B.
    const lettered = /^\s*(\d{1,4})(?=[a-z](?![\p{L}\p{N}]))/iu.exec(body)
    found = lettered ? { value: Number(lettered[1]), index: lettered[0].length - lettered[1].length, end: lettered[0].length } : gluedNumber(body)
  }
  if (found) {
    result.number = found.value
    // "Chapter 12 (Part 2)": what stands in brackets counts here.
    const after = chapter && chapterInAll?.value === chapter.value ? whole.slice(chapterInAll.end) : text.slice(found.end)
    const half = Number.isInteger(found.value) ? /^-(\d)(?![\d.])/.exec(after) : null
    const part = PART_NEXT.exec(after)
    const letter = /^([a-z])(?![\p{L}\p{N}])/iu.exec(after)
    if (half && Number(half[1]) > found.value) result.half = Number(half[1])
    if (half && Number(half[1]) > 0 && Number(half[1]) <= found.value) result.number = Number(`${found.value}.${half[1]}`) // "12-5"; "12-13" is a range
    else if (part) { result.part = Number(part[1]); result.piece = `Part ${result.part}` }
    else if (letter) { result.piece = letter[1].toUpperCase(); result.part = result.piece.charCodeAt(0) - 64 }
  }
  const special = SPECIAL.exec(text)
  result.special = !!special && (!found || (special.index < found.end && SPECIAL_COUNT.test(text.slice(special.index + special[0].length, found.index))))
  const start = Math.min(found?.index ?? Infinity, season?.index ?? Infinity, volume?.index ?? Infinity, result.special ? special!.index : Infinity)
  result.title = tidyTitle(Number.isFinite(start) ? text.slice(0, start) : text)
  return result
}

const beginsWithNumber = (title: string): boolean => /^\D{0,2}\d/.test(title.normalize('NFKC'))

/** The number a chapter's name begins with: "Chapter 12: Home", "الفصل ١٢", "12. Home". Null for a piece of one, and for a name that only has a number in it. */
export function saidNumber(title: string): number | null {
  const read = readChapterName(title)
  if (read.number === null || read.special || read.season !== null || !(read.said || beginsWithNumber(title))) return null
  return Number.isInteger(read.number) && read.part === null ? read.number : null
}

/** A chapter of a book on this PC. Those of a site have an address, and the number the site gives them. */
export const isOfBook = ({ kind, file }: Pick<Chapter, 'kind' | 'file'>): boolean => kind === 'text' && !/^https?:\/\//i.test(file)

/**
 * The number people know a chapter by. In a book `number` is the chapter's place in the row of all its volumes: the
 * fifteenth is "Chapter 1" of the second one, and a prologue is 0.01. There only the name says it. Null when none does.
 */
export function calledNumber(chapter: Pick<Chapter, 'kind' | 'file' | 'label' | 'number'>): number | null {
  if (!isOfBook(chapter)) return Number.isFinite(chapter.number) ? chapter.number : null
  const read = readChapterName(chapter.label)
  return read.part === null && !read.special && (read.said || beginsWithNumber(chapter.label)) ? read.number : null
}

/** "Volume 3", "Berserk v03 (Digital)": a whole volume in one file. */
export const isWholeVolume = (name: ChapterName): boolean => name.volume !== null && name.number === null && !name.special
/** Does it say of what it is a chapter or a volume: "Berserk - Chapter 5", not "Chapter 5" and not "Look Back"? */
export const namesItsWork = (name: ChapterName): boolean => !!name.title && (name.said || isWholeVolume(name))

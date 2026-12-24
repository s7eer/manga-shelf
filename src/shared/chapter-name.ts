import { arabicNumberAt, HAN_NUMBER, hanNumber } from './number-words'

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
}

/** File endings a chapter or a book can have; the name is read without them. */
export const FILE_ENDING = /\.(?:pdf|cbz|zip|cbr|rar|cb7|7z|cbt|tar|epub|txt)$/i

const DIGITS = String.raw`0*(\d{1,5}(?:\.\d{1,3})?)(?!\d)`
/** Between a word and its number: ". ", ": ", "#", "No.", "رقم". */
const GAP = String.raw`[\s.:#\-–—]*(?:(?:no|nr|num|number|رقم)[\s.:]*)?`
const WORDS = String.raw`chapters?|chapitres?|chap|chpt?|ch|[eé]pisodes?|episodio|epis|eps?|cap[ií]tulos?|capitolo|cap|kapitel|b[öo]l[üu]m|bab|ch[ưu][ơo]ng|rozdzia[łl]|глава|эпизод|(?:ال)?فصل|(?:ال)?حلق[ةه]|(?:ال)?شابتر|تشابتر|ตอนที่|ตอน|บทที่`
const CHAPTER = new RegExp([
  String.raw`(?<!\p{L})(?:${WORDS})${GAP}${DIGITS}`,
  String.raw`(?<!\p{L})c\.?${DIGITS}`,
  String.raw`(?<=s\d{1,2}\s?|^)e${DIGITS}`,
  String.raw`第\s*${DIGITS}\s*[話话回章節节]`, String.raw`제?\s*${DIGITS}\s*[화회話话]`,
  String.raw`${DIGITS}\s*\.?\s*(?:b[öo]l[üu]m|kapitel)(?!\p{L})`,
  String.raw`#\s*${DIGITS}`
].join('|'), 'iu')
/** "الفصل الثاني عشر", "第十二話" */
const CHAPTER_IN_WORDS = new RegExp(String.raw`(?<!\p{L})(?:ال)?(?:فصل|حلق[ةه]|شابتر)\s+(?=\p{L})|第(${HAN_NUMBER})[話话回章]`, 'u')

const SEASON = /(?<![\p{L}\p{N}])(?:(?:season|saison|temporada|staffel|сезон|(?:ال)?موسم|시즌)[\s.:]*(\d{1,2})|s(\d{1,2}))(?=$|[^\p{L}\p{N}]|\s?e\d|\s?ep)|(?<!\d)(\d{1,2})(?:st|nd|rd|th)\s+season(?!\p{L})/iu
const SEASON_IN_WORDS = /(?<!\p{L})(?:ال)?موسم\s+(?=\p{L})/u
const VOLUME = new RegExp(String.raw`(?<!\p{L})(?:(?:volumen?|volumes?|vols?|tome|tomo|band|том|(?:ال)?مجلد|(?:ال)?جزء)${GAP}|v)(\d{1,3})(?:\s?-\s?\d{1,3})?(?=$|[^\p{L}\p{N}]|c)|第\s*(\d{1,3})\s*[巻卷]|(?<!\d)(\d{1,3})\s*권`, 'iu')
const VOLUME_IN_WORDS = /(?<!\p{L})(?:ال)?(?:مجلد|جزء)\s+(?=\p{L})/u

const SPECIAL = /(?<!\p{L})(?:specials?|extras?|bonus|omake|side ?stor(?:y|ies)|prologue|epilogue|خاص[ةه]?|إضافي[ةه]?|اضافي[ةه]?)(?!\p{L})/iu
/** Things that lie beside chapters; a number in their name is a year or a count. */
const NOT_A_CHAPTER = /(?<!\p{L})(?:art ?book|fan ?book|data ?book|guide ?book|illustrations?|notice|calendar|one-?shots?|ون شوت)(?!\p{L})/iu
/** Before the first chapter. */
export const PROLOGUE = /^[\s\p{P}\d]*(?:prologue|prolog|prólogo|(?:ال)?مقدم[ةه]|(?:ال)?تمهيد|ال?برولوج)(?!\p{L})/iu
const PART_NEXT = /^[\s\-–—:,.([]*(?:part|pt|(?:ال)?جزء)[\s.]*(\d{1,2})(?!\d)/iu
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
  return said ? numberAfter(text, /(?!)/, CHAPTER_IN_WORDS) : null
}

/** A number that no word explains: "012", "354 - Title", "One Piece 1100 (Digital)". */
function bareNumber(text: string): { value: number; index: number; end: number } | null {
  const numbers = [...text.matchAll(/(?<![\p{L}\p{N}]|\d\.)(\d{1,5}(?:\.\d{1,3})?)(?![\p{L}\p{N}%])/gu)]
  if (!numbers.length) return null
  const at = (match: RegExpMatchArray) => ({ value: Number(match[1]), index: match.index!, end: match.index! + match[0].length })
  // "012" was written by a program that counts chapters; then "3 - Title" at the start; then the last number of all.
  const padded = numbers.filter((match) => /^0\d/.test(match[1])).pop()
  if (padded) return at(padded)
  const first = numbers[0]
  if (!text.slice(0, first.index).trim() && /^\s*[-–—:]\s/.test(text.slice(first.index! + first[0].length))) return at(first)
  const last = numbers[numbers.length - 1]
  // A year behind a title is a date, not chapter 2020.
  if (/^(?:19[5-9]|20)\d\d?$/.test(last[1]) && last[1].length === 4 && /\p{L}/u.test(text)) {
    const other = numbers.filter((match) => !/^(?:19|20)\d\d$/.test(match[1])).pop()
    return other ? at(other) : null
  }
  return at(last)
}

/** `series` is the name of the folder the file lies in, when it is the series' own. */
export function readChapterName(name: string, series = ''): ChapterName {
  const whole = withoutSeries(plainName(name), series)
  const outside = withoutBrackets(whole)
  // What stands in brackets is a group or a date, unless the number is only there: "One Piece [1100]".
  const text = /\d/.test(outside) || !/\d/.test(whole) ? outside : whole.replace(/[[\](){}【】]/g, ' ')
  const result: ChapterName = { number: null, season: null, volume: null, part: null, piece: null, special: false, said: false, title: '' }

  const chapter = chapterIn(text)
  const chapterInAll = chapterIn(whole)
  // "Chapter 200 [Season 1 End]" is not in season 1: only what comes before the number counts.
  const chapterAt = chapter?.index ?? Infinity
  const seasonHere = numberAfter(text, SEASON, SEASON_IN_WORDS)
  const season = seasonHere && seasonHere.index < chapterAt ? seasonHere : null
  const inBrackets = season ? null : numberAfter(whole, SEASON, SEASON_IN_WORDS)
  result.season = season?.value ?? (inBrackets && inBrackets.index < (chapterInAll?.index ?? Infinity) ? inBrackets.value : null)
  const volumeHere = numberAfter(text, VOLUME, VOLUME_IN_WORDS)
  // "012v2" is a second version, not volume 2.
  const volume = volumeHere && volumeHere.index < chapterAt && !/\d\s?$/.test(text.slice(0, volumeHere.index)) ? volumeHere : null
  result.volume = volume?.value ?? null

  let found = chapter
  let body = text
  if (!found && !NOT_A_CHAPTER.test(text)) {
    // Blanks of the same length keep every place in the text where it was.
    const blank = (match: string) => ' '.repeat(match.length)
    body = text.replace(DATE, blank).replace(/(?<=\d)\s?v\d{1,2}(?!\d)/gi, blank).replace(/(?<=\d)-\d{2,}(?!\d)/g, blank)
    for (const known of [season, volume]) if (known) body = body.slice(0, known.index) + ' '.repeat(known.end - known.index) + body.slice(known.end)
    // "Berserk 364 Part 2"
    const pieces = body.replace(/(?<=\d)[\s\-–—,([]+(?:part|pt|(?:ال)?جزء)[\s.]*\d{1,2}(?!\d)/giu, blank)
    found = bareNumber(pieces) ?? bareNumber(body)
    if (!found) {
      // "0B - The Brand": chapter 0, piece B.
      const lettered = /^\s*(\d{1,4})(?=[a-z](?![\p{L}\p{N}]))/iu.exec(body)
      if (lettered) found = { value: Number(lettered[1]), index: lettered[0].length - lettered[1].length, end: lettered[0].length }
    }
  }
  result.said = chapter !== null
  if (found) {
    result.number = found.value
    // "Chapter 12 (Part 2)": what stands in brackets counts here.
    const after = chapter && chapterInAll?.value === chapter.value ? whole.slice(chapterInAll.end) : text.slice(found.end)
    const half = Number.isInteger(found.value) ? /^-(\d)(?![\d.])/.exec(after) : null
    const part = PART_NEXT.exec(after)
    const letter = /^([a-z])(?![\p{L}\p{N}])/iu.exec(after)
    if (half && Number(half[1]) > 0 && Number(half[1]) <= found.value) result.number = Number(`${found.value}.${half[1]}`) // "12-5"; "12-13" is a range
    else if (part) { result.part = Number(part[1]); result.piece = `Part ${result.part}` }
    else if (letter) { result.piece = letter[1].toUpperCase(); result.part = result.piece.charCodeAt(0) - 64 }
  }
  const special = SPECIAL.exec(text)
  result.special = !!special && special.index < (found ? found.end : Infinity)
  const start = Math.min(chapterAt, found?.index ?? Infinity, season?.index ?? Infinity, volume?.index ?? Infinity, special?.index ?? Infinity)
  result.title = tidyTitle(Number.isFinite(start) ? text.slice(0, start) : text)
  return result
}

/** "Volume 3", "Berserk v03 (Digital)": a whole volume in one file. */
export const isWholeVolume = (name: ChapterName): boolean => name.volume !== null && name.number === null && !name.special

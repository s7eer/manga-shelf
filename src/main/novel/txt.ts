import { createHash } from 'node:crypto'
import { directionOf, NOVEL_LIMITS, type NovelBlock, type NovelText } from '../../shared/novel'
import { arabicNumberAt, HAN_NUMBER } from '../../shared/number-words'

/**
 * Reads plain text files as novels: which letters it is written in, where its
 * chapters begin, and what a paragraph is. None of the three is said in the
 * file. Old Arabic texts are in windows-1256: for twenty years that was what
 * Windows' Notepad wrote.
 */
export interface TxtChapter {
  id: string
  title: string
  /** From this character of the text up to that one. */
  start: number
  end: number
}

export interface TxtBook {
  text: string
  chapters: TxtChapter[]
}

/* ---------- letters ---------- */

const ARABIC = /[\u0621-\u064a]/g
/** Short words every Arabic text has. In the wrong alphabet there are letters, but never these. */
const WORDS = /(?:^|[\s،.؛:!؟"«»()\-])(?:من|في|على|إلى|الى|أن|ان|لا|ما|هذا|هذه|التي|الذي|كان|قال|عن|لم|هو|هي|كل|بعد|ثم|حتى|مع|لقد|كانت|أنا|يا)(?=$|[\s،.؛:!؟"«»()\-])/g
/** What reading with the wrong alphabet leaves behind. */
const RUBBISH = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\ufffd¤¥¦§¬¶·¸¹º¼½¾]/g // eslint-disable-line no-control-regex

function arabicScore(text: string): number {
  const sample = text.slice(0, 20_000)
  const count = (pattern: RegExp): number => sample.match(pattern)?.length ?? 0
  return (count(ARABIC) + count(WORDS) * 40 - count(RUBBISH) * 4) / Math.max(1, sample.length)
}

/** UTF-16 without a mark: nearly every second byte is the same, 0 for Latin letters and 6 for Arabic ones. */
function utf16Without(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const sample = bytes.subarray(0, 4000)
  const pairs = Math.max(1, sample.length >> 1)
  let even = 0
  let odd = 0
  for (let at = 0; at + 1 < sample.length; at += 2) {
    if (sample[at] === 6 || sample[at] === 0) even++
    if (sample[at + 1] === 6 || sample[at + 1] === 0) odd++
  }
  if (odd / pairs > 0.8 && even / pairs < 0.4) return 'utf-16le'
  return even / pairs > 0.8 && odd / pairs < 0.4 ? 'utf-16be' : null
}

export function decodeTxt(bytes: Uint8Array): string {
  const read = (encoding: string): string => new TextDecoder(encoding).decode(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return read('utf-16le')
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return read('utf-16be')
  const wide = utf16Without(bytes)
  if (wide) return read(wide)
  // Text in another alphabet is almost never valid UTF-8. A letter that was cut in two at the end is forgiven.
  const utf8 = read('utf-8')
  let broken = 0
  for (let at = utf8.indexOf('\ufffd'); at >= 0; at = utf8.indexOf('\ufffd', at + 1)) broken++
  if (broken <= utf8.length * 0.002) return utf8
  const arabic = (['windows-1256', 'iso-8859-6'] as const).map(read).sort((a, b) => arabicScore(b) - arabicScore(a))[0]
  return arabicScore(arabic) > 0.15 ? arabic : read('windows-1252')
}

/* ---------- chapters ---------- */

const DIGITS = String.raw`[\d\u0660-\u0669\u06f0-\u06f9]{1,4}(?:[.,]\d{1,2})?`
const ROMAN = String.raw`(?=[ivxlc])(?:xc|xl|l?x{0,4})(?:ix|iv|v?i{0,4})(?![a-z])`
const ENGLISH_NUMBER = String.raw`(?:(${DIGITS})|${ROMAN}|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|the)\b(?:-[a-z]+)?)`
/** "Chapter 12: Title", "Part One", "Vol. 3". */
const ENGLISH_HEADING = new RegExp(String.raw`^(?:chapter|chap\.?|ch\.?|part|book|volume|vol\.|episode|ep\.|act)\s*#?\s*${ENGLISH_NUMBER}`, 'i')
/** "Prologue", "Epilogue: Home", "Extra 2". */
const ENGLISH_NAMED = /^(?:(?:prologue|epilogue)(?!\p{L}).{0,60}|(?:interlude|intermission|afterword|foreword|preface|introduction|side story|extra|special)(?:\s+\d+)?(?:\s*[:\-–—].{0,60})?)$/iu
/** "الفصل ١٢: العودة", "الفصل الثاني عشر", "الجزء الأول", "المقدمة". */
const ARABIC_HEADING = new RegExp(String.raw`^(?:ال)?(?:(فصل|حلق[ةه])|جزء|باب|مجلد|كتاب)\s*(?:رقم)?\s*[:\-–]?\s*(${DIGITS})?`)
const ARABIC_NAMED = /^(?:ال)?(?:مقدم[ةه]|تمهيد|خاتم[ةه]|توطئ[ةه]|استهلال|فصل (?:إضافي|اضافي|خاص|تمهيدي))(?:\s*[:\-–].{0,60})?$/
const HAN_HEADING = new RegExp(`^第\\s*(?:\\d{1,4}|${HAN_NUMBER})\\s*[章話话回節节].{0,60}$`)
const BARE_NUMBER = new RegExp(String.raw`^[\s#*=\-–—.([]*${DIGITS}[\s#*=\-–—.):\]]*$`)
/** "3. The Bay". Lists look like that too, so these only count when they go up one by one. */
const NUMBERED_TITLE = new RegExp(String.raw`^${DIGITS}\s*[.):\-–—]\s+\S.{0,60}$`)
const SENTENCE_END = /[.!?؟…:؛"”»')\]。！？」』*]$/
const LONGEST_HEADING = 90
/** A heading has text behind it. A list of headings without any is the contents page. */
const SHORTEST_CHAPTER = 250

/** Is `line` a heading? `before` is the line above it. */
function isHeading(line: string, before: string): boolean {
  if (line.length > LONGEST_HEADING) return false
  const text = line.replace(/^[\s#*=\-–—_~[\]「【]+/, '').replace(/[\s#*=\-–—_~」】]+$/, '')
  return HAN_HEADING.test(text) || ARABIC_NAMED.test(text) || isArabicHeading(text) || isEnglishHeading(text, before)
}

/** "الجزء الأكبر من الناس" begins like a heading; a number has to follow. A "باب" is a door as well, so nothing long may stand behind its number. */
function isArabicHeading(text: string): boolean {
  const match = ARABIC_HEADING.exec(text)
  if (!match || /[.؟!]$/.test(text)) return false
  const rest = text.slice(match[0].length)
  const spelled = match[2] === undefined ? arabicNumberAt(rest)?.length : 0
  if (spelled === undefined) return false
  const title = rest.slice(spelled).trim()
  return match[1] !== undefined || /^[:\-–—،(]/.test(title) || title.split(' ').length <= 3
}

/**
 * A heading in a text that is broken after every seventy letters must not be
 * mixed up with a line that happens to begin with "part I believed him" or
 * "Chapter 12 of the first volume".
 */
function isEnglishHeading(text: string, before: string): boolean {
  if (before.length > 40 && !SENTENCE_END.test(before)) return false
  const capital = /^\p{Lu}/u.test(text)
  if (ENGLISH_NAMED.test(text)) return capital || !/\s/.test(text)
  const match = ENGLISH_HEADING.exec(text)
  if (!match) return false
  const digits = match[1] !== undefined
  const rest = text.slice(match[0].length)
  // "chapter 12", "Part II: The Road"
  if (/^\s*(?:[:\-–—|]|[.)]?$)/.test(rest)) return capital || digits
  // "Part one of the plan was easy." is a sentence.
  const sentence = /[.!?؟،,]$/.test(text) && text.split(' ').length > 4
  return capital && !sentence && (digits || /^[.)]?\s+\p{Lu}/u.test(rest))
}

interface TextLine {
  start: number
  text: string
}

function linesOf(text: string): TextLine[] {
  const lines: TextLine[] = []
  for (let at = 0; at <= text.length;) {
    const end = text.indexOf('\n', at)
    const stop = end < 0 ? text.length : end
    lines.push({ start: at, text: text.slice(at, stop).trim() })
    if (end < 0) break
    at = end + 1
  }
  return lines
}

const tidyTitle = (line: string): string => line.replace(/^[\s#*=\-–—_~]+|[\s#*=\-–—_~]+$/g, '').replace(/\s+/g, ' ')

/** Lines that begin with a number, with a blank line above each, when they count up one by one. */
function countedLines(lines: TextLine[], kind: RegExp): TextLine[] | null {
  const found = lines.filter((line, index) => kind.test(line.text) && !lines[index - 1]?.text)
  const values = found.map((line) => parseInt(line.text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) % 16)).replace(/^\D+/, ''), 10))
  return found.length >= 3 && values.every((value, index) => index === 0 || value === values[index - 1] + 1) ? found : null
}

function chaptersOf(text: string): TxtChapter[] {
  const lines = linesOf(text)
  let heads = lines.filter((line, index) => line.text && isHeading(line.text, lines[index - 1]?.text ?? ''))
  if (heads.length < 2) heads = countedLines(lines, BARE_NUMBER) ?? countedLines(lines, NUMBERED_TITLE) ?? heads
  const real = heads.filter((head, index) => (heads[index + 1]?.start ?? text.length) - head.start > SHORTEST_CHAPTER)
  if (real.length >= 2) {
    const chapters = real.map((head, index): TxtChapter => ({ id: '', title: tidyTitle(head.text), start: head.start, end: real[index + 1]?.start ?? text.length }))
    // Words before the first heading are worth a chapter when there are enough of them.
    if (real[0].start > SHORTEST_CHAPTER * 2) chapters.unshift({ id: '', title: '', start: 0, end: real[0].start })
    else chapters[0].start = 0
    return withIds(chapters)
  }
  return withIds(evenParts(text))
}

/** A chapter goes by its heading, so a book that grows keeps the places in it. The same heading twice is counted. */
function withIds(chapters: TxtChapter[]): TxtChapter[] {
  const times = new Map<string, number>()
  return chapters.slice(0, NOVEL_LIMITS.chaptersPerBook).map((chapter) => {
    const name = chapter.title ? createHash('sha1').update(chapter.title.normalize('NFKC').toLowerCase()).digest('hex').slice(0, 10) : 'part'
    const count = (times.get(name) ?? 0) + 1
    times.set(name, count)
    return { ...chapter, id: count > 1 || name === 'part' ? `${name}-${count}` : name }
  })
}

const PART_SIZE = 18_000

/** No headings: parts of about the same length, cut where a paragraph ends. */
function evenParts(text: string): TxtChapter[] {
  if (text.length < PART_SIZE * 1.5) return [{ id: '', title: '', start: 0, end: text.length }]
  const parts: TxtChapter[] = []
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + PART_SIZE)
    if (text.length - end < PART_SIZE / 3) end = text.length
    if (end < text.length) {
      const gap = text.indexOf('\n\n', end)
      const line = text.indexOf('\n', end)
      const space = text.indexOf(' ', end)
      end = gap >= 0 && gap - end < PART_SIZE / 3 ? gap : line >= 0 && line - end < PART_SIZE / 3 ? line : space >= 0 ? space : text.length
    }
    parts.push({ id: '', title: '', start, end })
    start = end
  }
  return parts
}

export function openTxt(bytes: Uint8Array): TxtBook {
  // Blanks before the end of a line go line by line: a pattern that looks for them takes minutes on a file full of blanks.
  const text = decodeTxt(bytes).replace(/^\ufeff/, '').replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n')
  return { text, chapters: chaptersOf(text) }
}

/* ---------- paragraphs ---------- */

const PAUSE = /^(?:[*•·◇◆○●□■☆★※⁂~\-–—_=#]\s*){1,40}$/u

/**
 * Some files keep a paragraph on one line, others break it after every 70
 * letters and leave a blank line between paragraphs. In the second kind most
 * lines end in the middle of a sentence.
 */
function isWrapped(lines: string[]): boolean {
  let inner = 0
  let open = 0
  for (const [index, line] of lines.entries()) {
    if (!line || !lines[index + 1]) continue
    inner++
    if (!SENTENCE_END.test(line) && line.length > 30 && line.length < 130) open++
  }
  return inner >= 4 && open / inner > 0.6
}

export function readTxtChapter(book: TxtBook, chapter: TxtChapter): NovelText {
  const part = book.text.slice(chapter.start, chapter.end)
  const lines = part.split('\n').map((line) => line.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()) // eslint-disable-line no-control-regex
  const wrapped = isWrapped(lines)
  const blocks: NovelBlock[] = []
  let open = ''
  const close = (): void => {
    for (let at = 0; at < open.length; at += NOVEL_LIMITS.blockChars) blocks.push({ k: 'p', t: open.slice(at, at + NOVEL_LIMITS.blockChars) })
    open = ''
  }
  let titled = !chapter.title
  for (const line of lines) {
    if (blocks.length >= NOVEL_LIMITS.blocksPerChapter) break
    if (!line) { close(); continue }
    if (!titled && tidyTitle(line) === chapter.title) { close(); blocks.push({ k: 'h', t: chapter.title }); titled = true; continue }
    if (PAUSE.test(line)) {
      close()
      if (blocks.length && blocks[blocks.length - 1].k !== 'break') blocks.push({ k: 'break' })
      continue
    }
    if (!wrapped) { open = line; close(); continue }
    // A word that was divided at the end of a line grows together again.
    open = /\p{Ll}-$/u.test(open) && /^\p{Ll}/u.test(line) ? open.slice(0, -1) + line : open ? `${open} ${line}` : line
  }
  close()
  while (blocks.length && blocks[blocks.length - 1].k === 'break') blocks.pop()
  return { title: chapter.title, blocks, lang: null, dir: directionOf(part) }
}

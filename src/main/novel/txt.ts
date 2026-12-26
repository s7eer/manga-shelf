import { createHash } from 'node:crypto'
import { directionOf, NOVEL_LIMITS, type NovelBlock, type NovelText } from '../../shared/novel'
import { oldAlphabet } from './alphabets'
import { bareHeading, BARE_NUMBER, countOf, isHeading, isOtherHeading, isUpper, NUMBERED_TITLE, SENTENCE_END } from './headings'
import { EASTERN, pieces } from './line'
import { withoutWalls } from './walls'

/**
 * Reads plain text files as novels: which letters it is written in, where its
 * chapters begin, and what a paragraph is. None of the three is said in the
 * file. Old Arabic texts are in windows-1256: for twenty years that was what
 * Windows' Notepad wrote. Other languages had alphabets of their own (alphabets.ts).
 */
export interface TxtChapter {
  id: string
  title: string
  /** From this character of the text up to that one. */
  start: number
  end: number
  /** Where its heading stands: more can lie above that. */
  at: number
  /** Up to 1.9.5 the file was cut in other places: the chapter of then in which this one begins. Not where it has the id of then itself. */
  was?: string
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
  // Text in another alphabet is almost never valid UTF-8. A file that was cut or damaged has all its other letters.
  const utf8 = read('utf-8')
  let broken = 0
  for (let at = utf8.indexOf('\ufffd'); at >= 0; at = utf8.indexOf('\ufffd', at + 1)) broken++
  if (!broken || (utf8.match(/[^\u0000-\u007f\ufffd]/g)?.length ?? 0) > broken * 2) return utf8 // eslint-disable-line no-control-regex
  const arabic = (['windows-1256', 'iso-8859-6'] as const).map(read).sort((a, b) => arabicScore(b) - arabicScore(a))[0]
  if (arabicScore(arabic) > 0.6 && (arabic.slice(0, 20_000).match(WORDS)?.length ?? 0) >= 3) return arabic
  const old = oldAlphabet(bytes)
  if (old) return read(old)
  return arabicScore(arabic) > 0.15 ? arabic : read('windows-1252')
}

/* ---------- chapters ---------- */

/** A heading has text behind it. A list of headings without any is the contents page. */
const SHORTEST_CHAPTER = 250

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

/** The headings among the lines, or, where there are none, the lines that only count. */
function headsAmong(lines: TextLine[], isHead: (line: TextLine, index: number) => boolean): TextLine[] {
  const heads = lines.filter((line, index) => line.text !== '' && isHead(line, index))
  return heads.length < 2 ? countedLines(lines, BARE_NUMBER) ?? countedLines(lines, NUMBERED_TITLE) ?? heads : heads
}

/** A place where the text is cut. `name`: what its chapter goes by, when it is shown under another title. */
interface Head extends TextLine {
  title: string
  name?: string
  at?: number
}

/** The places a text is cut at. `heads` have their text up to the next one; what stands before the first is a chapter when it is long enough. `before`: see withIds. */
function cutAt(text: string, heads: Head[], before?: readonly TxtChapter[]): TxtChapter[] {
  if (heads.length < 2) return withIds(evenParts(text), text.length, before)
  const chapters = heads.map(({ title, name, start, at = start }, index) => ({ id: '', title, name, start, at, end: heads[index + 1]?.start ?? text.length }))
  // Words before the first heading are worth a chapter when there are enough of them.
  if (heads[0].start > SHORTEST_CHAPTER * 2) chapters.unshift({ id: '', title: '', name: undefined, start: 0, at: 0, end: heads[0].start })
  else chapters[0].start = 0
  return withIds(chapters, text.length, before)
}

/** As 1.9.5 did it. Its libraries know the chapters by the ids they got there. `isOld` when the lines were looked through already. */
function cutAsBefore(text: string, lines: TextLine[], isOld = (line: TextLine, index: number): boolean => isHeading(line.text, lines[index - 1]?.text ?? '')): TxtChapter[] {
  const heads = headsAmong(lines, isOld)
  return cutAt(text, heads.filter((head, index) => (heads[index + 1]?.start ?? text.length) - head.start > SHORTEST_CHAPTER).map((head) => ({ ...head, title: tidyTitle(head.text) })))
}

/** So many headings in a row are the contents page. */
const LIST = 3
const sameCount = (one: ReturnType<typeof countOf>, other: ReturnType<typeof countOf>): boolean => one.word === other.word && one.which === other.which && one.which !== ''
/** Is the upper one of two headings with one number the same heading once more? "Part 5 tomorrow, God willing" is a word of the author. */
function isTwin(upper: string, lower: string): boolean {
  const [one, two] = [bareHeading(upper), bareHeading(lower)]
  return one.length <= two.length || /^[^:\-–—]{1,40}[:\-–—]\s*\S/.test(one)
}

function chaptersOf(text: string): TxtChapter[] {
  const lines = linesOf(text)
  const place = new Map(lines.map((line, index) => [line, index]))
  const old = new Set(lines.filter(({ text: line }, index) => line && isHeading(line, lines[index - 1]?.text ?? '')))
  const heads = headsAmong(lines, (line, index) => old.has(line) || isOtherHeading(line.text, lines[index - 1]?.text ?? ''))
  const counts = heads.map(({ text: heading }) => countOf(heading))
  const isSame = (a: number, b: number): boolean => sameCount(counts[a], counts[b])
  /** Nothing stands between this heading and the one before it. */
  const follows = (index: number): boolean => index > 0 && lines.slice(place.get(heads[index - 1])! + 1, place.get(heads[index])!).every((line) => !line.text || PAUSE.test(line.text))
  const isReal = (index: number): boolean => (heads[index + 1]?.start ?? text.length) - heads[index].start > SHORTEST_CHAPTER
  const real = heads.flatMap((head, index) => {
    if (!isReal(index)) return []
    // The last line of the contents page, with a word about the book under it: that chapter comes further down.
    let row = 1
    while (row < LIST && follows(index - row + 1) && counts[index - row].word === counts[index].word && !isSame(index - row, index)) row++
    if (row >= LIST && heads.some((_, later) => later > index && isSame(later, index))) return []
    // "Chapter 4", and under it "Chapter 4: The Night"; "Volume 2", and under it "Chapter 1".
    let first = index
    let title = head
    while (first > 0 && !isReal(first - 1) && ((isSame(first - 1, index) && isTwin(heads[first - 1].text, head.text)) || (follows(first) && isUpper(heads[first - 1].text) && !isUpper(head.text)))) {
      first--
      if (isSame(first, index) && bareHeading(heads[first].text).length > bareHeading(title.text).length) title = heads[first]
    }
    return [{ ...head, start: heads[first].start, at: head.start, title: titleOf(title.text), name: tidyTitle(head.text) }]
  })
  const before = cutAsBefore(text, lines, (line) => old.has(line))
  const chapters = cutAt(text, real, before)
  const ids = new Set(before.map(({ id }) => id))
  let piece = 0
  return chapters.map((chapter) => {
    while (piece < before.length - 1 && before[piece].end <= chapter.start) piece++
    return ids.has(chapter.id) ? chapter : { ...chapter, was: before[piece].id }
  })
}

/** A heading as it is shown: without flowers around it. Lines that only count stay as they are. */
const titleOf = (line: string): string => (BARE_NUMBER.test(line) || NUMBERED_TITLE.test(line) ? tidyTitle(line) : bareHeading(line) || tidyTitle(line))

/** The chapter of this id, also when an older version gave it to another piece of the text. (A file it could not read has only parts for it.) */
export function txtChapter({ text, chapters }: TxtBook, id: string): TxtChapter | undefined {
  const isIt = (chapter: TxtChapter): boolean => chapter.id === id
  return chapters.find(isIt) ?? cutAsBefore(text, linesOf(text)).find(isIt) ?? withIds(evenParts(text), text.length).find(isIt)
}

/**
 * A chapter goes by its heading, so a book that grows keeps the places in it. The same heading twice is counted. What is
 * more than a book can have stays in its last chapter. `before` is the same text as an earlier version cut it: an id from
 * there stands for that very heading or for nothing, or "the second chapter 1" would be one of another volume today.
 */
function withIds(chapters: (TxtChapter & { name?: string })[], length: number, before: readonly TxtChapter[] = []): TxtChapter[] {
  const known = new Map(before.map(({ at, id }) => [at, id]))
  const given = new Set(before.map(({ id }) => id))
  const times = new Map<string, number>()
  const most = NOVEL_LIMITS.chaptersPerBook
  return chapters.slice(0, most).map(({ name: heading, ...chapter }, index) => {
    const said = heading ?? chapter.title
    const name = said ? createHash('sha1').update(said.normalize('NFKC').toLowerCase()).digest('hex').slice(0, 10) : 'part'
    let id = known.get(chapter.at)
    if (id === undefined || id.split('-')[0] !== name) {
      do {
        const count = (times.get(name) ?? 0) + 1
        times.set(name, count)
        id = count > 1 || name === 'part' ? `${name}-${count}` : name
      } while (given.has(id))
    }
    return { ...chapter, id, end: index === most - 1 ? length : chapter.end }
  })
}

const PART_SIZE = 18_000

/** No headings: parts of about the same length, cut where a paragraph ends. */
function evenParts(text: string): TxtChapter[] {
  if (text.length < PART_SIZE * 1.5) return [{ id: '', title: '', start: 0, at: 0, end: text.length }]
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
    parts.push({ id: '', title: '', start, at: start, end })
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

/** A line as it stands in the file: how far it is set in, and what it says. */
interface Row {
  indent: number
  text: string
}
const rowOf = (line: string): Row => ({
  // A tab counts like four blanks, a wide one like two.
  indent: [...(/^\s*/.exec(line)?.[0] ?? '')].reduce((sum, blank) => sum + (blank === '\t' ? 4 : blank === '\u3000' ? 2 : 1), 0),
  text: line.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim() // eslint-disable-line no-control-regex
})

/** So near the edge the next word would not have had room. (Some programs count the blanks a line is set in by, others do not.) */
const EDGE = 8

/**
 * Some files keep a paragraph on one line, others break it after every 70
 * letters and leave a blank line between paragraphs, or set the first line of
 * each in. In the second kind most lines end in the middle of a sentence, and
 * where they do the next word had no room. The second sign is needed: many who
 * write Arabic set no full stop at the end of a paragraph.
 */
function isWrapped(rows: Row[], begins: (row: Row) => boolean): boolean {
  const lengths = rows.flatMap(({ text }) => (text ? [text.length] : [])).sort((a, b) => a - b)
  const width = lengths[Math.floor(lengths.length * 0.98)] ?? 0
  let inner = 0
  let open = 0
  let full = 0
  for (const [index, { text }] of rows.entries()) {
    const next = rows[index + 1]
    if (!text || !next?.text || begins(next)) continue
    inner++
    if (!SENTENCE_END.test(text) && text.length > 30 && text.length < 130) open++
    if (text.length + 1 + next.text.split(' ', 1)[0].length > width - EDGE) full++
  }
  return inner >= 4 && open / inner > 0.6 && full / inner > 0.6
}

/** Which lines are set in further than the others, when some are and most are not: with them paragraphs begin. */
function setIn(rows: Row[]): (row: Row) => boolean {
  const said = rows.filter(({ text }) => text)
  const least = said.reduce((low, { indent }) => Math.min(low, indent), Infinity)
  const further = said.filter(({ indent }) => indent > least).length
  return further >= 2 && further < said.length * 0.7 ? ({ indent }) => indent > least : () => false
}

export function readTxtChapter(book: TxtBook, chapter: TxtChapter): NovelText {
  const part = book.text.slice(chapter.start, chapter.end)
  const rows = part.split('\n').map(rowOf)
  const begins = setIn(rows)
  const wrapped = isWrapped(rows, begins)
  const blocks: NovelBlock[] = []
  let open = ''
  const close = (): void => {
    for (const { text } of pieces(open, [])) if (text) blocks.push({ k: 'p', t: text })
    open = ''
  }
  let titled = !chapter.title
  const count = countOf(chapter.title)
  /** Letters of the chapter so far: its heading stands before many of them. */
  let said = 0
  /** "Volume 2", on the line above "Chapter 1". */
  const above: string[] = []
  const isTitle = (line: string): boolean => tidyTitle(line) === chapter.title || titleOf(line) === chapter.title
  for (const row of rows) {
    const line = row.text
    if (blocks.length >= NOVEL_LIMITS.blocksPerChapter) break
    if (!line) { close(); continue }
    if (chapter.title && said < SHORTEST_CHAPTER) {
      if (isTitle(line)) {
        close()
        if (!titled) blocks.push({ k: 'h', t: chapter.title }, ...above.splice(0).map((t): NovelBlock => ({ k: 'h', t })))
        titled = true
        continue
      }
      const heading = isHeading(line, '') || isOtherHeading(line, '')
      // The same heading once more, shorter than the one that is shown.
      if (heading && sameCount(countOf(line), count) && chapter.title.startsWith(titleOf(line))) continue
      if (heading && !titled && isUpper(line)) { above.push(titleOf(line)); continue }
    }
    said += line.length
    if (PAUSE.test(line)) {
      close()
      if (blocks.length && blocks[blocks.length - 1].k !== 'break') blocks.push({ k: 'break' })
      continue
    }
    if (!wrapped) { open = line; close(); continue }
    if (begins(row)) close()
    // A word that was divided at the end of a line grows together again.
    const divided = /\p{Ll}-$/u.test(open) && /^\p{Ll}/u.test(line)
    const blank = open && !divided && !(EASTERN.test(open.slice(-1)) && EASTERN.test(line[0])) ? ' ' : ''
    open = (divided ? open.slice(0, -1) : open) + blank + line
  }
  close()
  blocks.unshift(...above.map((t): NovelBlock => ({ k: 'h', t })))
  while (blocks.length && blocks[blocks.length - 1].k === 'break') blocks.pop()
  return { title: chapter.title, blocks: withoutWalls(blocks), lang: null, dir: directionOf(part) }
}

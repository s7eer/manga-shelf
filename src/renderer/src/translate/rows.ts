/** Which words of a line stand together in a row. */
import { languageOf, type LanguageId } from '../../../shared/languages/index'
import { cutOf, type Cut } from './hyphenate'

/** Words that lean on the next one: a row does not end with them where that can be helped. */
export const LEANING = new Set(languageOf('ar').noLineEnd)
/** What a row should not end with: such a word, or the first one of a name in quotes. */
const leansOn = (word: string, language: LanguageId): boolean => {
  const list = languageOf(language).noLineEnd
  if (language !== 'ar') return list.some((one) => one.toLocaleLowerCase() === word.toLocaleLowerCase()) || /^\p{L}*[“"«(][^”"»)]*$/u.test(word)
  return list.includes(word) || list.includes(word.replace(/^[وف]/, '')) || /^\p{L}*[«(][^»)]*$/u.test(word)
}
/** "O" belongs to the one who is called by it, and a letter with a stroke to the foreign word it is written before, more than any other word does to the next. */
const CALLS = /^[وف]?يا$|ـ$/
const calls = (word: string, language: LanguageId): boolean => (language === 'ar' ? CALLS.test(word) : false)
/** What it ends with well: a comma, or the end of a sentence. */
const restsAt = (word: string, language: LanguageId): boolean => (language === 'ar' ? /[،؛:.!؟…]$/.test(word) : /[.,;:!?…]$/.test(word))

/** What has a number has it in the same row. */
const NUMBERED = /(?<=(?:^| )(?:ال)?(?:فصل|جزء|مجلد|حلقة|صفحة|غرفة|رقم|رقمها|رقمه)) (?=[\d٠-٩])/u
const NUMBERED_EN = /(?<=(?:^| )(?:chapter|ch\.?|volume|vol\.?|room|episode|ep\.?|page|pg\.?|part|season|floor|level|no\.?|number|book|act|scene|class|grade|rank|unit|section|article|suite|apt\.?|apartment|gate|door|station|platform)) (?=\d)/giu
const numberedIn = (text: string, language: LanguageId): string => (language === 'ar' ? text.split(NUMBERED) : text.split(NUMBERED_EN)).join('\u00a0')

/** Letters that never join the next one: a word can go on in another row after them, and looks as it does in one. */
const LOOSE = 'اأإآدذرزوؤةى'
/** What a cry is made of: one such letter again and again, or a laugh. English draws any letter or two out. */
const DRAWN_OUT = [new RegExp(`([${LOOSE}])\\1{2,}`, 'gu'), /([هحخ][او])\1{2,}/gu]
const DRAWN_OUT_EN = [/(\p{L})\1{2,}/gu, /(\p{L}{2})\1{2,}/gu]
/** A word and the dots or the question mark behind it. */
const WITH_MARKS = /^(.*\p{L}[^\p{L}]*?)((?:…|\.{3}|؟)[…؟!.]*)$/u
const WITH_MARKS_EN = /^(.*\p{L}[^\p{L}]*?)((?:…|\.{3}|[?!])[….?!]*)$/u
const marksIn = (language: LanguageId): RegExp => (language === 'ar' ? WITH_MARKS : WITH_MARKS_EN)
/** What it costs to go on with a cry in the next row, and to give the marks behind a word a row of their own. */
const CRY_ON = 0.04
const HYPHEN_ON = 0.03
const MARKS_BELOW = 0.15
/** The same for a question mark behind a sentence: alone it looks lost. */
const MARK_BELOW = 0.5

/** Which words may go on in the next row: none, one with marks behind it, or a cry as well. */
export type Parted = 'none' | 'marks' | 'cry'

/** Shorter cries stay whole: a word of five letters in two rows looks torn, and is not read as one. */
const LONG_CRY = 7

/** A long cry in pieces of two letters or more, which can stand in rows of their own; any other word stays whole. */
function piecesOf(word: string, language: LanguageId): string[] {
  if (word.replace(/\P{L}/gu, '').length < LONG_CRY) return [word]
  const runs = language === 'ar' ? DRAWN_OUT : DRAWN_OUT_EN
  const ends = new Set(runs.flatMap((run) => [...word.matchAll(run)].flatMap(({ 0: all, 1: one, index }) => Array.from({ length: all.length / one.length - 1 }, (_, at) => index + (at + 1) * one.length))))
  const out: string[] = []
  let from = 0
  for (const end of [...ends].sort((a, b) => a - b)) if (end - from >= 2 && word.slice(end).replace(/\P{L}/gu, '').length >= 2) { out.push(word.slice(from, end)); from = end }
  return [...out, word.slice(from)]
}

/** The words of a line, measured. */
export class Measured {
  /** Its words; a cry and the marks behind the last word can be pieces that go on without a space. */
  readonly words: string[]
  /** Dots or a question mark can stand in the last row by themselves. */
  readonly hasMarks: boolean
  /** One of the words is a cry that can go down the page. */
  readonly isCry: boolean
  /** The longest word, and all of them in one row. */
  readonly longest: number
  readonly all: number
  private readonly upTo = [0]
  /** How much space there is before each word, all of it up to there. */
  private readonly spaces = [0]
  /** What a row costs that ends in the middle of a word. */
  private readonly parting: number[] = []
  /** Where a hyphenated word is parted: the index of its second part, and whether a hyphen is added there. */
  private readonly cutAt = new Map<number, boolean>()
  private readonly hyphenWidth: number
  private readonly ending: number[]
  /** Notes of `breaks`: for every row and every word, the least cost of the rows up to there, and where the last of them begins. */
  private readonly cost: Float64Array
  private readonly from: Int32Array

  constructor(text: string, width: (words: string) => number, parted: Parted = 'none', options: { language?: LanguageId; names?: readonly string[]; hyphenate?: boolean } = {}) {
    const language = options.language ?? 'ar'
    const space = width(' '), said = numberedIn(text, language).split(' '), marks = marksIn(language)
    this.hyphenWidth = width('-')
    const chosen: { index: number; cut: Cut | null } = { index: -1, cut: null }
    if (options.hyphenate && parted !== 'none' && language !== 'ar') {
      let longest = 0
      said.forEach((word, at) => {
        if (word.includes('\u00a0')) return
        const [, before] = ((at === said.length - 1 ? marks.exec(word) : null) || [word, word, '']) as RegExpExecArray | string[]
        const cut = cutOf(before, options.names)
        if (!cut) return
        const count = (before.match(/\p{L}/gu) ?? []).length
        if (count > longest) { longest = count; chosen.index = at; chosen.cut = cut }
      })
    }
    this.words = said.flatMap((word, at) => {
      const [, before, trailing] = ((parted !== 'none' && at === said.length - 1 && marks.exec(word)) || [word, word, '']) as RegExpExecArray | string[]
      let pieces = parted === 'cry' ? piecesOf(before, language) : [before]
      const first = this.spaces.length - 1, cut = at === chosen.index ? chosen.cut : null
      if (cut && pieces.length === 1) {
        pieces = [before.slice(0, cut.at), before.slice(cut.at)]
        this.cutAt.set(first + 1, cut.hyphen)
      }
      pieces.forEach((_, piece) => {
        if (!piece) return
        this.parting[first + piece] = cut && piece === 1 ? HYPHEN_ON : CRY_ON
      })
      if (trailing) { this.parting[first + pieces.length] = at && trailing.startsWith(language === 'ar' ? '؟' : '?') ? MARK_BELOW : MARKS_BELOW; pieces.push(trailing) }
      for (let piece = 0; piece < pieces.length; piece++) this.spaces.push(this.spaces[this.spaces.length - 1] + (piece ? 0 : space))
      return pieces
    })
    this.hasMarks = this.parts(this.words.length - 1) >= MARKS_BELOW
    this.isCry = this.parting.includes(CRY_ON)
    this.ending = this.words.map((word, at) => (this.parting[at + 1] ? 0 : calls(word, language) ? 2 : leansOn(word, language) ? 1 : restsAt(word, language) ? -1 : 0))
    const wide = this.words.map(width)
    for (const one of wide) this.upTo.push(this.upTo[this.upTo.length - 1] + one)
    this.longest = Math.max(...wide)
    this.all = this.length(0, this.words.length)
    this.cost = new Float64Array((this.words.length + 1) ** 2)
    this.from = new Int32Array(this.cost.length)
  }

  /** Words `from` to `to - 1` in one row. */
  length = (from: number, to: number): number => this.upTo[to] - this.upTo[from] + this.spaces[to] - this.spaces[from + 1] + (this.cutAt.get(to) ? this.hyphenWidth : 0)
  text = (from: number, to: number): string => {
    const said = this.words.slice(from, to).reduce((all, word, at) => all + (at && !this.parting[from + at] ? ' ' : '') + word, '').replaceAll('\u00a0', ' ')
    return this.cutAt.get(to) ? `${said}-` : said
  }
  /** How badly a row ends with this word. */
  ends = (at: number): number => this.ending[at]
  /** What it costs that a row begins with this word: it belongs to the one before. */
  parts = (at: number): number => this.parting[at] ?? 0

  /** Can the words be set in rows no wider than these? `together`: with the marks beside their word. */
  fill(rooms: number[], most: number, together = false): boolean {
    let from = 0
    for (const room of rooms) {
      const wide = Math.min(room, most)
      let to = from
      while (to < this.words.length && this.length(from, to + 1) <= wide) to++
      from = together && to === this.words.length - 1 ? Math.max(from, to - 1) : to
      if (from === this.words.length) return true
    }
    return false
  }

  /** Where to break so that every row is filled alike; null when a row would stay empty or they do not fit. The answer is where each row begins, and the end. */
  breaks(rooms: number[], together = false): number[] | null {
    const { words, length, cost, from } = this, count = rooms.length, total = words.length, wide = total + 1, share = this.all / rooms.reduce((sum, room) => sum + room, 0)
    cost.fill(Infinity, 0, (count + 1) * wide)
    cost[0] = 0
    for (let row = 0; row < count; row++) for (let start = row; start < total; start++) {
      const before = cost[row * wide + start]
      if (before === Infinity) continue
      for (let end = start + 1; end <= total - (count - row - 1); end++) {
        const long = length(start, end)
        if (long > rooms[row]) break
        if (together && end === total - 1) continue
        const off = long / rooms[row] - share, next = before + off * off + (end < total ? 0.13 * this.ends(end - 1) + this.parts(end) : 0), to = (row + 1) * wide + end
        if (next < cost[to]) { cost[to] = next; from[to] = start }
      }
    }
    if (cost[count * wide + total] === Infinity) return null
    const cuts = [total]
    for (let row = count, end = total; row > 0; row--) { end = from[row * wide + end]; cuts.unshift(end) }
    return cuts
  }
}

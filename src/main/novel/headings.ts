import type { NovelBlock } from '../../shared/novel'
import { arabicNumberAt, HAN_NUMBER } from '../../shared/number-words'

/**
 * Which lines of a plain text are the headings of its chapters. No file says so: they are known by their words, and
 * often enough a sentence begins with the same ones.
 *
 * `isHeading` stays as it is. Books that are in a library go by the chapters it finds, so what people write beyond that
 * is in `isOtherHeading`, and txt.ts knows both.
 */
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
export const BARE_NUMBER = new RegExp(String.raw`^[\s#*=\-–—.([]*${DIGITS}[\s#*=\-–—.):\]]*$`)
/** "3. The Bay". Lists look like that too, so these only count when they go up one by one. */
export const NUMBERED_TITLE = new RegExp(String.raw`^${DIGITS}\s*[.):\-–—]\s+\S.{0,60}$`)
export const SENTENCE_END = /[.!?؟…:؛"”»')\]。！？」』*]$/
const LONGEST_HEADING = 90

/** Is `line` a heading? `before` is the line above it. */
export function isHeading(line: string, before: string): boolean {
  if (line.length > LONGEST_HEADING) return false
  const text = line.replace(/^[\s#*=\-–—_~[\]「【]+/, '').replace(/[\s#*=\-–—_~」】]+$/, '')
  return HAN_HEADING.test(text) || ARABIC_NAMED.test(text) || isArabicHeading(text) || isEnglishHeading(text, before)
}

/** What may stand between the number and a long name. */
const BEFORE_NAME = /^[:\-–—،(]/
/** "الجزء الأكبر من الناس" begins like a heading; a number has to follow. A "باب" is a door as well, so nothing long may stand behind its number. */
function isArabicHeading(text: string): boolean {
  const { word, title } = arabicParts(text, ARABIC_HEADING) ?? {}
  return title !== undefined && (word || BEFORE_NAME.test(title) || title.split(' ').length <= 3)
}
/** `word`: it is one that only a chapter has. `title`: what stands behind its number. */
function arabicParts(text: string, pattern: RegExp): { word: boolean; title: string } | null {
  const match = pattern.exec(text)
  if (!match || /[.؟!]$/.test(text)) return null
  const rest = text.slice(match[0].length)
  const spelled = match[2] === undefined ? arabicNumberAt(rest)?.length : 0
  return spelled === undefined ? null : { word: match[1] !== undefined, title: rest.slice(spelled).trim() }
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

/* ---------- how else people write them ---------- */

/** "البارت" is the usual word in novels from Saudi Arabia and the Gulf. A letter has to end there: "بارتياح" is "with relief". */
const OTHER_ARABIC = new RegExp(String.raw`^(?:ال)?(?:(فصل|حلق[ةه]|بارت|شابتر|تشابتر)|جزء|باب|مجلد|كتاب)(?!\p{L})\s*(?:رقم)?\s*[:\-–([#]?\s*(${DIGITS})?`, 'u')
const OTHER_ARABIC_NAMED = /^(?:ال)?(?:مقدم[ةه]|تمهيد|خاتم[ةه]|توطئ[ةه]|استهلال|(?:فصل|بارت|حلق[ةه]) (?:ال)?(?:إضافي|اضافي|خاص|تمهيدي|أخير|اخير|ختامي)[ةه]?)(?:\s*[:\-–].{0,60})?$/u
/** "제1화 등대의 밤", "12화" */
const KOREAN_HEADING = /^(?:제\s*\d{1,4}\s*[화장회부편권]|\d{1,4}\s*화)(?:[\s.:\-–—].{0,60})?$/
/** "第1章　夜", "12話「夜」", "第一卷 第6章 夜": the name stands apart from the number, or "10回目の夜" would be one. */
const HAN_COUNT = `第\\s*(?:\\d{1,4}|${HAN_NUMBER})\\s*`
const HAN_OTHER = new RegExp(`^(?:${HAN_COUNT}[部卷巻集].{0,12})?(?:${HAN_COUNT}[章話话回節节]|\\d{1,4}\\s*[章話话])(?=$|[\\s:：.「『（(\\-–—]).{0,60}$`)
/** "Глава 12. Ночь", "Capítulo 3", "Bab 7: Pulang", "Vol 1 Chapter 6": the word, a number right behind it, and no sentence. */
const OTHER_WORDS = new RegExp(String.raw`^(?:глава|часть|том|книга|эпизод|cap[ií]tulo|chapitre|capitolo|kapitel|b[öo]l[üu]m|rozdzia[łl]|bab|ch[ưu][ơo]ng|vol|ep)\s+(?:\d{1,4}|${ROMAN})(?=$|[\s.:\-–—)])`, 'iu')

const UNSEEN = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufe0e\ufe0f\ufeff]/g
/** Flowers, stars and lines around a heading. */
const DRAWN = /^[\s\p{S}\p{Pd}*#_•·.،,:]+|[\s\p{S}\p{Pd}*#_•·]+$/gu
const BRACKETS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '«': '»', '“': '”', '"': '"', '‹': '›', '「': '」', '『': '』', '【': '】', '《': '》', '〈': '〉', '﴾': '﴿', '（': '）' }
const QUOTES = /^[«“"「『‹]/

/** A line without what is drawn around it: "✦ (الفصل الأول) ✦" is "الفصل الأول". Stretched letters are short again. */
export function bareHeading(line: string): string {
  let text = line.replace(UNSEEN, '').replace(/\u0640+/g, '')
  for (let before = ''; before !== text;) {
    before = text
    text = text.replace(DRAWN, '')
    const end = BRACKETS[text[0]]
    if (end && text.length > 2 && text.indexOf(end, 1) === text.length - 1) text = text.slice(1, -1)
  }
  return text.replace(/\s+/g, ' ')
}
/** The wide digits of a Japanese keyboard. */
const latinWide = (text: string): string => text.replace(/[\uff10-\uff19]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))

/** Quickly told from the sentences of a story: something is drawn around such a line, its letters are stretched or have signs, or it begins with one of the words. */
const MAY_BE = /^[^\p{L}\p{N}]|[\p{S}\p{Pd}*#_)\]}»”"』」】》]$|[\u0640\u064b-\u0652]|^(?:ال)?(?:فصل|حلق|بارت|شابتر|تشابتر|جزء|باب|مجلد|كتاب|مقدم|تمهيد|خاتم|توطئ|استهلال)|^제|화|^第|^[\d\uff10-\uff19]{1,4}\s*[章話话]|^(?:глав|част|том|книг|эпиз|cap|chap|kap|b[öo]l|rozd|bab|ch|vol|ep)/iu

/** Is this line a heading that `isHeading` does not know? */
export function isOtherHeading(line: string, before: string): boolean {
  if (line.length > LONGEST_HEADING || !MAY_BE.test(line)) return false
  const text = bareHeading(line)
  // Without vowel signs: "الفَصْلُ الأوَّلُ".
  const plain = text.replace(/\p{M}+/gu, '')
  // «الفصل الأول انتهى» and “Chapter 3 was good.” are said by somebody: there only a name after a colon may follow.
  const said = QUOTES.test(line.replace(DRAWN, ''))
  const arabic = arabicParts(plain, OTHER_ARABIC)
  const isChapter = arabic?.word || (arabic && arabicParts(arabic.title, OTHER_ARABIC)?.word)
  if (OTHER_ARABIC_NAMED.test(plain) || (arabic && (!arabic.title || /^[:\-–—،()]/.test(arabic.title) || (!said && (isChapter || arabic.title.split(' ').length <= 3))))) return true
  if (said && !/^\p{L}+\s*[\p{L}\p{N}]+(?:\s*[:\-–—].*)?$/u.test(text)) return false
  if (HAN_HEADING.test(text) || HAN_OTHER.test(latinWide(text)) || KOREAN_HEADING.test(text)) return true
  if (text !== line.trim() && isEnglishHeading(text, before)) return true
  const sentence = /[!?,;]$/.test(text) || (/\.$/.test(text) && text.split(' ').length > 4)
  return OTHER_WORDS.test(text) && /^\p{Lu}/u.test(text) && !sentence && (before.length <= 40 || SENTENCE_END.test(before))
}

/** Words that only a chapter has, further on in a heading that begins with its volume. */
const CHAPTER_WITHIN = /(?<!\p{L})(?:chapter|chap|ch|episode|ep|(?:ال)?(?:فصل|بارت|حلق[ةه]|شابتر))(?!\p{L})/iu

/** What a heading counts, and which one it is: "chapter" and "4" for "Chapter 4: The Night", and for "Volume 1, Chapter 4". Two headings that say the same stand over one chapter. */
export function countOf(heading: string): { word: string; which: string } {
  const bare = bareHeading(heading)
  const at = bare.slice(1).search(CHAPTER_WITHIN) + 1
  const within = at > 0 && UPPER.test(countIn(bare).word) ? bare.slice(at) : ''
  return countIn(within && (isHeading(within, '') || isOtherHeading(within, '')) ? within : bare)
}
function countIn(heading: string): { word: string; which: string } {
  const text = latinWide(heading).replace(/\p{M}+/gu, '').toLowerCase()
  const digits = /[\d\u0660-\u0669\u06f0-\u06f9]{1,4}/.exec(text)
  const word = /^\p{L}+/u.exec(text)?.[0].replace(/^ال/, '') ?? ''
  const rest = text.replace(/^\p{L}+[\s.:#\-–—([]*/u, '')
  // "第十二章", "제3화"
  const han = /^第\s*([^章話话回節节]+)[章話话回節节]/.exec(text)
  if (han) return { word: '第', which: latin(han[1]) }
  if (digits && digits.index <= word.length + 12) return { word, which: latin(digits[0]) }
  const spelled = arabicNumberAt(rest)
  return { word, which: spelled ? String(spelled.value) : /^[\p{L}-]+/u.exec(rest)?.[0] ?? '' }
}
const latin = (digits: string): string => digits.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) % 16)).replace(/^0+(?=\d)/, '')

/** A heading of this kind stands over the one of a chapter: "Volume 2", and under it "Chapter 1". */
const UPPER = /^(?:volume|vol|book|part|act|مجلد|جزء|كتاب|باب|том|книга|часть)$/u
export const isUpper = (heading: string): boolean => UPPER.test(countOf(heading).word)

/* ---------- in books and on sites ---------- */

/** No name of a chapter is longer. */
export const LONGEST_NAME = 200
/** A chapter with more headings than this, and more headings than paragraphs, has none. */
const MANY = 6

/** Some set whole paragraphs, or every line of a chapter, as headings: only for their looks. The first of them can be one. */
export function withoutFalseHeadings(blocks: NovelBlock[]): NovelBlock[] {
  const texts = blocks.filter((block) => 't' in block)
  const heads = texts.filter(({ k }) => k === 'h')
  if (!heads.length) return blocks
  const [first] = heads
  const none = heads.length > MANY && heads.length * 2 > texts.length
  return blocks.map((block): NovelBlock => (block.k === 'h' && (block.t.length > LONGEST_NAME || (none && block !== first)) ? { k: 'p', t: block.t } : block))
}

import { plainName, readChapterName, saidNumber, withoutBrackets } from './chapter-name'
import { splitNovelFile } from './novel'
import { arabicNumberAt } from './number-words'
import type { ScannedChapter } from './types'

/**
 * Is this a book the library knows, under another name? A browser calls a second download "Name (1).txt", a
 * translator the finished novel "Name (complete).txt", and a longer edition says "c150" where the one before it said
 * "c100". Place, marks and bookmarks hang on the chapters, so they have to be found again in such a file.
 *
 * A book is known by the names of its chapters. Where these are only counted ("Chapter 1", "Chapter 2"), as in half of
 * all books, the files have to be called alike as well, and neither may say that it is another volume.
 */
export type BookChapter = Pick<ScannedChapter, 'file' | 'label'>

/** So much of the shorter book has to be in the other one. */
const MOST = 0.6
/** So many names, and this part of all chapters, say which book it is. */
const ENOUGH = 3
const A_PART = 0.2
/** From here on a bare number in a file's name can say how far the book goes ("Storm Bell 150"). A smaller one says which volume it is; "c9" never does. */
const MANY = 30
/** "About as many chapters." */
const NEAR = 0.1

/** One form for letters that people and programs write in several. */
const spelled = (text: string): string => plainName(text).toLowerCase()
  .replace(/[\p{M}\u0640]+/gu, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const wordSet = (words: string): ReadonlySet<string> => new Set(spelled(words).split(' '))

/** Words that stand in the contents of any book, and so tell nothing. Numbers in words are among them. */
const ANY_BOOK = wordSet(`chapter chapters chap ch episode ep part pt parts volume vol book act scene section page number no the a an of and in to on
  one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred
  first second third fourth fifth sixth seventh eighth ninth tenth last next beginning whole start end final cover title titles copyright copyrights credits contents table toc color colour insert inserts
  illustration illustrations gallery newsletter about author authors translator dedication acknowledgments acknowledgements prologue epilogue afterword foreword preface introduction interlude intermission
  extra extras side story stories special specials note notes glossary appendix character characters profile profiles map maps bonus information info short index
  الفصل فصل فصول الجزء جزء الباب باب المجلد مجلد الكتاب كتاب الحلقة حلقة البارت بارت الشابتر شابتر تشابتر رقم بعد مقدمة المقدمة تمهيد التمهيد خاتمة الخاتمة الغلاف غلاف الفهرس فهرس المحتويات ملاحظة ملاحظات
  إضافي خاص قصة جانبية استهلال توطئة بداية البداية نهاية النهاية الأخير プロローグ エピローグ あとがき 目次 表紙 口絵 序章 終章 幕間`)
/** What a file's name says of the copy, or of the volume, and not of the book. */
const OF_THE_COPY = wordSet('volume vol v tome المجلد مجلد الجزء جزء complete completed full final finished end ended new updated update edited edit fixed fix copy version clean chapter chapters ch chap to until كامل كاملة الكاملة مكتمل مكتملة المكتملة نهائي نهائية محدث محدثة جديد جديدة نسخة النسخة حتى إلى الفصل فصل فصول')
const ROMAN = /^(?=[ivxlc])(?:xc|xl|l?x{0,4})(?:ix|iv|v?i{0,4})$/
/** "two" and up: a second volume. ("The First Keeper" is no first volume, and one that is changes nothing.) */
const COUNTED = wordSet('two three four five six seven eight nine ten second third fourth fifth sixth seventh eighth ninth tenth 2nd 3rd 4th 5th')
/** "第3章", "제3화": such letters stand without a space before the name. */
const HAN_HEAD = /第?\s*(?:\d+|[〇零一二三四五六七八九十百千]+)\s*[章話话回節节巻卷部]|제?\s*\d+\s*[화회권장]/g
const SHORT_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/** Does this name say more than which chapter it is? */
function tells(label: string): boolean {
  const rest = spelled(label.normalize('NFKC').replace(HAN_HEAD, ' ')).split(' ').filter((word) => /\p{L}/u.test(word) && !ANY_BOOK.has(word) && !ROMAN.test(word) && !arabicNumberAt(word)).join('')
  return (rest.match(/\p{L}/gu)?.length ?? 0) >= (SHORT_SCRIPT.test(rest) ? 2 : 3)
}

/** What is known of a book from its chapters' names and its own. Worked out once, it can be held against many others. */
export interface KnownBook {
  /** The chapters' names, spelled alike. */
  labels: string[]
  has: ReadonlySet<string>
  /** Those of them that say which book it is. */
  telling: string[]
  /** Which volume and season the file says it is. One that does not say it is the first, or the only one. */
  volume: number
  season: number
  /** The volume the file says in words ("v02"), null when it says none. */
  saidVolume: number | null
  /** The words of the file's name that are about the book. */
  name: string[]
  numbers(): ReadonlySet<number>
}

export function knowBook(chapters: readonly BookChapter[]): KnownBook {
  const labels = chapters.map(({ label }) => spelled(label))
  const file = (chapters[0] && (splitNovelFile(chapters[0].file)?.name ?? chapters[0].file)) ?? ''
  const { volume, number, season, said } = readChapterName(file.split(/[\\/]/).pop()!)
  const isExtent = (value: number): boolean => labels.length > 1 && value >= (said ? 2 : MANY) && Math.abs(value - labels.length) <= Math.max(2, labels.length * NEAR)
  const words = spelled(withoutBrackets(plainName(file.split(/[\\/]/).pop()!)).replace(/\d+\s*[-–~]\s*\d+/g, ' ')).split(' ')
  let numbers: ReadonlySet<number> | undefined
  return {
    labels, has: new Set(labels), telling: labels.filter((_, index) => tells(chapters[index].label)),
    volume: volume ?? (number === null || isExtent(number) ? 1 : number), season: season ?? 1, saidVolume: volume,
    name: words.filter((word) => {
      const count = Number(/^(?:v|vol|c|ch)?(\d+)$/.exec(word)?.[1] ?? arabicNumberAt(word)?.value ?? Number.NaN)
      return word && !OF_THE_COPY.has(word) && !isExtent(count) && count !== (volume ?? number)
    }),
    numbers: () => (numbers ??= new Set(chapters.flatMap(({ label }) => saidNumber(label) ?? [])))
  }
}

/** Are two files called alike? `alike`: one name says more than the other ("The Quiet Sea - Somebody"). */
function names(one: KnownBook, other: KnownBook): 'equal' | 'alike' | null {
  if (one.volume !== other.volume || one.season !== other.season) return null
  const [short, long] = one.name.length <= other.name.length ? [one.name, new Set(other.name)] : [other.name, new Set(one.name)]
  if (short.some((word) => !long.has(word))) return null
  const more = [...long].filter((word) => !short.includes(word))
  if (!more.length) return 'equal'
  return short.length && !more.some((word) => COUNTED.has(word) || (word !== 'i' && ROMAN.test(word)) || (arabicNumberAt(word)?.value ?? 1) > 1) ? 'alike' : null
}

/** Do these two files hold the same book? One of them may go further than the other. `loosely`: somebody compares their texts afterwards. */
export function isSameAs(one: KnownBook, other: KnownBook, loosely = false): boolean {
  const [short, long] = one.labels.length <= other.labels.length ? [one, other] : [other, one]
  const count = short.labels.length
  // Two files that say which volume they are: whatever is in them, nobody is to miss one.
  if (!count || (one.saidVolume !== null && other.saidVolume !== null && one.saidVolume !== other.saidVolume)) return false
  if (short.telling.length >= Math.max(ENOUGH, count * A_PART)) return short.telling.filter((label) => long.has.has(label)).length >= short.telling.length * MOST
  const called = names(one, other)
  if (!called || (!loosely && called === 'alike' && long.labels.length - count > long.labels.length * NEAR)) return false
  const there = short.labels.filter((label) => long.has.has(label)).length
  return there >= count * MOST || [...short.numbers()].filter((number) => long.numbers().has(number)).length >= count * MOST
}

export const isSameBook = (one: readonly BookChapter[], other: readonly BookChapter[]): boolean => isSameAs(knowBook(one), knowBook(other))

/**
 * Which chapter of the book as it is now is which one of before: by its name, and where that was changed by its number,
 * as long as the book has it only once.
 */
export function chapterPairs<T extends BookChapter, U extends BookChapter>(before: readonly T[], now: readonly U[]): Map<U, T> {
  const pairs = new Map<U, T>()
  let left: readonly T[] = before
  const pair = (mark: (chapter: BookChapter) => string | number | null, once = false): void => {
    const open = now.filter((chapter) => !pairs.has(chapter))
    if (!open.length || !left.length) return
    const waiting = new Map<string | number, T[]>()
    for (const chapter of left) { const key = mark(chapter); if (key !== null && key !== '') waiting.set(key, [...(waiting.get(key) ?? []), chapter]) }
    const marks = open.map(mark)
    const taken = new Set<T>()
    open.forEach((chapter, index) => {
      const found = marks[index] === null ? undefined : waiting.get(marks[index]!)
      if (!found?.length || (once && (found.length > 1 || marks.indexOf(marks[index]) !== marks.lastIndexOf(marks[index])))) return
      const old = found.shift()!
      pairs.set(chapter, old)
      taken.add(old)
    })
    left = left.filter((chapter) => !taken.has(chapter))
  }
  const idOf = ({ file }: BookChapter): string | null => splitNovelFile(file)?.id ?? null
  pair((chapter) => `${idOf(chapter)}|${spelled(chapter.label)}`)
  pair((chapter) => spelled(chapter.label))
  pair((chapter) => saidNumber(chapter.label), true)
  pair(idOf)
  return pairs
}

/** Of books that are gone and books nobody knows, those that are the same: each chapter found again with the one it was. */
export function foundAgain<T extends BookChapter, U extends BookChapter>(gone: Iterable<readonly T[]>, fresh: Iterable<readonly U[]>, mayBe: (old: readonly T[], now: readonly U[]) => boolean = () => true): Map<U, T> {
  const waiting = [...gone].map((chapters) => ({ chapters, known: knowBook(chapters) }))
  const all = new Map<U, T>()
  for (const chapters of fresh) {
    if (!waiting.length) break
    const now = knowBook(chapters)
    let best: { at: number; pairs: Map<U, T> } | null = null
    for (const [at, old] of waiting.entries()) {
      if (!mayBe(old.chapters, chapters) || !isSameAs(old.known, now)) continue
      const pairs = chapterPairs(old.chapters, chapters)
      if (pairs.size > (best?.pairs.size ?? 0)) best = { at, pairs }
    }
    if (!best) continue
    for (const [chapter, old] of best.pairs) all.set(chapter, old)
    waiting.splice(best.at, 1)
  }
  return all
}

/**
 * Numbers that are written as words: "الثاني عشر" is 12, "الخامس والعشرون بعد
 * المئة" is 125, and "十二" is 12. Chapters, volumes and headings use them.
 */

const UNITS: [number, string][] = [
  [1, 'اول|اولي|واحد|واحده|حادي|حاديه|احد|احدي'], [2, 'ثاني|ثانيه|اثنان|اثنين|اثنا|اثني|اثنتا'],
  [3, 'ثالث|ثالثه|ثلاثه|ثلاث'], [4, 'رابع|رابعه|اربعه|اربع'], [5, 'خامس|خامسه|خمسه|خمس'], [6, 'سادس|سادسه|سته|ست'],
  [7, 'سابع|سابعه|سبعه|سبع'], [8, 'ثامن|ثامنه|ثمانيه|ثماني|ثمان'], [9, 'تاسع|تاسعه|تسعه|تسع'], [10, 'عاشر|عاشره|عشر|عشره'],
  [20, 'عشرون|عشرين'], [30, 'ثلاثون|ثلاثين'], [40, 'اربعون|اربعين'], [50, 'خمسون|خمسين'], [60, 'ستون|ستين'],
  [70, 'سبعون|سبعين'], [80, 'ثمانون|ثمانين'], [90, 'تسعون|تسعين'],
  [100, 'مئه|مائه|ميه'], [200, 'مئتان|مئتين|مائتان|مائتين'], [300, 'ثلاثمئه|ثلاثمائه'], [400, 'اربعمئه|اربعمائه'], [500, 'خمسمئه|خمسمائه'],
  [600, 'ستمئه|ستمائه'], [700, 'سبعمئه|سبعمائه'], [800, 'ثمانمئه|ثمانمائه|ثمانيمئه'], [900, 'تسعمئه|تسعمائه'], [1000, 'الف']
]
const VALUE = new Map(UNITS.flatMap(([value, words]) => words.split('|').map((word) => [word, value] as const)))

/** One spelling for the letters people write in several ways, without vowel marks. */
const simple = (word: string): string => word
  .replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')

function valueOf(word: string): number | undefined {
  const plain = simple(word)
  // "والعشرون", "العشرون", "وعشرون", "عشرون"
  for (const form of [plain, plain.replace(/^و/, ''), plain.replace(/^و?ال/, '')]) {
    const value = VALUE.get(form)
    if (value !== undefined) return value
  }
  return undefined
}

/**
 * The number that `text` begins with, in Arabic words, and how many characters
 * it takes. Null when it begins with something else ("الأخير").
 */
export function arabicNumberAt(text: string): { value: number; length: number } | null {
  let total = 0
  let length = 0
  let found = false
  for (const match of text.matchAll(/\s*(\S+)/g)) {
    const word = match[1].replace(/[:،,.\-–—()[\]]+$/, '')
    const value = valueOf(word)
    if (value === undefined) {
      // "الخامس بعد المئة"
      if (found && simple(word) === 'بعد') continue
      break
    }
    found = true
    total += value
    length = match.index + match[0].length - (match[1].length - word.length)
    if (word !== match[1]) break
  }
  return found ? { value: total, length } : null
}

const HAN: Record<string, number> = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
const HAN_TENS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 }
export const HAN_NUMBER = '[〇零一二三四五六七八九十百千]+'

/** "十二" is 12, "百二十" is 120. */
export function hanNumber(text: string): number {
  let total = 0
  let digit = 0
  for (const sign of text) {
    const tens = HAN_TENS[sign]
    if (tens) { total += (digit || 1) * tens; digit = 0 } else digit = HAN[sign] ?? 0
  }
  return total + digit
}

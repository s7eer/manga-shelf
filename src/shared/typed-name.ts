/** What somebody types, compared with a name: letters that count as one, how a word sounds in both alphabets, and the small mistakes it may have. Pure. */

/** Lower case, without accents, vowel signs and punctuation; the forms of one Arabic letter count as one, the Persian ones too. */
export function foldName(text: string): string {
  return text.normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g, '')
    .replace(/['’`]/g, '')
    .replace(/\u0671/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ک/g, 'ك').replace(/ة/g, 'ه')
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

const SOUNDS: [RegExp, string][] = [
  // An X is heard as "اكس". From then on x stands for the sound of ش and "ch".
  [/x/g, 'ks'],
  // Two letters for one sound, and letters written twice, first.
  [/تش|چ|ش|tch|ch|sh/g, 'x'], [/ph/g, 'f'], [/th/g, 't'], [/gh|kh|ck/g, 'k'], [/c(?=[eiy])/g, 's'], [/([a-z])\1/g, '$1'],
  [/[bpبپ]/g, 'b'], [/[tتطث]/g, 't'], [/[dدضذ]/g, 'd'], [/[szسصزظ]/g, 's'], [/[fvفڤ]/g, 'f'],
  [/[kqcgjكقغگجخ]/g, 'k'], [/ل/g, 'l'], [/م/g, 'm'], [/ن/g, 'n'], [/ر/g, 'r'], [/[^bxtdsfklmnr]/g, '']
]
/** The consonants of a word as both alphabets hear them: "berserk" and "بيرسيرك" are both "brsrk". */
export const soundOf = (word: string): string => SOUNDS.reduce((text, [letters, sound]) => text.replace(letters, sound), word)
/** A whole name as it sounds: "سولو ليفلينج" and "Solo Leveling" are both "sllflnk". */
export const soundOfName = (name: string): string => foldName(name).split(' ').map(soundOf).join('')

/**
 * The same with the vowels, as Arabic writes them: a = ا ع, i = ي, u = و. "بليتش" is "blix" and "bleach" is "bliax". Arabic
 * leaves the short ones out, and the alif before a word that begins with a vowel says nothing.
 */
export function spellingOf(word: string): string {
  const heard = /[a-z]/.test(word)
    ? word.replace(/^one$/, 'wan').replace(/^([^aeiouy]+)y$/, '$1ai').replace(/i([^aeiou])e$/, 'ai$1e')
    : word.replace(/^ا/, '').replace(/ه$/, 'ا')
  return SOUNDS.slice(0, -1).reduce((text, [letters, sound]) => text.replace(letters, sound), heard)
    .replace(/[eiyي]/g, 'i').replace(/[ouwو]/g, 'u').replace(/[اع]/g, 'a').replace(/[^bxtdsfklmnraiu]/g, '').replace(/([aiu])\1+/g, '$1')
}
/** So many of the vowels in the Arabic spelling are not heard at their place in the Latin one. Both have the same consonants, or the shorter one is the beginning of the other. */
export function misheard(arabic: string, latin: string): number {
  const there = latin.split(/[^aiu]/)
  return arabic.split(/[^aiu]/).reduce((sum, vowels, at) => {
    let from = 0
    for (const vowel of vowels) { const found = (there[at] ?? '').indexOf(vowel, from); if (found < 0) sum++; else from = found + 1 }
    return sum
  }, 0)
}

const KINDS = 'manga|manhwa|manhua|webtoon|comic|novel|مانجا|مانغا|مانهوا|مانها|روايه|انمي'
const PARTS = 'season|chapter|ch|volume|vol|الموسم|موسم|الفصل|فصل|المجلد|مجلد'
/** The name without what people write behind it: "one piece novel", "solo leveling season 2", "ون بيس الفصل 1100". */
export const nameAlone = (typed: string): string => foldName(typed).replace(new RegExp(`(?<=.)(?: (?:${KINDS}|(?:${PARTS}) ?\\d{1,4}))+$`), '')

/** How many mistakes a word of this length may have. */
export const allowedMistakes = (length: number): number => (length < 4 ? 0 : length < 8 ? 1 : 2)

/**
 * The fewest single mistakes (a wrong, missing, extra or swapped letter) that turn
 * `typed` into the beginning of `word`: somebody may still be typing.
 */
export function mistakesToStart(typed: string, word: string): number {
  let before: number[] = []
  let row = Array.from({ length: word.length + 1 }, (_, index) => index)
  for (let i = 1; i <= typed.length; i++) {
    const next = [i]
    for (let j = 1; j <= word.length; j++) {
      const same = typed[i - 1] === word[j - 1]
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (same ? 0 : 1))
      if (!same && i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1)
    }
    before = row
    row = next
  }
  return Math.min(...row)
}

/** Is this the beginning of the other word, but for the mistakes it may have? Looks no further into the word than they can reach. */
export function isAlmost(typed: string, word: string): boolean {
  const most = allowedMistakes(typed.length)
  if (word.startsWith(typed)) return true
  return most > 0 && typed.length - word.length <= most && mistakesToStart(typed, word.slice(0, typed.length + most)) <= most
}

/** Is every word that was typed in this name? "هنتر" is in "هنتر x هنتر", but "قهوة الصباح" is not in "قهوة و فانيليا". */
export function isInName(typed: string, name: string): boolean {
  const words = foldName(name).split(' ')
  return !!foldName(typed) && foldName(typed).split(' ').every((word) => words.some((other) => isAlmost(word, other)))
}

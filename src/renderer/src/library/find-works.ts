/**
 * Finding a work by what somebody types: any of its names, a part of one, words in
 * another order, Arabic letters for a Latin name or the other way round ("بيرسيرك"
 * finds Berserk), and small typing mistakes. Pure, no React.
 */

const ARABIC = /\p{Script=Arabic}/u
const LATIN = /\p{Script=Latin}/u

/** Lower case, without accents, vowel signs and punctuation; the forms of one Arabic letter count as one. */
export function foldName(text: string): string {
  return text.normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g, '')
    .replace(/['’`]/g, '')
    .replace(/\u0671/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** How many mistakes a word of this length may have. */
const allowed = (length: number): number => (length < 4 ? 0 : length < 8 ? 1 : 2)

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

/** G and J sound much like K, but a name that begins with one is seldom written with the other. */
const opening = (word: string): string => (/^[jgجغگ]/.test(word) ? 'g' : /^[ckqكقخ]/.test(word) ? 'k' : '')

interface Name {
  text: string; joined: string; words: string[]
  /** Of its words, without the ones that are only vowels and without an English 's. */
  sounds: string[]
  /** How its words begin. */
  openings: Set<string>
}
const prepared = new Map<string, Name>()
function prepare(name: string): Name {
  let known = prepared.get(name)
  if (!known) {
    const text = foldName(name)
    const words = text.split(' ').filter(Boolean)
    const heard = foldName(name.replace(/['’`]s\b/gi, '')).split(' ')
    known = { text, joined: words.join(''), words, sounds: heard.map(soundOf).filter(Boolean), openings: new Set(heard.map(opening)) }
    if (prepared.size > 20_000) prepared.clear()
    prepared.set(name, known)
  }
  return known
}

/** Is one of them written in Arabic and the other in Latin letters? ("هانتر x" is Arabic, too.) */
const otherScript = (a: string, b: string): boolean => ARABIC.test(a) !== ARABIC.test(b) && LATIN.test(a + b)

/** How well one name answers what was typed: 0 = not at all, 100 = it is the name. */
function scoreName(typed: Name, name: Name): number {
  if (!name.joined) return 0
  if (name.joined === typed.joined) return 100
  if (name.joined.startsWith(typed.joined)) return 90
  if (` ${name.text}`.includes(` ${typed.text}`)) return 80
  if (typed.words.every((word) => name.words.some((other) => other.startsWith(word)))) return 70
  if (typed.joined.length > 1 && name.joined.includes(typed.joined)) return 60
  if (typed.words.every((word) => name.words.some((other) => mistakesToStart(word, other) <= allowed(word.length)))) return 40
  // Two words run together, or one split in two, with a mistake in it.
  if (typed.joined.length > 5 && mistakesToStart(typed.joined, name.joined) <= allowed(typed.joined.length)) return 35
  if (!otherScript(typed.text, name.text) || !typed.sounds.some((sound) => sound.length > 1)) return 0
  // A short sound says little, so it has to be a whole word: "ون" is the "one" of One Piece.
  const heard = (sound: string): boolean => (sound.length < 3
    ? name.sounds.includes(sound)
    : name.sounds.some((other) => other.startsWith(sound) || (sound.length > 3 && mistakesToStart(sound, other) <= 1)))
  // One word that was written in two, or two in one: "جوجو ليون", "دان دا دان".
  const together = typed.sounds.join('')
  const whole = together.length > 3 && [...name.sounds, name.sounds.join('')].some((other) => other.startsWith(together))
  if (!whole && !typed.sounds.every(heard)) return 0
  return name.openings.has(opening(typed.words[0])) ? 30 : 28
}

/** The works that answer what was typed, the best first; equally good ones keep their order. */
export function findWorks<T>(works: readonly T[], query: string, namesOf: (work: T) => readonly string[]): T[] {
  const typed = prepare(query)
  if (!typed.joined) return [...works]
  return works
    .map((work) => ({ work, score: Math.max(0, ...namesOf(work).map((name) => scoreName(typed, prepare(name)))) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ work }) => work)
}

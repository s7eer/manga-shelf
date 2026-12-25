/**
 * Finding a work by what somebody types: any of its names, a part of one, words in
 * another order, Arabic letters for a Latin name or the other way round ("بيرسيرك"
 * finds Berserk), and small typing mistakes. Pure, no React.
 */

import { workKey } from '../../../shared/title-key'
import { foldName, isAlmost, misheard, mistakesToStart, nameAlone, soundOf, spellingOf } from '../../../shared/typed-name'

const ARABIC = /\p{Script=Arabic}/u
const LATIN = /\p{Script=Latin}/u
const SIGN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/** G and J sound much like K, but a name that begins with one is seldom written with the other. */
const opening = (word: string): string => (/^[jgجغگ]/.test(word) ? 'g' : /^[ckqكقخ]/.test(word) ? 'k' : '')

interface Heard { word: string; sound: string; spelling: string }
interface Name {
  text: string; joined: string; words: string[]
  /** Its words as they sound, without the ones that are only vowels and without an English 's. */
  sounds: Heard[]
  /** All of them as one word. */
  whole: Heard
  /** How its words begin. */
  openings: Set<string>
}
const prepared = new Map<string, Name>()
function prepare(name: string): Name {
  let known = prepared.get(name)
  if (!known) {
    const text = foldName(name)
    const words = text.split(' ').filter(Boolean)
    // "كايجو رقم 8": where a name has "No. 8", Arabic says "number".
    const heard = foldName(name.replace(/['’`]s\b/gi, '')).split(' ').filter((word) => word !== 'رقم')
    const sounds = heard.map((word) => ({ word, sound: soundOf(word), spelling: spellingOf(word) })).filter(({ sound }) => sound)
    const whole = { word: heard.join(''), sound: sounds.map(({ sound }) => sound).join(''), spelling: sounds.map(({ spelling }) => spelling).join('') }
    known = { text, joined: words.join(''), words, sounds, whole, openings: new Set(heard.map(opening)) }
    if (prepared.size > 20_000) prepared.clear()
    prepared.set(name, known)
  }
  return known
}

/** Is one of them written in Arabic and the other in Latin letters? ("هانتر x" is Arabic, too.) */
const otherScript = (a: string, b: string): boolean => ARABIC.test(a) !== ARABIC.test(b) && LATIN.test(a + b)

/** "بيس" is not the end of Abyss: a word that begins with a vowel is written with an alif. */
function beginsApart(a: string, b: string): boolean {
  if (ARABIC.test(a) === ARABIC.test(b)) return false
  const [arabic, latin] = ARABIC.test(a) ? [a, b] : [b, a]
  return !/^[اعويى]/.test(arabic) && /^[aeiou]/.test(latin)
}

/** A name that answers: how well, and how many of the written vowels do not fit it. */
interface Match { score: number; doubt: number }
const NO_MATCH: Match = { score: 0, doubt: 0 }

/** Of a short sound every vowel counts: "باكي" is Baki, and neither "pick" nor "BECK". Null when more than one in `among` consonants do not fit. */
function doubtOf(typed: Heard, other: Heard, among = 2): number | null {
  const doubt = ARABIC.test(typed.word) ? misheard(typed.spelling, other.spelling) : misheard(other.spelling.slice(0, typed.spelling.length), typed.spelling)
  return doubt <= Math.floor(typed.sound.length / among) ? doubt : null
}

/** How a word is heard in another one: 3 = as it is, 2 = as its beginning, 1 = with a mistake, 0 = not. A short sound says little, so it has to be a whole word: "ون" is the "one" of One Piece. */
function hear(typed: Heard, other: Heard): Match {
  if (beginsApart(typed.word, other.word)) return NO_MATCH
  const same = typed.sound === other.sound
  if (same || (typed.sound.length > 2 && other.sound.startsWith(typed.sound))) {
    const doubt = doubtOf(typed, other)
    return doubt === null ? NO_MATCH : { score: same ? 3 : 2, doubt }
  }
  return typed.sound.length > 3 && mistakesToStart(typed.sound, other.sound) <= 1 ? { score: 1, doubt: 0 } : NO_MATCH
}

/** From here on every word was heard without a mistake. */
const SURE = 26
/** Heard as the whole name: nearly as good as typed letter by letter. */
const WHOLE = 96
/**
 * How much a name sounds like what was typed in other letters. Among many works some always sound a little alike: what is
 * heard as it is stands over what is heard with a mistake, and a name that was typed as a whole over a part of one.
 */
function matchSound(typed: Name, name: Name): Match {
  const [wanted, sounds] = [typed.sounds, name.sounds]
  const together = typed.whole
  if (together.sound && together.sound === name.whole.sound && (together.sound.length > 1 || together.spelling.length > 3) && !beginsApart(together.word, name.whole.word)) {
    const doubt = doubtOf(together, name.whole, 3)
    if (doubt !== null) return { score: WHOLE, doubt }
  }
  if (!wanted.some(({ sound }) => sound.length > 1)) return NO_MATCH
  const say = ({ score, doubt }: Match): Match => ({
    score: score ? (score > 1 ? SURE : 18) + (score > 2 ? 1 : 0) + (name.openings.has(opening(typed.words[0])) ? 4 : 0) + 3 * Math.min(1, together.sound.length / name.whole.sound.length) : 0, doubt
  })
  // One word that was written in two, or two in one: "جوجو ليون", "دان دا دان".
  const joined = together.sound.length > 3 ? [...sounds, name.whole].filter(({ sound }) => sound.startsWith(together.sound)).flatMap((other) => doubtOf(together, other) ?? []) : []
  if (joined.length) return say({ score: 3, doubt: Math.min(...joined) })
  // Nothing but short sounds: they have to stand side by side.
  const isBeside = wanted.length < 2 || wanted.some(({ sound }) => sound.length > 2) || sounds.some((_, at) => wanted.every((one, next) => sounds[at + next] && hear(one, sounds[at + next]).score === 3))
  if (!isBeside) return NO_MATCH
  const heard = wanted.map((one) => sounds.map((other) => hear(one, other)).reduce((best, match) => (match.score > best.score || (match.score === best.score && match.doubt < best.doubt) ? match : best), NO_MATCH))
  return say({ score: Math.min(...heard.map(({ score }) => score)), doubt: heard.reduce((sum, { doubt }) => sum + doubt, 0) })
}

/** A small mistake. In a short word only one that leaves its sound as it is: "peice" is "piece", but "tbate" is not "tate". */
const isNear = (typed: string, other: string): boolean =>
  isAlmost(typed, other) && (typed.length > 5 || soundOf(other).startsWith(soundOf(typed)))
/** Letters somewhere in a name, across its words: three of ours meet by chance ("mha" in "Nam Hào"), a single sign that is a word does not: "猫". */
const isLongEnough = (letters: string): boolean => (SIGN.test(letters) ? letters.length > 0 : letters.length > 3)

/** How well one name answers what was typed: 0 = not at all, 100 = it is the name. */
function matchName(typed: Name, name: Name): Match {
  const sure = (score: number): Match => ({ score, doubt: 0 })
  if (!name.joined) return NO_MATCH
  if (name.joined === typed.joined) return sure(100)
  if (name.text.startsWith(typed.text) || (isLongEnough(typed.joined) && name.joined.startsWith(typed.joined))) return sure(90)
  if (` ${name.text}`.includes(` ${typed.text}`)) return sure(80)
  if (typed.words.every((word) => name.words.some((other) => other.startsWith(word)))) return sure(70)
  if (isLongEnough(typed.joined) && name.joined.includes(typed.joined)) return sure(60)
  if (typed.words.every((word) => name.words.some((other) => isNear(word, other)))) return sure(40)
  // Two words run together, or one split in two, with a mistake in it.
  if (typed.joined.length > 5 && isAlmost(typed.joined, name.joined)) return sure(35)
  return otherScript(typed.text, name.text) ? matchSound(typed, name) : NO_MATCH
}

/** Among works that are known to have many readers or few: where a name stands before its readers are counted. */
const PLACES: [score: number, place: number][] = [[100, 100], [WHOLE, 95], [90, 85], [80, 83], [70, 81], [60, 65], [40, 50], [35, 45]]
/** What is heard without a mistake stands about where a name with a mistake in its letters does, and a little over it when it is heard well. */
const HEARD = 22
/** Ten times as many readers weigh as much as this. */
const TENFOLD = 10
const placeOf = ({ score, doubt }: Match, readers: number): number =>
  (PLACES.find(([least]) => score >= least)?.[1] ?? score + (score >= SURE ? HEARD : 0)) + TENFOLD * Math.log10(readers + 10) - 12 * doubt

function search<T>(works: readonly T[], typed: Name, namesOf: (work: T) => readonly string[], readersOf?: (work: T) => number): T[] {
  const found = works.map((work) => {
    const readers = readersOf?.(work)
    const place = (match: Match): number => (readers === undefined ? match.score - 2 * match.doubt : placeOf(match, readers))
    const best = namesOf(work).map((name) => matchName(typed, prepare(name))).filter(({ score }) => score > 0).sort((a, b) => place(b) - place(a))[0]
    return best ? { work, score: best.score, place: place(best) } : null
  }).filter((one) => one !== null)
  // What is only heard with a mistake is another work, once one is found without.
  const least = found.some(({ score }) => score >= SURE) ? SURE : 1
  return found.filter(({ score }) => score >= least).sort((a, b) => b.place - a.place).map(({ work }) => work)
}

/**
 * The works that answer what was typed, the best first; equally good ones keep their order. With `readersOf` the more famous
 * one stands before a stranger whose name is only a little nearer: "boku no hero" is My Hero Academia, and not a one-shot.
 */
export function findWorks<T>(works: readonly T[], query: string, namesOf: (work: T) => readonly string[], readersOf?: (work: T) => number): T[] {
  const typed = prepare(query)
  if (!typed.joined) return [...works]
  const found = search(works, typed, namesOf, readersOf)
  const alone = nameAlone(query)
  return found.length || alone === typed.text ? found : search(works, prepare(alone), namesOf, readersOf)
}

/** A name is the beginning of what was typed ("Omniscient Reader" for "omniscient reader's viewpoint"): shorter than this it says nothing. */
const TELLS = 8

/**
 * How well a work with these names answers what was typed, without knowing any other: 3 = that is its name, also as it is
 * heard in Arabic letters; 2 = a name begins with it; 1 = it is in a name, or nearly so; 0 = this is something else.
 */
export function howNamed(query: string, names: readonly string[]): 0 | 1 | 2 | 3 {
  const typed = prepare(query)
  if (!typed.joined) return 0
  const best = Math.max(0, ...names.map((name) => {
    const { score } = matchName(typed, prepare(name))
    // Little pictures count for more than other signs do.
    return score === 100 && /\p{Emoji_Presentation}/u.test(name) && workKey(name) !== workKey(query) ? 90 : score
  }))
  if (best >= WHOLE) return 3
  if (best >= 90) return 2
  if (best >= SURE || names.some((name) => { const { text, joined } = prepare(name); return joined.length >= TELLS && typed.text.startsWith(`${text} `) })) return 1
  const alone = nameAlone(query)
  return alone === typed.text ? 0 : howNamed(alone, names)
}

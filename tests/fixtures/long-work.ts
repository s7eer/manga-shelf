/**
 * A made-up work with four hundred names, and a stand-in for the AI that translates it. The stand-in writes a name the way it
 * was told, as the real ones do. One that nobody told it is written in a way of its own, another one with every request:
 * that is how a name gets a second spelling.
 */
import type { Engine, TextEngine } from '../../src/main/translate-engine'
import type { Question } from '../../src/main/translate-prompt'
import type { KnownName, TranslatedLine, TranslateTile } from '../../src/shared/translate'

export interface LongName {
  /** As it stands on the page. */
  name: string
  kind: 'person' | 'place' | 'power'
  gender?: 'm' | 'f'
}

/** The same numbers every time. */
function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const ONSETS = ['b', 'd', 'f', 'g', 'k', 'l', 'm', 'n', 'r', 's', 't', 'v', 'sh', 'z']
const VOWELS = ['a', 'i', 'o', 'u']
const ENDS = ['n', 'r', 'l', 'm']

/** Words that look like names, each with consonants of its own, so that no two of them can be taken for each other. */
function madeUpWords(count: number): string[] {
  const roll = dice(7)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]
  const taken = new Set<string>()
  const words: string[] = []
  while (words.length < count) {
    const parts = [pick(ONSETS), pick(VOWELS), pick(ONSETS), pick(VOWELS), pick(ONSETS), pick(VOWELS), pick(ENDS)]
    const sound = parts.filter((_part, index) => index % 2 === 0).join('').replace(/sh|z/g, 's').replace(/g/g, 'k').replace(/v/g, 'f')
    if (taken.has(sound) || /(.)\1/.test(sound)) continue
    taken.add(sound)
    const word = parts.join('')
    words.push(word[0].toUpperCase() + word.slice(1))
  }
  return words
}

const POWERS = [['Blade', 'نصل', 'سيف', 'حد'], ['Seal', 'ختم', 'طابع', 'قيد'], ['Song', 'نشيد', 'لحن', 'صوت'], ['Path', 'درب', 'طريق', 'سبيل'], ['Shadow', 'ظل', 'خيال', 'طيف']]
const OF = [['Dusk', 'الغسق', 'الشفق', 'المغيب'], ['Ash', 'الرماد', 'الجمر', 'السخام'], ['Thorns', 'الأشواك', 'الشوك', 'العليق'], ['Frost', 'الصقيع', 'الجليد', 'القر'], ['Echoes', 'الأصداء', 'الصدى', 'الرجع'], ['Salt', 'الملح', 'السباخ', 'المالح'], ['Glass', 'الزجاج', 'البلور', 'المرايا'], ['Iron', 'الحديد', 'الفولاذ', 'الصلب']]

/** 180 people with two names, 100 with one, 80 places and 40 powers, in the order they come into the story. */
export const LONG_NAMES: readonly LongName[] = (() => {
  const words = madeUpWords(540)
  const people = Array.from({ length: 280 }, (_, index): LongName => ({ name: index < 180 ? `${words[index * 2]} ${words[index * 2 + 1]}` : words[180 + index], kind: 'person', gender: index % 3 ? 'm' : 'f' }))
  const places = Array.from({ length: 80 }, (_, index): LongName => ({ name: words[460 + index], kind: 'place' }))
  const powers = POWERS.flatMap(([blade]) => OF.map(([dusk]): LongName => ({ name: `${blade} of ${dusk}`, kind: 'power' })))
  const roll = dice(3)
  return [...people, ...places, ...powers].map((entry) => ({ entry, at: roll() })).sort((a, b) => a.at - b.at).map(({ entry }) => entry)
})()

const LETTERS: Record<string, readonly [string, string]> = {
  b: ['ب', 'ب'], d: ['د', 'د'], f: ['ف', 'ف'], g: ['غ', 'ج'], k: ['ك', 'ق'], l: ['ل', 'ل'], m: ['م', 'م'], n: ['ن', 'ن'], r: ['ر', 'ر'],
  s: ['س', 'ص'], t: ['ت', 'ط'], v: ['ف', 'ف'], z: ['ز', 'ذ'], S: ['ش', 'ش'], a: ['ا', ''], i: ['ي', ''], o: ['و', 'و'], u: ['و', '']
}
/** One of many ways to write a word in Arabic letters. `habit`: which of them. */
const inLetters = (word: string, habit: number): string =>
  [...word.toLowerCase().replaceAll('sh', 'S')].map((letter, index) => LETTERS[letter][(habit >> (index % 5)) & 1]).join('')

/** A name as somebody writes it who was not told how. */
export function ownWay(name: string, habit: number): string {
  const [, blade, dusk] = /^(\w+) of (\w+)$/.exec(name) ?? []
  if (!blade) return name.split(' ').map((word) => inLetters(word, habit)).join(' ')
  return `${POWERS.find(([word]) => word === blade)![1 + habit % 3]} ${OF.find(([word]) => word === dusk)![1 + (habit >> 2) % 3]}`
}

/** A line of the story: what stands before and after the name in Arabic, with what Arabic writes onto it, and the line as the novel says it. */
export interface StoryLine { name: string; before: string; after: string; original: string }
const SAID: readonly (readonly [before: string, after: string, original: string])[] = [
  ['أين ', '؟', 'Where is @?'], ['قل ل', ' إنني هنا.', 'Tell @ that I am here.'], ['سمعت عن ', ' من قبل.', 'I have heard of @ before.'], ['لا علاقة لي ب', '!', 'I have nothing to do with @!'],
  ['و', '، ماذا عنه؟', 'And @, what of it?'], ['', '… أخيرا.', '@… at last.'], ['كلهم يخافون من ', ' كما تعلم.', 'They are all afraid of @, you know.'], ['لولا ', ' لما كنا هنا.', 'But for @ we would not be here.']
]

/** What stands on the pages of a chapter. The main characters are in every one, others come and go, and some come back after a long time. */
export function storyPages(chapter: number, pages: number, ofAll = LONG_NAMES.length, chapters = 40): StoryLine[][] {
  const roll = dice(1000 + chapter)
  const fresh = LONG_NAMES.slice(Math.floor(ofAll * (chapter - 1) / chapters), Math.floor(ofAll * chapter / chapters))
  const met = LONG_NAMES.slice(0, Math.floor(ofAll * chapter / chapters))
  const cast = [...LONG_NAMES.slice(0, 8), ...fresh, ...fresh, ...met.slice(-30), ...Array.from({ length: 12 }, () => met[Math.floor(roll() * met.length)])]
  return Array.from({ length: pages }, () => Array.from({ length: 4 }, (): StoryLine => {
    const { name, kind } = cast[Math.floor(roll() * cast.length)]
    const [before, after, original] = SAID[Math.floor(roll() * SAID.length)]
    // People are often called by one of their names only.
    const called = kind === 'person' && name.includes(' ') && roll() < 0.5 ? name.split(' ')[roll() < 0.5 ? 0 : 1] : name
    return { name: called, before, after, original: original.replace('@', called) }
  }))
}

/** A page that is sent: its "picture" holds the lines. */
export const pictureOf = (lines: readonly StoryLine[]): TranslateTile => ({ width: 1000, height: 1600, jpeg: new TextEncoder().encode(JSON.stringify(lines)) })
const linesOn = ({ jpeg }: TranslateTile): StoryLine[] => JSON.parse(new TextDecoder().decode(jpeg)) as StoryLine[]

/** The names a request tells, and how somebody writes who was told these. */
function pen(told: readonly KnownName[], habit: number, met: ReadonlySet<string>, untold: Set<string>): (name: string) => string {
  const ways = new Map<string, string>()
  for (const { name, written } of told) ways.set(name, written)
  for (const { name, written } of told) {
    const [words, parts] = [name.split(' '), written.split(' ')]
    // Told how the whole name is written, nobody writes the first name alone in another way.
    if (words.length === parts.length && !name.includes(' of ')) words.forEach((word, index) => { if (!ways.has(word)) ways.set(word, parts[index]) })
  }
  const write = (name: string): string => {
    const known = ways.get(name)
    if (known) return known
    if (met.has(name)) untold.add(name)
    // A name that stands there in full and in part is written alike by whoever reads everything first.
    const way = name.includes(' ') && !name.includes(' of ') ? name.split(' ').map(write).join(' ') : ownWay(name, habit)
    ways.set(name, way)
    return way
  }
  return write
}
const GENDERS = new Map(LONG_NAMES.map(({ name, gender }) => [name, gender]))
const namesOf = (lines: readonly StoryLine[], told: readonly KnownName[], write: (name: string) => string): KnownName[] =>
  [...new Set(lines.map(({ name }) => name))].filter((name) => !told.some((entry) => entry.name === name)).map((name) => ({ name, written: write(name), ...(GENDERS.get(name) ? { gender: GENDERS.get(name) } : {}) }))

export interface StandIn extends Engine, TextEngine {
  /** What it was asked for pages, with the names it was told. */
  asked: Question[]
  /** Names that stood there and had been met before, and that nobody told it. */
  untold: Set<string>
}

/** Translates the story, its pages and its text. `wait`: how long the answer to each request takes, so that several are out at once. */
export function standIn(wait: (request: number) => number = () => 0): StandIn {
  const met = new Set<string>()
  const asked: Question[] = []
  const untold = new Set<string>()
  let requests = 0
  const answered = async (request: number, lines: readonly StoryLine[]): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, wait(request)))
    for (const { name } of lines) met.add(name)
  }
  return {
    asked, untold,
    state: async () => 'ready', stopAll: () => {},
    ask: async (question) => {
      asked.push(question)
      const request = ++requests
      const write = pen(question.names, 1 + request * 7, met, untold)
      const pages = question.tiles.map(linesOn)
      const tiles = pages.map((lines) => lines.map(({ name, before, after }, index): TranslatedLine => ({ box: [0.1, 0.1 + index / 5, 0.6, 0.2 + index / 5], text: `${before}${write(name)}${after}` })))
      const names = namesOf(pages.flat(), question.names, write)
      await answered(request, pages.flat())
      return { ok: true, tiles, names }
    },
    askText: async ({ message }, read) => {
      const request = ++requests
      const told = Object.entries(JSON.parse(/already used in it:\n(\{.*\})/.exec(message)?.[1] ?? '{}') as Record<string, string>).map(([name, written]) => ({ name, written }))
      const write = pen(told, 1 + request * 7, met, untold)
      const lines = (JSON.parse(/paragraphs into Arabic:\n(\[.*\])/.exec(message)![1]) as { text: string }[]).map(({ text }) => lineOf(text))
      const paragraphs = lines.map(({ name, before, after }, index) => ({ n: index + 1, arabic: `${before}${write(name)}${after}` }))
      const names = namesOf(lines, told, write)
      await answered(request, lines)
      return read({ paragraphs, names: names.map(({ name, written, gender }) => ({ name, arabic: written, ...(gender ? { gender } : {}) })), teller: { name: '', gender: '-' } })!
    }
  }
}
/** The line of the story that says this in the novel. */
function lineOf(original: string): StoryLine {
  for (const [before, after, said] of SAID) {
    const [start, end] = said.split('@')
    if (original.startsWith(start) && original.endsWith(end)) return { name: original.slice(start.length, original.length - end.length), before, after, original }
  }
  throw new Error(`No line of the story: ${original}`)
}

/** How every word of the names was written in these lines. One that says something else than the story does is no line of it. */
export function spellingsIn(lines: readonly (readonly [story: StoryLine, arabic: string])[]): Map<string, Set<string>> {
  const ways = new Map<string, Set<string>>()
  const note = (name: string, way: string): void => { ways.set(name, (ways.get(name) ?? new Set()).add(way)) }
  for (const [{ name, before, after }, text] of lines) {
    if (!text.startsWith(before) || !text.endsWith(after)) throw new Error(`Another line than that of the story: ${text}`)
    const way = text.slice(before.length, text.length - after.length)
    if (name.includes(' of ')) { note(name, way); continue }
    const parts = way.split(' ')
    name.split(' ').forEach((word, at) => note(word, parts[at]))
  }
  return ways
}

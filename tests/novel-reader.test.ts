import { describe, expect, it } from 'vitest'
import type { NovelBlock, NovelText } from '../src/shared/novel'
import type { Chapter } from '../src/shared/types'
import { findChapters, novelSections } from '../src/renderer/src/novel/contents'
import { runs, speech, wholeMarks } from '../src/renderer/src/novel/inline'
import { chunkOf, countWords, guessHeight, layOut, share, wordsBefore } from '../src/renderer/src/novel/laid'
import { Pace, timeLeft } from '../src/renderer/src/novel/pace'
import { AHEAD_WORDS, enoughFor, needsTranslating, nextPart } from '../src/renderer/src/novel/parts'
import { DEFAULT_PREFS, readNovelPrefs } from '../src/renderer/src/novel/prefs'
import { MOST_HITS, find, fold } from '../src/renderer/src/novel/search'
import { languageOf, sentencesOf } from '../src/renderer/src/novel/sentences'

const text = (blocks: NovelBlock[], extra: Partial<NovelText> = {}): NovelText => ({ title: 'Chapter 1', blocks, lang: 'en', dir: 'ltr', ...extra })
const p = (t: string): NovelBlock => ({ k: 'p', t })
const many = (count: number, words = 20): NovelBlock[] => Array.from({ length: count }, (_, index) => p(`${index + 1} ${'word '.repeat(words - 1)}`.trim()))

describe('laying a chapter out', () => {
  it('numbers only what is text, and takes the first heading for the title', () => {
    const laid = layOut(text([{ k: 'h', t: 'The Meeting' }, p('One two.'), { k: 'img', src: 'x' }, { k: 'break' }, p('Three.')]), 'Chapter 1')
    expect(laid).toMatchObject({ title: 'The Meeting', titled: true, paragraphs: ['The Meeting', 'One two.', 'Three.'], words: [0, 2, 4, 5] })
    expect(laid.chunks).toHaveLength(1)
    expect(laid.chunks[0]).toMatchObject({ first: 2, last: 3 })
    expect(laid.chunks[0].blocks.map(({ n }) => n)).toEqual([2, 0, 0, 3])
    const plain = layOut(text([p('One.')], { title: '' }), 'Chapter 7')
    expect(plain).toMatchObject({ title: 'Chapter 7', titled: false })
    expect(plain.chunks[0]).toMatchObject({ first: 1, last: 1 })
    expect(layOut(text([]), 'x')).toMatchObject({ paragraphs: [], chunks: [], words: [0] })
  })
  it('cuts a long chapter into groups and finds the one with a paragraph', () => {
    const laid = layOut(text(many(20_000)), 'x')
    expect(laid.chunks).toHaveLength(500)
    for (const n of [1, 40, 41, 9999, 20_000]) {
      const chunk = laid.chunks[chunkOf(laid, n)]
      expect(chunk.first <= n && n <= chunk.last, String(n)).toBe(true)
    }
    // A few very long paragraphs do not make one huge group.
    expect(layOut(text(Array.from({ length: 12 }, () => p('x'.repeat(5000)))), 'x').chunks.length).toBeGreaterThan(4)
    // Pictures only: every group still knows which paragraph comes next.
    expect(layOut(text([...Array.from({ length: 41 }, (): NovelBlock => ({ k: 'img', src: 'x' })), p('End.')]), 'x').chunks.map(({ first, last }) => [first, last])).toEqual([[1, 1], [1, 1]])
  })
  it('counts words, also where they are written without spaces', () => {
    expect(countWords('«من أنت؟ وكيف دخلت؟»')).toBe(4)
    expect(countWords("Don't stop — now.")).toBe(3)
    expect(countWords('吾輩は猫である。')).toBe(4)
    expect(countWords('* * *')).toBe(0)
  })
  it('knows how far along a place is', () => {
    const laid = layOut(text(many(4, 10)), 'x')
    expect(wordsBefore(laid, 1)).toBe(0)
    expect(wordsBefore(laid, 3, 0.5)).toBe(25)
    expect(wordsBefore(laid, 99, 1)).toBe(40)
    expect(share(0, 40)).toBe(0)
    expect(share(30, 10)).toBe(0.75)
    expect(share(35, 0)).toBe(1)
    expect(share(0, 0)).toBe(1)
  })
  it('guesses the height of what is not on the page', () => {
    const metrics = { letters: 80, line: 40, gap: 16, width: 700 }
    const [chunk] = layOut(text([p('x'.repeat(170)), { k: 'img', src: 'x', w: 1400, h: 2000 }]), 'x').chunks
    expect(guessHeight(chunk, metrics)).toBe(3 * 40 + 16 + 1000 + 48)
  })
})

describe('time left', () => {
  it('learns from whole minutes of reading, not from single movements', () => {
    const learned: number[] = []
    const pace = new Pace(200, (value) => learned.push(value))
    let now = 0
    pace.moved(0, now)
    // A window of 100 words is read in 40 seconds, then moved on in five quick steps: 150 words a minute.
    for (let page = 0; page < 6; page++) {
      now += 40_000 - 4 * 200
      pace.moved(20, now)
      for (let step = 0; step < 4; step++) { now += 200; pace.moved(20, now) }
    }
    expect(learned.length).toBeGreaterThan(1)
    expect(pace.wordsPerMinute).toBeLessThan(200)
    expect(pace.wordsPerMinute).toBeGreaterThan(150)
  })
  it('learns nothing from skipping, going back or being away', () => {
    const pace = new Pace(200)
    let now = 0
    for (const [words, after] of [[0, 0], [9000, 61_000], [50, 1000], [-300, 1000], [40, 5 * 60_000], [2, 61_000]]) { now += after; pace.moved(words, now) }
    expect(pace.wordsPerMinute).toBe(200)
  })
  it('says it in words', () => {
    expect(timeLeft(1200, 200)).toBe('6 min left')
    expect(timeLeft(30, 200)).toBe('less than a minute left')
    expect(timeLeft(13_000, 200)).toBe('1 h 5 min left')
    expect(timeLeft(12_000, 200)).toBe('1 h left')
  })
})

describe('search', () => {
  it('finds Arabic however it was typed, and lights exactly what stands there', () => {
    const paragraphs = ['لم أنطقه منذ وُلدتُ هنا.', 'إلى الأمام، يا روكسي!', 'nothing']
    const lit = (query: string) => find(paragraphs, query).map(({ n, start, end }) => [n, paragraphs[n - 1].slice(start, end)])
    expect(lit('ولدت')).toEqual([[1, 'وُلدتُ']])
    expect(lit('الى الامام')).toEqual([[2, 'إلى الأمام']])
    expect(lit('روكسى')).toEqual([[2, 'روكسي']])
    expect(lit('  ')).toEqual([])
  })
  it('does not mind case and accents', () => {
    expect(find(['Crème brûlée, CREME'], 'creme')).toEqual([{ n: 1, start: 0, end: 5 }, { n: 1, start: 14, end: 19 }])
    expect(find(['It’s here'], "it's")).toHaveLength(1)
    // Folding a text whole or letter by letter is the same: the places depend on it.
    for (const sample of ['آدمُ ﷺ أبٌ', 'Ångström İstanbul', '한국어 텍스트', 'がぎぐ']) expect([...sample].map(fold).join('')).toBe(fold(sample))
  })
  it('stops counting at some point', () => expect(find(Array(30).fill('a '.repeat(200)), 'a')).toHaveLength(MOST_HITS))
})

describe('sentences for reading aloud', () => {
  const said = (paragraph: string, lang: string) => sentencesOf(paragraph, lang).map(([start, end]) => paragraph.slice(start, end))
  it('cuts Arabic and English where a voice takes a breath', () => {
    expect(said('مالت الشعلة، مع أن النوافذ مغلقة. من أنت؟ وكيف دخلت؟', 'ar')).toEqual(['مالت الشعلة، مع أن النوافذ مغلقة.', 'من أنت؟', 'وكيف دخلت؟'])
    expect(said('“Who are you?” I asked. He said nothing.', 'en').join('|')).toContain('He said nothing.')
    expect(said('* * *', 'en')).toEqual([])
    expect(said('', 'en')).toEqual([])
  })
  it('never gives the voice a very long piece, and loses no letter', () => {
    const long = `${'كلمة وكلمة أخرى، '.repeat(60)}ثم النهاية.`
    const spans = sentencesOf(long, 'ar')
    expect(spans.length).toBeGreaterThan(3)
    expect(Math.max(...spans.map(([start, end]) => end - start))).toBeLessThanOrEqual(260)
    expect(spans.map(([start, end]) => long.slice(start, end)).join('').replace(/\s/g, '')).toBe(long.replace(/\s/g, ''))
    expect(sentencesOf('x'.repeat(1000), 'en').length).toBeGreaterThan(3)
  })
  it('goes by the letters when a book names the wrong language', () => {
    expect(languageOf('كان البيت نائمًا.', 'en')).toBe('ar')
    expect(languageOf('کتاب خوبی بود', 'fa-IR')).toBe('fa')
    expect(languageOf('The house slept.', null)).toBe('en')
    expect(languageOf('La maison dormait.', 'fr')).toBe('fr')
    expect(languageOf('吾輩は猫である', 'en')).toBe('ja')
    expect(languageOf('Он спал.', null)).toBe('ru')
    expect(languageOf('...', 'ja')).toBe('ja')
  })
})

describe('what is drawn in a paragraph', () => {
  it('sets speech apart from the telling around it', () => {
    expect(speech('قال: «من أنت؟» ثم سكت.')).toEqual([[5, 14]])
    expect(speech('“It goes on in the next paragraph')).toEqual([[0, 33]])
    expect(speech('A 5" nail')).toEqual([])
    // The messages of a game in a web novel are a voice too; the number of a note is not.
    expect(speech('طنين! [السيد المحترم!]')).toEqual([[6, 22]])
    expect(speech('He nodded [1]. “Yes.”')).toEqual([[15, 21]])
    expect(speech('[An open one, “then” this')).toEqual([[14, 20]])
    expect(runs('He said "no" twice', [[0, 2, 'i']])).toEqual([
      { text: 'He', bold: false, italic: true, said: false }, { text: ' said ', bold: false, italic: false, said: false },
      { text: '"no"', bold: false, italic: false, said: true }, { text: ' twice', bold: false, italic: false, said: false }
    ])
    // Marks from a careless book never cut a letter off.
    expect(runs('abc', [[-4, 90, 'b']]).map((run) => run.text).join('')).toBe('abc')
  })
  it('keeps the look of a whole paragraph when it is translated', () => {
    expect(wholeMarks('Dear Rudy,', [[0, 10, 'i']], 'عزيزي رودي')).toEqual([[0, 10, 'i']])
    expect(wholeMarks('He was *very* tired', [[7, 13, 'i']], 'كان متعبًا')).toEqual([])
  })
})

describe('parts of a chapter for translation', () => {
  const texts = (count: number, words = 100): string[] => ['Name', ...Array.from({ length: count }, () => 'word '.repeat(words).trim())]
  /** Every part in turn, until nothing is missing. */
  const all = (list: string[], from = 1): number[][] => {
    const done = new Set<number>()
    const parts: number[][] = []
    for (let part = nextPart(list, (n) => done.has(n), from, true); part; part = nextPart(list, (n) => done.has(n), from, false)) {
      parts.push(part)
      for (const n of part) done.add(n)
    }
    return parts
  }
  it('sends a short chapter whole, with its name, wherever it is being read', () => {
    expect(all(texts(11), 8)).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]])
  })
  it('sends a long one in parts of a thousand words or so, a shorter one first', () => {
    const parts = all(texts(50))
    expect(parts.flat()).toEqual(Array.from({ length: 51 }, (_, index) => index))
    expect(parts[0].length).toBeLessThanOrEqual(8)
    for (const part of parts.slice(1, -1)) expect(part.length >= 10 && part.length <= 16, String(part.length)).toBe(true)
    // No crumbs at the end: they would cost a request of their own.
    expect(parts.at(-1)!.length).toBeGreaterThan(3)
  })
  it('starts at the paragraph being read and comes back for what is before it', () => {
    const parts = all(texts(50), 30)
    expect(parts[0][0]).toBe(30)
    expect(parts.flat().slice(0, 21)).toEqual(Array.from({ length: 21 }, (_, index) => index + 30))
    expect([...parts.flat()].sort((a, b) => a - b)).toEqual(Array.from({ length: 51 }, (_, index) => index))
    // A part never jumps over text that is translated already.
    for (const part of parts) expect(part[part.length - 1] - part[0]).toBe(part.length - 1)
  })
  it('keeps a long chapter some way ahead of the reader, and finishes one that is not long', () => {
    const list = texts(200)
    const after = (at: number, from: number, to: number) => enoughFor(list, (n) => n >= from && n < to, at)
    expect(AHEAD_WORDS).toBe(4000)
    expect(after(1, 0, 30)).toBe(false)
    expect(after(1, 0, 41)).toBe(true)
    // The reader came nearer, or went somewhere else.
    expect(after(20, 0, 41)).toBe(false)
    expect(after(120, 0, 41)).toBe(false)
    // Less than that is missing: it is finished.
    expect(after(1, 0, 165)).toBe(false)
    // Begun in the middle and there to the end: the long way before it is not needed.
    expect(after(100, 100, 201)).toBe(true)
    expect(after(50, 100, 201)).toBe(false)
    expect(enoughFor(texts(30), () => false, 1)).toBe(false)
  })
  it('leaves out what needs no translation, and takes one endless paragraph alone', () => {
    expect(needsTranslating('* * *')).toBe(false)
    expect(all(['', 'One.', '***', '12', 'Two.'])).toEqual([[1, 4]])
    expect(all(['', 'word '.repeat(4000), 'One.', 'Two.'])[0]).toEqual([1])
    expect(Math.max(...all(['', ...Array(500).fill('Yes.')]).map((part) => part.length))).toBeLessThanOrEqual(80)
  })
})

describe('contents', () => {
  const chapter = (number: number, file: string, label = `Chapter ${number}`): Chapter => ({ key: String(number), number, label, file, kind: 'text', variants: [] })
  const list = (count: number, file = 'Book.epub'): Chapter[] => Array.from({ length: count }, (_, index) => chapter(index + 1, `${file}#c${index + 1}`))
  it('goes by book files, by known volumes, or by hundreds', () => {
    const names = (sections: { name: string | null; chapters: Chapter[] }[]) => sections.map(({ name, chapters }) => `${name}: ${chapters.length}`)
    expect(names(novelSections({ chapters: list(30), volumeMap: null }))).toEqual(['null: 30'])
    expect(names(novelSections({ chapters: [...list(2, 'Novel - Volume 01.epub'), ...list(3, 'Novel v02.epub'), ...list(1, 'Side story.epub')], volumeMap: null })))
      .toEqual(['Volume 1: 2', 'Volume 2: 3', 'Side story: 1'])
    expect(names(novelSections({ chapters: list(20), volumeMap: [8, 12] }))).toEqual(['Volume 1: 8', 'Volume 2: 12'])
    const long = novelSections({ chapters: list(5000), volumeMap: null })
    expect(long).toHaveLength(50)
    expect(long[1].name).toBe('Chapters 101–200')
    expect(novelSections({ chapters: [], volumeMap: null })).toEqual([])
  })
  it('finds a chapter by its number first, then by its name', () => {
    const chapters = [...list(130), chapter(131, 'x#1', 'الفصل الأخير: إلى البيت')]
    expect(findChapters(chapters, '12').map((entry) => entry.key).slice(0, 3)).toEqual(['12', '112', '120'])
    expect(findChapters(chapters, 'الي البيت').map((entry) => entry.key)).toEqual(['131'])
    expect(findChapters(chapters, ' ')).toEqual([])
  })
})

describe('preferences', () => {
  it('fall back to the usual look where they make no sense', () => {
    expect(readNovelPrefs(null)).toEqual(DEFAULT_PREFS)
    expect(readNovelPrefs({ paper: 'pink', size: 900, line: 'x', column: 'wide', speed: 1.3, voices: { ar: 'Naayf', nonsense1: 'x', en: 7 }, pace: { rtl: 210 } }))
      .toEqual({ ...DEFAULT_PREFS, size: 44, column: 'wide', voices: { ar: 'Naayf' }, pace: { ...DEFAULT_PREFS.pace, rtl: 210 } })
  })
})

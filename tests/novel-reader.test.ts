import { describe, expect, it } from 'vitest'
import { NOVEL_PART, type NovelBlock, type NovelText } from '../src/shared/novel'
import type { Chapter, Series } from '../src/shared/types'
import { mergeWebChapters } from '../src/shared/web-series'
import { normalizeLibrary } from '../src/main/library-store'
import { findChapters, novelSections } from '../src/renderer/src/novel/contents'
import { runs, speech, wayOf, wholeMarks } from '../src/renderer/src/novel/inline'
import { chunkOf, countWords, guessHeight, layOut, share, wordsBefore } from '../src/renderer/src/novel/laid'
import { Pace, timeLeft } from '../src/renderer/src/novel/pace'
import { AHEAD_WORDS, enoughFor, needsTranslating, nextPart } from '../src/renderer/src/novel/parts'
import { DEFAULT_PREFS, readNovelPrefs } from '../src/renderer/src/novel/prefs'
import { besideHit, MOST_HITS, find, fold, shownHit } from '../src/renderer/src/novel/search'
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
  it('counts the pictures of a chapter that has nothing else, so there are places in it', () => {
    const picture: NovelBlock = { k: 'img', src: 'x' }
    const laid = layOut(text([{ k: 'h', t: 'Illustrations' }, picture, { k: 'break' }, picture]), 'x')
    expect(laid).toMatchObject({ titled: true, paragraphs: ['Illustrations', '', ''], words: [0, 1, 41, 81] })
    expect(laid.chunks[0].blocks.map(({ n }) => n)).toEqual([2, 0, 3])
    expect(layOut(text([picture, picture]), 'x')).toMatchObject({ titled: false, words: [0, 40, 80] })
    // Between paragraphs a picture has no number: the places in a book that is read already stay where they are.
    expect(layOut(text([p('One.'), picture, p('Two.')]), 'x').chunks[0].blocks.map(({ n }) => n)).toEqual([1, 0, 2])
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

describe('the place that is shown while somebody searches', () => {
  const hits = [7, 7, 60].map((n, index) => ({ n, start: index * 10, end: index * 10 + 4 }))
  it('is the next one from here on for somebody who types', () => {
    expect(shownHit(hits, { typed: true, from: 1, here: null })).toBe(0)
    expect(shownHit(hits, { typed: true, from: 8, here: null })).toBe(2)
    expect(shownHit(hits, { typed: true, from: 61, here: null })).toBe(0)
    expect(shownHit([], { typed: true, from: 1, here: hits[0] })).toBe(-1)
  })
  it('stays the same one when only the text around it has changed, and there is none in another chapter', () => {
    expect(shownHit(hits, { typed: false, from: 80, here: { n: 7, start: 12, end: 16 } })).toBe(1)
    expect(shownHit(hits.slice(0, 2), { typed: false, from: 80, here: hits[2] })).toBe(-1)
    expect(shownHit(hits, { typed: false, from: 1, here: null })).toBe(-1)
  })
  it('goes on from there, or from where somebody has read to', () => {
    expect([besideHit(hits, 0, 99, 1), besideHit(hits, 2, 99, 1), besideHit(hits, 0, 99, -1)]).toEqual([1, 0, 2])
    expect([besideHit(hits, -1, 30, 1), besideHit(hits, -1, 30, -1), besideHit(hits, -1, 99, 1), besideHit(hits, -1, 99, -1), besideHit(hits, -1, 1, -1)]).toEqual([2, 1, 0, 2, 2])
  })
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

describe('which way a paragraph runs', () => {
  const english = 'The lamp had gone out before midnight (nobody knew why).'
  const arabic = 'سأله العجوز: «ألن تعود إلى البيت؟»'
  it('is its own, on the side of the others: also for every second line of a book in two languages', () => {
    const plain = { chapter: 'ltr', translated: false, waits: false } as const
    expect([english, arabic, '...', '12'].map((text) => wayOf(text, plain))).toEqual([{ dir: undefined, guest: false }, { dir: 'rtl', guest: true }, { dir: undefined, guest: false }, { dir: undefined, guest: false }])
    expect(wayOf('LEVEL UP!', { ...plain, chapter: 'rtl' })).toEqual({ dir: 'ltr', guest: true })
  })
  it('and while the Arabic arrives, a line that waits for it stays on its own side', () => {
    const arriving = { chapter: 'ltr', translated: true } as const
    expect(wayOf(english, { ...arriving, waits: true })).toEqual({ dir: 'ltr', guest: false })
    expect(wayOf(arabic, { ...arriving, waits: false })).toEqual({ dir: 'rtl', guest: false })
    // One that is Arabic already waits for nothing.
    expect(wayOf(arabic, { ...arriving, waits: true })).toEqual({ dir: 'rtl', guest: false })
    expect(wayOf('LEVEL UP!', { ...arriving, waits: false })).toEqual({ dir: 'ltr', guest: true })
    expect(wayOf('...', { ...arriving, waits: false })).toEqual({ dir: undefined, guest: false })
  })
  it('takes the direction of the language translated into', () => {
    expect(wayOf(english, { chapter: 'rtl', translated: true, waits: false, direction: 'ltr' })).toEqual({ dir: 'ltr', guest: false })
    expect(wayOf(arabic, { chapter: 'rtl', translated: true, waits: false, direction: 'ltr' })).toEqual({ dir: 'rtl', guest: true })
    expect(wayOf(english, { chapter: 'ltr', translated: false, waits: false })).toEqual({ dir: undefined, guest: false })
  })
})

describe('parts of a chapter for translation', () => {
  const texts = (count: number, words = 100): string[] => ['Name', ...Array.from({ length: count }, () => 'word '.repeat(words).trim())]
  /** Every part in turn, until nothing is missing. */
  const all = (list: string[], from = 1, blind = false): number[][] => {
    const done = new Set<number>()
    const parts: number[][] = []
    for (let part = nextPart(list, (n) => done.has(n), from, blind); part; part = nextPart(list, (n) => done.has(n), from, false)) {
      parts.push(part)
      for (const n of part) done.add(n)
    }
    return parts
  }
  it('sends the chapter of a web novel whole, with its name', () => {
    expect(all(texts(23))).toEqual([Array.from({ length: 24 }, (_, index) => index)])
    // Not far into it, a few seconds later is soon enough. Further on, the paragraph on screen comes first.
    expect(all(texts(11), 3)).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]])
    expect(all(texts(11), 8)).toEqual([[8, 9, 10, 11], [0, 1, 2, 3, 4, 5, 6, 7]])
    // Where nothing is seen before the end, a short one goes whole wherever it is being read.
    expect(all(texts(11), 8, true)).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]])
  })
  it('sends a long one in parts, a short one first where it is only seen when it is finished', () => {
    for (const blind of [false, true]) {
      const parts = all(texts(60), 1, blind)
      expect(parts.flat()).toEqual(Array.from({ length: 61 }, (_, index) => index))
      if (blind) expect(parts[0].length).toBeLessThanOrEqual(8)
      for (const part of parts.slice(blind ? 1 : 0, -1)) expect(part.length >= 15 && part.length <= 24, String(part.length)).toBe(true)
      // No crumbs at the end: they would cost a request of their own.
      expect(parts.at(-1)!.length).toBeGreaterThan(5)
    }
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
    expect(Math.max(...all(['', ...Array(500).fill('Yes.')]).map((part) => part.length))).toBe(NOVEL_PART.paragraphs)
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
    // A file for each chapter says nothing of volumes.
    expect(names(novelSections({ chapters: Array.from({ length: 40 }, (_, index) => chapter(index + 1, `Chapter ${index + 1}.txt#c`)), volumeMap: null }))).toEqual(['null: 40'])
    expect(names(novelSections({ chapters: list(20), volumeMap: [8, 12] }))).toEqual(['Volume 1: 8', 'Volume 2: 12'])
    // A novel that counts anew says the volume in every name: under the heading of that volume it need not be said again.
    const anew = [1, 2, 1].map((number, index) => ({ ...list(1)[0], key: `k${index}`, number, volume: index < 2 ? 'Volume 2' : 'Volume 20', label: `${index < 2 ? 'Volume 2' : 'Volume 20'} - Chapter ${number}` }))
    expect(novelSections({ web: {} as Series['web'], volumeMap: null, chapters: anew }).map((section) => [section.name, ...section.chapters.map(({ label }) => label)])).toEqual([['Volume 2', 'Chapter 1', 'Chapter 2'], ['Volume 20', 'Chapter 1']])
    const long = novelSections({ chapters: list(5000), volumeMap: null })
    expect(long).toHaveLength(50)
    expect(long[1].name).toBe('Chapters 101–200')
    expect(novelSections({ chapters: [], volumeMap: null })).toEqual([])
  })
  it('goes by the volumes a site names, and an extra stays where it stands', () => {
    const from = (volumes: (string | undefined)[]) => novelSections({ web: {} as Series['web'], volumeMap: null, chapters: volumes.map((volume, index) => ({ ...chapter(index + 1, `https://site/${index}`), ...(volume ? { volume } : {}) })) })
      .map(({ name, chapters }) => `${name}: ${chapters.map((entry) => entry.key).join(' ')}`)
    expect(from([undefined, 'المجلد 1', 'المجلد 1', undefined, 'المجلد 2'])).toEqual(['المجلد 1: 1 2 3 4', 'المجلد 2: 5'])
    // One volume for everything says nothing.
    expect(from(['المجلد 1', 'المجلد 1'])).toEqual(['null: 1 2'])
    const long = novelSections({ web: {} as Series['web'], volumeMap: null, chapters: list(400).map((entry) => ({ ...entry, volume: entry.number > 300 ? 'II' : 'I' })) })
    expect(long.map(({ name, volume }) => `${volume}/${name}`)).toEqual(['I/I · Chapters 1–100', 'I/I · Chapters 101–200', 'I/I · Chapters 201–300', 'II/II'])
  })
  it('keeps the volume with the chapter in the library, and drops one that makes no sense', () => {
    const site = (volume?: string) => [1, 2].map((number) => ({ url: `https://site/${number}`, title: `الفصل ${number}`, number, dateText: null, ...(volume ? { volume } : {}) }))
    const { chapters } = mergeWebChapters([], site('المجلد 1'), { novel: true })
    expect(chapters.map((entry) => entry.volume)).toEqual(['المجلد 1', 'المجلد 1'])
    // Pages of a manga have volumes of their own.
    expect(mergeWebChapters([], site('المجلد 1')).chapters.some((entry) => 'volume' in entry)).toBe(false)
    const saved = (volume: unknown) => normalizeLibrary({ version: 1, series: [{ id: 'n', title: 'N', rootPath: 'https://site/n', chapters: [{ ...chapters[0], volume }] }] }).series[0].chapters[0]
    expect(saved('المجلد 1').volume).toBe('المجلد 1')
    expect('volume' in saved(7)).toBe(false)
    expect('volume' in saved(undefined)).toBe(false)
  })
  it('counts a prologue to the chapters behind it, not as 0.01', () => {
    const sections = novelSections({ chapters: [chapter(0.01, 'sea.txt#p', 'Prologue'), ...list(261, 'sea.txt')], volumeMap: null })
    expect(sections.map(({ name }) => name)).toEqual(['Chapters 1–99', 'Chapters 100–199', 'Chapters 200–261'])
    const extras = novelSections({ web: {} as Series['web'], chapters: [{ ...chapter(NaN, 'https://site/p'), label: 'المقدمة' }, ...list(200, 'https://site/')], volumeMap: null })
    expect(extras.map(({ name }) => name)).toEqual(['Chapters 1–99', 'Chapters 100–199', 'Chapters 200–200'])
  })
  it('finds the chapters of every volume by the number they have there', () => {
    const books = [1, 2, 3].flatMap((volume) => Array.from({ length: 14 }, (_, index) => chapter((volume - 1) * 14 + index + 1, `Lamp v0${volume}.epub#${volume}-${index + 1}`, `Chapter ${index + 1}: Night`)))
    expect(findChapters(books, '3').map((entry) => entry.key).slice(0, 4)).toEqual(['3', '17', '31', '13'])
    // Nothing is called 30: the thirtieth.
    expect(findChapters(books, '30').map((entry) => entry.key)).toEqual(['30'])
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

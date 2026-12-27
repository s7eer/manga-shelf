import { describe, expect, it } from 'vitest'
import type { Addition, Misfit } from '../src/renderer/src/translation-files/compare'
import { asStart, chapterWords, chaptersAdded, linesOf, nameForOthers } from '../src/renderer/src/translation-files/words'
import type { ChapterTranslation } from '../src/shared/translate'
import type { FileChapter, TranslationFile } from '../src/shared/translation-file'
import type { Chapter } from '../src/shared/types'

const called = (...names: (string | number)[]) => names.map((name) => (typeof name === 'number' ? { number: name, name: `Chapter ${name}` } : { number: Number(/\d+/.exec(name)?.[0] ?? Number.NaN) || null, name }))
const doc = (...numbers: number[]): ChapterTranslation => ({ version: 1, pageCount: 20, pages: Object.fromEntries(numbers.map((page) => [page, []])) })
const all = Array.from({ length: 20 }, (_, at) => at + 1)
const pages = (number: number | null, name = `Chapter ${number}`, translation = doc(...all)): FileChapter => ({ kind: 'pages', number, name, shapes: [], translation })
const text = (number: number, name: string, done = 10): FileChapter => ({ kind: 'text', number, name, translation: { version: 1, count: 10, paragraphs: Object.fromEntries(all.slice(0, done).map((n) => [n, 'سطر'])), marks: {}, names: {} } })
const chapter = (number: number, label: string, more: Partial<Chapter> = {}): Chapter => ({ key: label, number, label, file: label, variants: [], ...more })
const addition = (from: FileChapter, here?: Chapter, web = false, own: ChapterTranslation | null = null): Addition =>
  ({ chapter: from, targets: [{ key: { kind: 'text', chapter: 'x' }, variant: null, own, standing: 'new', chapter: here, work: here && { id: 'w', web: web ? {} : undefined } }] }) as unknown as Addition

describe('chapters in a sentence', () => {
  it('are their numbers', () => {
    expect(chapterWords(called(307))).toBe('chapter 307')
    expect(chapterWords(called(309, 307, 308, 312))).toBe('chapters 307-309, 312')
    expect(chapterWords(called(1, 3, 5, 7, 9))).toBe('5 chapters')
  })
  it('are whole volumes where they are', () => {
    expect(chapterWords(called('Volume 3'))).toBe('volume 3')
    expect(chapterWords(called('Volume 3', 'Volume 4'))).toBe('volumes 3-4')
    expect(chapterWords(called('Volume 3', 4))).toBe('2 chapters')
  })
  it('have a name of their own when it is short, and keep it on its side', () => {
    expect(chapterWords([{ number: 1, name: 'Season 2 Chapter 1' }])).toBe('Season 2 Chapter 1')
    expect(chapterWords([{ number: null, name: 'Extra: Rain' }])).toBe('Extra: Rain')
    expect(chapterWords([{ number: 12, name: 'Chapter 12: The Long Way Home in the Rain' }])).toBe('chapter 12')
    expect(chapterWords([{ number: 12, name: '12' }])).toBe('chapter 12')
    expect(chapterWords([{ number: null, name: 'فصل خاص' }])).toBe('\u2068فصل خاص\u2069')
  })
})

describe('what came', () => {
  it('goes by the names the chapters have here', () => {
    expect(chaptersAdded([addition(pages(3, 'Volume 3'), chapter(3, 'Volume 3'))])).toBe('volume 3 is in Arabic now.')
    expect(chaptersAdded([addition(pages(3)), addition(pages(4))])).toBe('chapters 3-4 are in Arabic now.')
    expect(chaptersAdded([addition(pages(3), chapter(3, 'Chapter 3'))])).toBe('chapter 3 is in Arabic now.')
    expect(chaptersAdded([addition(pages(3), chapter(3, 'Chapter 3'))], 'en')).toBe('chapter 3 is in English now.')
  })
  it('says when it is only a part of a chapter', () => {
    const part = (number: number, own: ChapterTranslation | null = null) => addition(pages(number, undefined, doc(1, 2, 3)), undefined, false, own)
    expect(chaptersAdded([part(1)])).toBe('a part of chapter 1 is in Arabic now.')
    expect(chaptersAdded([addition(pages(1)), part(2), addition(pages(3))])).toBe('chapters 1-3 are in Arabic now, chapter 2 only in part.')
    expect(chaptersAdded([part(1), part(2)])).toBe('parts of chapters 1-2 are in Arabic now.')
    // The rest of it was here before.
    expect(chaptersAdded([part(1, doc(...all.slice(3)))])).toBe('chapter 1 is in Arabic now.')
    expect(chaptersAdded([addition(text(1, 'One', 4))])).toBe('a part of One is in Arabic now.')
    // Nobody translates the stars between two parts of a text.
    expect(chaptersAdded([addition(text(1, 'One', 9))])).toBe('One is in Arabic now.')
  })
  it('can stand at the beginning of a sentence', () => {
    expect(['chapter 3 is', 'volumes 1-2 are', 'a part of chapter 3 is', 'parts of chapters 1-2 are', 'extra: Rain is', '12 chapters are', 'chapterhouse is'].map(asStart))
      .toEqual(['Chapter 3 is', 'Volumes 1-2 are', 'A part of chapter 3 is', 'Parts of chapters 1-2 are', 'extra: Rain is', '12 chapters are', 'chapterhouse is'])
  })
  it('does not go by the place a chapter has in a book', () => {
    expect(chaptersAdded([addition(text(12, 'Chapter 12'), chapter(14, 'Chapter 12: Home', { kind: 'text' }))])).toBe('chapter 12: Home is in Arabic now.')
    expect(chaptersAdded([addition(text(12, 'x'), chapter(14, 'x', { kind: 'text' })), addition(text(13, 'y'), chapter(15, 'y', { kind: 'text' }))])).toBe('2 chapters are in Arabic now.')
    expect(chaptersAdded([addition(text(12, 'x'), chapter(12, 'x', { kind: 'text' }), true), addition(text(13, 'y'), chapter(13, 'y', { kind: 'text' }), true)])).toBe('chapters 12-13 are in Arabic now.')
  })
})

it('says why chapters were left alone, those with one reason together', () => {
  const file = { title: 'x', site: { id: 'inkwell', url: 'https://www.somewhere.com/x' } } as unknown as TranslationFile
  const misfits: Misfit[] = [{ chapter: pages(1), why: 'chapter' }, { chapter: pages(2), why: 'count', here: 1 }, { chapter: pages(3), why: 'chapter' }, { chapter: pages(4), why: 'unknown' }]
  expect(linesOf(misfits, file)).toEqual([
    { chapters: 'Chapters 1, 3', reason: 'not in your library' }, { chapters: 'Chapter 2', reason: '1 page here, 20 in the file' }, { chapters: 'Chapter 4', reason: 'its pages cannot be compared' }
  ])
})

it('does not count the pages of thirty other chapters', () => {
  const lines = (from: number) => linesOf(Array.from({ length: from }, (_, at): Misfit => ({ chapter: pages(at + 1), why: 'count', here: at + 1 })), { title: 'x' } as TranslationFile)
  expect(lines(4)).toHaveLength(4)
  expect(lines(30)).toEqual([{ chapters: 'Chapters 1-30', reason: 'another number of pages here' }])
})

it('gives no name of a file on this disk to somebody else, where a number does', () => {
  const name = (label: string, number: number, more: Partial<Chapter> = {}, web = false) => nameForOthers({ web: web ? {} as never : undefined }, chapter(number, label, more))
  expect(name('Chapter 12', 12)).toBe('Chapter 12')
  expect(name('Volume 3', 3)).toBe('Volume 3')
  expect(name('Season 2 Chapter 4.5', 4.5)).toBe('Season 2 Chapter 4.5')
  expect(name('Berserk 012 (from my friend Omar)', 12)).toBe('Chapter 12')
  expect(name('Extra - Rain', Number.NaN)).toBe('Extra - Rain')
  expect(name('Chapter 12: Home', 12, { kind: 'text', file: 'The Long Way.epub#c12' })).toBe('Chapter 12: Home')
  // A text without a heading is called by its file.
  expect(name('Chapter 12 (from Omar)', 12, { kind: 'text', file: 'The Long Way - Chapter 12 (from Omar).txt#1' })).toBe('Chapter 12')
  expect(name('الفصل 12', 12, {}, true)).toBe('الفصل 12')
})

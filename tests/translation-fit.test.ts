import { describe, expect, it } from 'vitest'
import { match } from '../src/renderer/src/novel/translated-text'
import type { NovelTranslation } from '../src/shared/novel'
import { textHash } from '../src/shared/text-hash'
import type { ChapterTranslation } from '../src/shared/translate'
import type { PagesInFile, TextInFile, TranslationFile } from '../src/shared/translation-file'
import { addressIn, asWrittenHere, candidatesFor, isPageOf, isSameTranslation, isSameWork, joinTranslation, pagesFit, standingOf, textFits, textHere } from '../src/shared/translation-fit'
import type { Chapter } from '../src/shared/types'

/** The pages of one scan, as large as their paper was: none is quite like the next one. */
const SCAN = [0.689, 0.7012, 0.6987, 0.7051, 1.4093, 0.6998, 0.7034, 0.6961]
const line = (text: string, box = [0.3, 0.2, 0.7, 0.3]) => ({ box, text }) as ChapterTranslation['pages'][string][number]
const pages = (shapes: number[], silent: number[] = []): PagesInFile => ({
  kind: 'pages', number: 5, name: 'Chapter 5', shapes,
  translation: { version: 1, pageCount: shapes.length || 8, pages: Object.fromEntries(Array.from({ length: shapes.length || 8 }, (_, at) => [at + 1, silent.includes(at + 1) ? [] : [line(`سطر ${at}`)]])) }
})
const here = (shapes: number[]) => ({ count: shapes.length, shapes })

describe('the pages of a file and the pages that are here', () => {
  it('fit when each has the same shape, however large it is', () => {
    expect(pagesFit(pages(SCAN), here(SCAN))).toBe('fits')
    // The same scan 800 pixels wide: its height was rounded.
    expect(pagesFit(pages(SCAN), here(SCAN.map((shape) => 800 / Math.round(800 / shape))))).toBe('fits')
  })
  it('do not fit when there are more of them or fewer', () => {
    expect(pagesFit(pages(SCAN), here(SCAN.slice(1)))).toBe('count')
    expect(pagesFit(pages(SCAN), here([...SCAN, 0.7]))).toBe('count')
  })
  it('do not fit when they are of another scan, or stand one page further on', () => {
    expect(pagesFit(pages(SCAN), here(SCAN.map((shape) => shape * 1.03)))).toBe('shapes')
    expect(pagesFit(pages([...SCAN.slice(1), 0.66], [8]), here([0.66, ...SCAN.slice(1)]))).toBe('shapes')
    // Pages of one size, and a group's own page before them instead of behind them. The first and the last page have no words.
    const even = Array.from({ length: 9 }, () => 0.7)
    expect(pagesFit(pages([...even, 0.62], [1, 10]), here([0.62, ...even]))).toBe('shapes')
  })
  it('fit when only one page without words is another one: groups put their own page there', () => {
    const last = [...SCAN.slice(0, 7), 0.9]
    expect(pagesFit(pages(SCAN, [8]), here(last))).toBe('fits')
    expect(pagesFit(pages(SCAN), here(last))).toBe('shapes')
    expect(pagesFit(pages([0.7, 0.8], [2]), here([0.7, 0.9]))).toBe('shapes')
  })
  it('are not taken for the same when too little is known of them', () => {
    expect(pagesFit(pages([]), here(SCAN))).toBe('unknown')
    expect(pagesFit(pages([...SCAN.slice(0, 3), 0, 0, 0, 0, 0]), here(SCAN))).toBe('unknown')
    expect(pagesFit(pages(SCAN), here(SCAN.map(() => 0)))).toBe('unknown')
    // Two of the few that are known are other ones: that says enough.
    expect(pagesFit(pages([0.5, 0.5, 0.7, 0, 0, 0, 0, 0]), here(SCAN))).toBe('shapes')
    expect(pagesFit(pages([...SCAN.slice(0, 6), 0, 0]), here(SCAN))).toBe('fits')
  })
})

describe('the paragraphs of a file and the text that is here', () => {
  const texts = ['Chapter 12', ...Array.from({ length: 10 }, (_, at) => `Sentence number ${at}.`)]
  const text = (from: readonly string[], more: Partial<NovelTranslation> = {}): TextInFile => ({
    kind: 'text', number: 12, name: 'Chapter 12',
    translation: { version: 1, count: from.length - 1, paragraphs: Object.fromEntries(from.map((_, n) => [n, `فقرة ${n}`])), marks: Object.fromEntries(from.map((words, n) => [n, textHash(words)])), names: {}, ...more }
  })
  it('belong together by the marks of the paragraphs, wherever they stand', () => {
    expect(textFits(text(texts), textHere(texts))).toBe(true)
    expect(textFits(text(texts), textHere(['', 'A note of the translator.', ...texts.slice(1)]))).toBe(true)
    // Some of them were corrected since.
    expect(textFits(text(texts), textHere(texts.map((words, n) => (n % 3 ? words : `${words}!`))))).toBe(true)
  })
  it('do not belong together because of a few that stand in every chapter', () => {
    expect(textFits(text(texts), textHere(['Chapter 12', 'Another story.', '***', 'Sentence number 3.']))).toBe(false)
    expect(textFits(text(texts), textHere([]))).toBe(false)
  })
  it('without marks need as many paragraphs', () => {
    expect(textFits(text(texts, { marks: {} }), textHere(texts))).toBe(true)
    expect(textFits(text(texts, { marks: {} }), textHere(texts.slice(1)))).toBe(false)
  })
})

describe('which work it is', () => {
  const file: Pick<TranslationFile, 'title' | 'also' | 'anilist' | 'site'> = { title: 'Shingeki no Kyojin', also: ['Attack on Titan'], anilist: 53390, site: { id: 'inkwell', url: 'https://inkwell.example/title/abc' } }
  it('is known by its page on the site, also after the site has moved', () => {
    expect(isSameWork(file, { names: ['X'], web: { sourceId: 'inkwell', url: 'https://inkwell.example/title/abc' } })).toBe(true)
    const moved = { ...file, site: { id: 'custom:old.com' as const, url: 'https://old.com/manga/titan/' } }
    expect(isSameWork(moved, { names: ['X'], web: { sourceId: 'custom:old.com', url: 'https://new.net/manga/titan' } })).toBe(true)
    expect(isSameWork(moved, { names: ['X'], web: { sourceId: 'custom:new.net', url: 'https://new.net/manga/titan' } })).toBe(false)
  })
  it('by its entry at AniList, or by one of its titles', () => {
    expect(isSameWork(file, { names: ['هجوم العمالقة'], anilist: 53390 })).toBe(true)
    expect(isSameWork(file, { names: ['attack on TITAN!'] })).toBe(true)
    expect(isSameWork(file, { names: ['Attack on Titan: Before the Fall'], anilist: 1 })).toBe(false)
    expect(isSameWork({ title: '', also: ['...'] }, { names: ['', '!!'] })).toBe(false)
  })
})

describe('a file from somebody whose site has another name or another address', () => {
  const file: TranslationFile = {
    language: 'ar', title: 'Titan', also: [], names: [], site: { id: 'custom:old.com', url: 'https://old.com/manga/titan/' },
    chapters: [{ ...pages(SCAN), url: 'https://old.com/manga/titan/1/?style=list' }, { ...pages(SCAN), url: 'https://pictures.net/1' }, pages(SCAN)]
  }
  const written = (sites: Parameters<typeof asWrittenHere>[1], from = file) => { const { site, chapters } = asWrittenHere(from, sites); return [site?.id, site?.url, ...chapters.map(({ url }) => url)] }
  it('gets the address the site has here, where it goes by the same name', () => {
    expect(written([{ id: 'inkwell', baseUrl: 'https://inkwell.example' }, { id: 'custom:old.com', baseUrl: 'https://new.net/' }]))
      .toEqual(['custom:old.com', 'https://new.net/manga/titan/', 'https://new.net/manga/titan/1/?style=list', 'https://pictures.net/1', undefined])
  })
  it('gets the name the site has here, where it was added under its new address', () => {
    expect(written([{ id: 'custom:elsewhere.com', baseUrl: 'https://www.old.com' }]))
      .toEqual(['custom:elsewhere.com', 'https://old.com/manga/titan/', 'https://old.com/manga/titan/1/?style=list', 'https://pictures.net/1', undefined])
  })
  it('leads only to pages of a site that is here', () => {
    expect(['https://old.com/1', 'https://www.old.com/1', 'https://m.old.com/1', 'https://old.com.evil.net/1', 'https://com/1', 'old.com'].map((url) => isPageOf(url, 'https://www.old.com'))).toEqual([true, true, true, false, false, false])
  })
  it('stays as it is when nothing differs, or nobody has the site here', () => {
    expect(asWrittenHere(file, [])).toBe(file)
    expect(written([{ id: 'custom:old.com', baseUrl: 'https://www.old.com' }])).toEqual(['custom:old.com', 'https://old.com/manga/titan/', 'https://old.com/manga/titan/1/?style=list', 'https://pictures.net/1', undefined])
    // The pages of a site may be asked for at a host of their own.
    expect(written([{ id: 'custom:old.com', baseUrl: 'https://api.old.com' }])[1]).toBe('https://old.com/manga/titan/')
    expect(written([{ id: 'inkwell', baseUrl: 'https://told.com' }])).toEqual(['custom:old.com', 'https://old.com/manga/titan/', 'https://old.com/manga/titan/1/?style=list', 'https://pictures.net/1', undefined])
  })
})

describe('which chapter it is', () => {
  const chapter = (number: number, label = `Chapter ${number}`, more: Partial<Chapter> = {}): Chapter => ({ key: label, number, label, file: `${label}.cbz`, variants: [], ...more })
  const all = [chapter(5), chapter(5, 'Season 2, chapter 5'), chapter(5.5), chapter(6), chapter(Number.NaN, 'Extra: Rain')]
  it('goes by the number, the one of the same name first', () => {
    expect(candidatesFor({ number: 6, name: 'Titan 6' }, [chapter(6, 'Titan 006 v2'), chapter(6, 'Titan 6')]).map(({ label }) => label)).toEqual(['Titan 6', 'Titan 006 v2'])
    expect(candidatesFor({ number: 5.5, name: 'x' }, all)).toHaveLength(1)
    expect(candidatesFor({ number: 7, name: 'Chapter 6' }, all)).toHaveLength(0)
  })
  it('is not the one with this number in another season, or in another volume where each begins at 1', () => {
    const labels = (name: string, chapters: Chapter[]) => candidatesFor({ number: 5, name }, chapters).map(({ label }) => label)
    expect(labels('Season 2, chapter 5', all)).toEqual(['Season 2, chapter 5'])
    expect(labels('S2 - Chapter 5', all)).toEqual(['Season 2, chapter 5'])
    expect(labels('Chapter 5', all)).toEqual(['Chapter 5'])
    expect(labels('Volume 2 Chapter 5', [chapter(5, 'Volume 1 Chapter 5'), chapter(5, 'Volume 2 Chapter 5')])).toEqual(['Volume 2 Chapter 5'])
    // Somebody has only the second season, and does not call it that: its pages decide.
    expect(labels('Season 2 Chapter 5', [chapter(5)])).toEqual(['Chapter 5'])
    expect(labels('Season 3 Chapter 5', all)).toEqual(['Chapter 5', 'Season 2, chapter 5'])
  })
  it('goes by the name when it has no number', () => {
    expect(candidatesFor({ number: null, name: 'extra rain' }, all).map(({ label }) => label)).toEqual(['Extra: Rain'])
    expect(candidatesFor({ number: null, name: '' }, all)).toHaveLength(0)
  })
  it('is the same address, or the same page of the site under its new name', () => {
    const web = { sourceId: 'custom:old.com' as const, url: 'https://new.net/manga/titan/' }
    const listed = [chapter(1, 'Chapter 1', { file: 'https://new.net/manga/titan/1/' }), chapter(2, 'Chapter 2', { file: 'https://new.net/manga/titan/2/?part=2' })]
    expect(addressIn('https://new.net/manga/titan/1/', undefined, { web, chapters: listed })?.label).toBe('Chapter 1')
    expect(addressIn('https://old.com/manga/titan/2?part=2', 'custom:old.com', { web, chapters: listed })?.label).toBe('Chapter 2')
    expect(addressIn('https://old.com/manga/titan/2?part=2', 'inkwell', { web, chapters: listed })).toBeUndefined()
    expect(addressIn('https://old.com/manga/titan/3', 'custom:old.com', { web, chapters: listed })).toBeUndefined()
  })
})

describe('beside a translation that is here already', () => {
  const doc = (entries: Record<number, ReturnType<typeof line>[]>): ChapterTranslation => ({ version: 1, pageCount: 3, pages: entries })
  const theirs: PagesInFile = { kind: 'pages', number: 1, name: '', shapes: [], translation: doc({ 1: [line('أ')], 2: [], 3: [line('ج')] }) }

  it('nothing is there, it is the same one, or it is only a part of it', () => {
    expect(standingOf(theirs, null)).toBe('new')
    expect(standingOf(theirs, doc({}))).toBe('new')
    // A file rounds the places.
    expect(standingOf(theirs, doc({ 1: [line('أ', [0.300001, 0.2, 0.7, 0.3])], 2: [], 3: [line('ج')] }))).toBe('same')
    expect(standingOf(theirs, doc({ 1: [line('أ')], 2: [] }))).toBe('more')
  })
  it('or it says something else, and then nobody loses theirs without being asked', () => {
    const own = doc({ 1: [line('مختلف')] })
    expect(standingOf(theirs, own)).toBe('clash')
    expect(standingOf(theirs, doc({ 2: [line('هنا كلام')] }))).toBe('clash')
    expect(standingOf(theirs, doc({ 1: [line('أ', [0.1, 0.2, 0.7, 0.3])] }))).toBe('clash')
    expect((joinTranslation(theirs, own, false) as ChapterTranslation).pages).toEqual({ 1: [line('مختلف')], 2: [], 3: [line('ج')] })
    expect((joinTranslation(theirs, own, true) as ChapterTranslation).pages).toEqual(theirs.translation.pages)
  })
  it('a page that only the older one has stays, whichever is taken', () => {
    const some: PagesInFile = { ...theirs, translation: doc({ 1: [line('أ')] }) }
    for (const replace of [true, false]) expect(Object.keys((joinTranslation(some, doc({ 1: [line('ب')], 3: [line('ج')] }), replace) as ChapterTranslation).pages)).toEqual(['1', '3'])
  })
  it('goes by the paragraphs of a novel, with their marks and names', () => {
    const novel = (paragraphs: Record<number, string>, marks: Record<number, string>, names = {}): NovelTranslation => ({ version: 1, count: 4, paragraphs, marks, names })
    const text: TextInFile = { kind: 'text', number: 1, name: '', translation: novel({ 1: 'أ', 2: 'ب' }, { 1: 'm1', 2: 'm2' }, { Salem: 'سالم' }) }
    expect(standingOf(text, novel({ 1: 'أ' }, { 1: 'm1' }))).toBe('more')
    expect(standingOf(text, novel({ 1: 'آخر' }, { 1: 'm1' }))).toBe('clash')
    expect(joinTranslation(text, novel({ 1: 'آخر', 3: 'ج' }, { 1: 'm1', 3: 'm3' }, { Salem: 'سليم' }), false)).toEqual(novel({ 1: 'آخر', 2: 'ب', 3: 'ج' }, { 1: 'm1', 2: 'm2', 3: 'm3' }, { Salem: 'سليم' }))
  })
  it('knows a paragraph of a novel by its mark where the two texts are counted otherwise', () => {
    /** Paragraphs `from` to `to` of a text, in somebody's words. */
    const kept = (text: readonly string[], from: number, to: number, words: string): NovelTranslation => {
      const numbers = text.map((_, n) => n).slice(from, to + 1)
      return { version: 1, count: text.length - 1, paragraphs: Object.fromEntries(numbers.map((n) => [n, `${words} ${text[n]}`])), marks: Object.fromEntries(numbers.map((n) => [n, textHash(text[n])])), names: {} }
    }
    const inFile = ['', 'one', 'two', 'three', 'four', 'five']
    const text = ['', 'A note of the translator.', ...inFile.slice(1)]
    const theirs = (words: string): TextInFile => ({ kind: 'text', number: 1, name: '', translation: kept(inFile, 1, 5, words) })
    /** What the reader shows of it. */
    const shown = (joined: ReturnType<typeof joinTranslation>): string[] => { const lines = match(joined as NovelTranslation, text); return text.slice(1).map((_, at) => lines[at + 1] ?? '-') }
    const mine = kept(text, 1, 3, 'mine')
    expect(standingOf(theirs('mine'), mine)).toBe('more')
    expect(standingOf(theirs('mine'), kept(text, 1, 6, 'mine'))).toBe('same')
    expect(standingOf(theirs('friend'), mine)).toBe('clash')
    expect(shown(joinTranslation(theirs('friend'), mine, false))).toEqual(['mine A note of the translator.', 'mine one', 'mine two', 'friend three', 'friend four', 'friend five'])
    expect(shown(joinTranslation(theirs('friend'), mine, true))).toEqual(['mine A note of the translator.', 'friend one', 'friend two', 'friend three', 'friend four', 'friend five'])
  })
  it('is the same one only when both have the same pages in the same words', () => {
    const own = doc({ 1: [line('أ')], 2: [] })
    expect(isSameTranslation(own, doc({ 1: [line('أ', [0.300001, 0.2, 0.7, 0.3])], 2: [] }))).toBe(true)
    for (const other of [null, doc({}), doc({ 1: [line('أ')] }), doc({ 1: [line('أ')], 3: [] }), doc({ 1: [line('ب')], 2: [] })]) expect(isSameTranslation(own, other)).toBe(false)
    expect(isSameTranslation(null, doc({}))).toBe(true)
  })
})

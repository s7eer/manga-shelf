import { describe, expect, it } from 'vitest'
import { keepChapterKeys, sameTitle, withMoreChapters } from '../src/shared/chapter-list'
import { inReadingOrder, parseChapterFiles } from '../src/shared/scan-rules'
import type { Chapter, ScanResult } from '../src/shared/types'

const chapter = (key: string, file: string, extra: Partial<Chapter> = {}): Chapter => ({ key, number: Number(key), label: `Chapter ${key}`, file, variants: [], ...extra })

describe('keys of a library that exists', () => {
  it('stay, also for files whose number was read wrongly before', () => {
    // What 1.9.3 made of these names: the first "100" took the plain key, the others their whole name.
    const old = [chapter('100', 'Mob Psycho 100 - 001.cbz'), chapter('Mob Psycho 100 - 002', 'Mob Psycho 100 - 002.cbz'), chapter('1', 'Vol.1 Ch.1.pdf'), chapter('Vol.1 Ch.2', 'Vol.1 Ch.2.pdf')]
    const fresh = keepChapterKeys(old, parseChapterFiles(['Mob Psycho 100 - 001.cbz', 'Mob Psycho 100 - 002.cbz', 'Mob Psycho 100 - 003.cbz', 'Vol.1 Ch.1.pdf', 'Vol.1 Ch.2.pdf'], 'Mob Psycho 100'))
    expect(Object.fromEntries(fresh.map((item) => [item.file, item.key]))).toEqual({
      'Mob Psycho 100 - 001.cbz': '100', 'Mob Psycho 100 - 002.cbz': 'Mob Psycho 100 - 002', 'Mob Psycho 100 - 003.cbz': '3', 'Vol.1 Ch.1.pdf': '1', 'Vol.1 Ch.2.pdf': 'Vol.1 Ch.2'
    })
    // Number and name are read anew, so the order is right.
    expect(fresh.find((item) => item.key === '100')).toMatchObject({ number: 1, label: 'Chapter 1' })
  })

  it('are not given to a new file', () => {
    const old = [chapter('100', 'Zom 100 - 01.cbz')]
    const fresh = keepChapterKeys(old, parseChapterFiles(['Zom 100 - 01.cbz', 'Zom 100 - 100.cbz'], 'Zom 100'))
    expect(fresh.map((item) => [item.file, item.key])).toEqual([['Zom 100 - 01.cbz', '100'], ['Zom 100 - 100.cbz', 'Zom 100 - 100']])
  })

  it('go on when a file was renamed or converted', () => {
    const old = [chapter('5', 'Chapter 5.zip')]
    expect(keepChapterKeys(old, parseChapterFiles(['Chapter 005.cbz']))[0].key).toBe('5')
  })
})

describe('reading order', () => {
  it('puts season after season and what has no number at the end', () => {
    const list = ['S2 - Chapter 1.cbz', 'Extra.cbz', 'S1 - Chapter 2.cbz', 'Prologue.cbz', 'S1 - Chapter 1.cbz', 'S2 - Chapter 2.cbz'].map((file) => ({ file, number: Number(/(\d)\.cbz$/.exec(file)?.[1] ?? Number.NaN) }))
    expect(inReadingOrder(list).map((item) => item.file)).toEqual(['Prologue.cbz', 'S1 - Chapter 1.cbz', 'S1 - Chapter 2.cbz', 'S2 - Chapter 1.cbz', 'S2 - Chapter 2.cbz', 'Extra.cbz'])
  })

  it('leaves the chapters of a novel as they are numbered', () => {
    const list = [3, 1, 2].map((number) => ({ file: `Season 2 Vol ${4 - number}.epub#c${number}`, number, kind: 'text' as const }))
    expect(inReadingOrder(list).map((item) => item.number)).toEqual([1, 2, 3])
  })
})

describe('more files for a series', () => {
  const scan = (root: string, files: string[], extra: Partial<ScanResult> = {}): ScanResult => ({ rootPath: root, folderName: 'x', chapters: parseChapterFiles(files), suggestedVolumeMap: null, ...extra })
  const series = { title: 'Berserk', rootPath: 'F:\\Manga\\Berserk', volumeMap: null, chapters: [chapter('1', 'ch1.pdf'), chapter('3', 'ch3.pdf', { pageCount: 20 })] }

  it('join in their place, and keep what the series knows of its own', () => {
    const { scan: joined, added } = withMoreChapters(series, scan('D:\\New', ['Chapter 2.cbz', 'Chapter 4.cbz']))
    expect(added).toBe(2)
    expect(joined.chapters.map((item) => [item.key, item.absolutePath])).toEqual([['1', undefined], ['2', 'D:\\New\\Chapter 2.cbz'], ['3', undefined], ['4', 'D:\\New\\Chapter 4.cbz']])
    expect(keepChapterKeys(series.chapters, joined.chapters).map((item) => item.key)).toEqual(['1', '2', '3', '4'])
  })

  it('are not added twice', () => {
    const once = withMoreChapters(series, scan('D:\\New', ['Chapter 2.cbz'])).scan
    expect(withMoreChapters({ ...series, chapters: once.chapters }, scan('D:\\New', ['Chapter 2.cbz'])).added).toBe(0)
  })

  it('of a novel go on counting, with a volume for each book', () => {
    const text = (file: string, number: number) => ({ key: `v${file}-${number}`, number, label: `Chapter ${number}`, file: `${file}.epub#${number}`, kind: 'text' as const, variants: [] })
    const novel = { title: 'Overlord', rootPath: 'F:\\Books', volumeMap: null, chapters: [text('1', 1), text('1', 2)] }
    const more: ScanResult = { ...scan('F:\\Books', []), chapters: [text('2', 1), text('2', 2), text('2', 3)], suggestedKind: 'novel' }
    const { scan: joined, volumeMap, added } = withMoreChapters(novel, more)
    expect([joined.chapters.map((item) => item.number), volumeMap, added]).toEqual([[1, 2, 3, 4, 5], [2, 3], 3])
  })

  it('belong to a work by its name, in any alphabet', () => {
    expect(sameTitle('Tokyo Ghoul:re', 'tokyo ghoul re')).toBe(true)
    expect(sameTitle('هجوم العمالقة 2', 'قاتل الشياطين 2')).toBe(false)
    expect(sameTitle('???', '!!!')).toBe(false)
  })
})

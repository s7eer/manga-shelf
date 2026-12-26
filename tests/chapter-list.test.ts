import { describe, expect, it } from 'vitest'
import { isAllThere, joinBooks, keepChapterKeys, placesOf, sameTitle, volumesOfBooks, withMoreChapters, withoutEditions } from '../src/shared/chapter-list'
import { inReadingOrder, parseChapterFiles } from '../src/shared/scan-rules'
import type { Chapter, ScanResult } from '../src/shared/types'
import { SLOW, took } from './slow'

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

  it('keeps the plain number free for its own volume when a different one takes its place', () => {
    const old = parseChapterFiles(['Volume 1/Chapter 1.cbz'])
    const fresh = parseChapterFiles(['Volume 2/Chapter 01.cbz'])
    expect(keepChapterKeys(old, fresh)[0].key).not.toBe(old[0].key)
  })

  it('does not guess between two files of one number in a volume', () => {
    const old = [chapter('first', 'Volume 2/Chapter 1.cbz'), chapter('second', 'Volume 2/Chapter 01.cbz')]
    const fresh = parseChapterFiles(['Volume 2/Chapter 001.cbz'])
    expect(keepChapterKeys(old, fresh)[0].key).toBe('1')
    const numbered = [{ ...old[0], key: '1' }, old[1]]
    expect(keepChapterKeys(numbered, fresh)[0].key).not.toBe('1')
    expect(keepChapterKeys(old.slice(0, 1), parseChapterFiles(['Volume 2/Chapter 001.cbz', 'Volume 2/Chapter 0001.cbz']))
      .map(({ key }) => key)).not.toContain('first')
  })

  it('go on when a file was renamed or converted', () => {
    const old = [chapter('5', 'Chapter 5.zip')]
    expect(keepChapterKeys(old, parseChapterFiles(['Chapter 005.cbz']))[0].key).toBe('5')
  })
})

describe('a second copy of a chapter', () => {
  const root = 'F:\\Downloads\\Work'
  const old = [chapter('1', 'Chapter 1.cbz', { variants: [{ name: 'Group B', file: '[Group B] Chapter 1.cbz', kind: 'zip', absolutePath: `${root}\\[Group B] Chapter 1.cbz` }] })]
  const files = (list: string[]): string[] => withoutEditions(old, parseChapterFiles(list), root).map((item) => item.file)
  it('stays an edition of it when the folder is read again', () => {
    expect(files(['Chapter 1.cbz', '[Group B] Chapter 1.cbz', 'Chapter 2.cbz'])).toEqual(['Chapter 1.cbz', 'Chapter 2.cbz'])
  })
  it('is the chapter when the work is read from its folder now, also under the very same name', () => {
    const more = 'E:\\More\\Work'
    const before = [1, 2].map((n) => chapter(String(n), `Chapter ${n}.cbz`, { variants: [{ name: 'copy', file: `Chapter ${n}.cbz`, kind: 'zip', absolutePath: `${more}\\Chapter ${n}.cbz` }] }))
    expect(withoutEditions(before, parseChapterFiles(['Chapter 1.cbz', 'Chapter 2.cbz']), more).map((item) => item.file)).toEqual(['Chapter 1.cbz', 'Chapter 2.cbz'])
  })
  it('is the chapter once the first one is gone', () => {
    expect(files(['[Group B] Chapter 1.cbz', 'Chapter 2.cbz'])).toEqual(['[Group B] Chapter 1.cbz', 'Chapter 2.cbz'])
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

describe('a chapter is known by where it lies', () => {
  const keys = (old: Chapter[], files: string[], root = 'F:\\Manga\\Mob'): string[] => keepChapterKeys(old, parseChapterFiles(files), root).map((item) => `${item.file}=${item.key}`)

  it('also when it was downloaded into the folder of its series, under a key of an earlier version', () => {
    const old = [chapter('100', 'Mob Psycho 100 - 001.cbz', { absolutePath: 'F:/Manga/Mob/Mob Psycho 100 - 001.cbz' }), chapter('7', 'Chapter #7.cbz', { absolutePath: 'f:\\manga\\mob\\Chapter #7.cbz' })]
    expect(keys(old, ['Mob Psycho 100 - 001.cbz', 'Mob Psycho 100 - 002.cbz', 'Chapter #7.cbz'])).toEqual(['Mob Psycho 100 - 001.cbz=100', 'Mob Psycho 100 - 002.cbz=2', 'Chapter #7.cbz=7'])
  })

  it('and by its name when the work was moved, or the file was laid into its folder', () => {
    const old = [chapter('100', 'Mob Psycho 100 - 001.cbz', { absolutePath: 'D:\\Downloads\\Mob\\Mob Psycho 100 - 001.cbz' })]
    expect(keys(old, ['Mob Psycho 100 - 001.cbz'])).toEqual(['Mob Psycho 100 - 001.cbz=100'])
  })

  it('and goes on as an edition when its number turns up in the folder of the series', () => {
    const old = [chapter('1', 'ch1.cbz'), chapter('5', 'Chapter 5.cbz', { kind: 'zip', absolutePath: 'D:\\Colour\\Chapter 5.cbz' }), chapter('6', 'Chapter 6.cbz', { kind: 'zip', absolutePath: 'D:\\Colour\\Chapter 6.cbz' })]
    const fresh = keepChapterKeys(old, parseChapterFiles(['ch1.cbz', 'ch5.cbz', 'Chapter 6.cbz']), 'F:\\Manga\\Mob')
    expect(fresh.map((item) => [item.key, item.variants])).toEqual([
      ['1', []], ['5', [{ name: 'Colour', file: 'Chapter 5.cbz', kind: 'zip', absolutePath: 'D:\\Colour\\Chapter 5.cbz' }]],
      // The very same name: that file was moved here.
      ['6', []]
    ])
  })

  it('so that a chapter of the same name from another folder is kept beside it, as an edition named after that folder', () => {
    const series = { title: 'Mob', rootPath: 'F:\\Manga\\Mob', chapters: [chapter('1', 'ch1.cbz'), chapter('2', 'Chapter #2.cbz')] }
    const more: ScanResult = { rootPath: 'D:\\Colour', folderName: 'Colour', chapters: parseChapterFiles(['ch1.cbz', 'ch3.cbz']), suggestedVolumeMap: null }
    const { scan, added, editions } = withMoreChapters(series, more)
    expect([added, editions]).toEqual([1, 1])
    const joined = keepChapterKeys(series.chapters, scan.chapters, series.rootPath)
    expect(joined.map((item) => [item.key, item.file, item.absolutePath])).toEqual([['1', 'ch1.cbz', undefined], ['2', 'Chapter #2.cbz', undefined], ['3', 'ch3.cbz', 'D:\\Colour\\ch3.cbz']])
    expect(joined[0].variants).toEqual([{ name: 'Colour', file: 'ch1.cbz', kind: 'zip', absolutePath: 'D:\\Colour\\ch1.cbz' }])
    // Chosen again, from there or from the folder of the series itself, nothing is new.
    const after = { ...series, chapters: joined as typeof series.chapters }
    expect(withMoreChapters(after, more)).toMatchObject({ added: 0, editions: 0 })
    const own = { ...more, rootPath: 'F:\\Manga\\Mob', chapters: parseChapterFiles(['ch1.cbz', 'Chapter #2.cbz']) }
    expect(withMoreChapters(series, own)).toMatchObject({ added: 0, editions: 0 })
    expect([more, own].map((scan) => [isAllThere(scan, placesOf([series])), isAllThere(scan, placesOf([after]))])).toEqual([[false, true], [true, true]])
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

  it('that are the same chapters once more never stand in the list twice', () => {
    const naruto = { title: 'Naruto', rootPath: 'F:\\Manga\\Naruto', chapters: parseChapterFiles(['Chapter 1.cbz', 'Chapter 2.cbz', 'S2 Chapter 1.cbz', 'Extra.cbz']).map((item) => chapter(item.key, item.file, item)) }
    const { scan: joined, added, editions } = withMoreChapters(naruto, scan('D:\\Old PC\\Naruto', ['Chapter 1.cbz', 'Naruto 002.cbz', 'Chapter 3.cbz', 'S2 Ch 1.cbz', 'Extra.cbz']))
    expect([added, editions]).toEqual([2, 3])
    expect(joined.chapters.map((item) => [item.label, item.variants.map((variant) => [variant.name, variant.absolutePath])])).toEqual([
      ['Chapter 1', [['copy', 'D:\\Old PC\\Naruto\\Chapter 1.cbz']]], ['Chapter 2', [['copy', 'D:\\Old PC\\Naruto\\Naruto 002.cbz']]], ['Chapter 3', []],
      ['Season 2 Chapter 1', [['copy', 'D:\\Old PC\\Naruto\\S2 Ch 1.cbz']]], ['Extra', []], ['Extra', []]
    ])
  })

  it('are compared with a large library at once', async () => {
    const works = Array.from({ length: 60 }, (_, work) => ({ rootPath: `F:\\Manga\\${work}`, chapters: parseChapterFiles(Array.from({ length: 500 }, (__, n) => `Chapter ${n + 1}.cbz`)).map((item) => chapter(item.key, item.file, item)) }))
    const chosen = scan('D:\\New', Array.from({ length: 200 }, (_, n) => `Chapter ${n + 1}.cbz`))
    const compare = () => { const places = placesOf(works); for (let title = 0; title < 100; title++) expect(isAllThere(chosen, places)).toBe(false) }
    // One title alone took 0.26 s before, because all chapters of all works were put in order for it.
    expect(await took(compare)).toBeLessThan(1000 * SLOW)
  })

  it('are not added twice', () => {
    const once = withMoreChapters(series, scan('D:\\New', ['Chapter 2.cbz'])).scan
    expect(withMoreChapters({ ...series, chapters: once.chapters }, scan('D:\\New', ['Chapter 2.cbz'])).added).toBe(0)
  })

  it('belong to a work by its name, in any alphabet', () => {
    expect(sameTitle('Tokyo Ghoul:re', 'tokyo ghoul re')).toBe(true)
    expect(sameTitle('هجوم العمالقة 2', 'قاتل الشياطين 2')).toBe(false)
    expect(sameTitle('???', '!!!')).toBe(false)
  })
})

describe('the books of a novel', () => {
  /** `count` chapters of "Overlord v0N.epub", numbered from `from` on. */
  const book = (volume: number, count = 3, from = 1, extra: Partial<Chapter> = {}): Chapter[] => Array.from({ length: count }, (_, i) =>
    ({ key: `v${volume}-c${i + 1}`, number: from + i, label: `Chapter ${i + 1}`, file: `Overlord v0${volume}.epub#c${i + 1}`, kind: 'text' as const, variants: [], ...extra }))
  const found = (chapters: Chapter[], covers?: Record<string, string>, rootPath = 'F:\\Books'): ScanResult => ({ rootPath, folderName: 'Overlord', chapters, suggestedVolumeMap: null, suggestedKind: 'novel', covers })
  const novel = (chapters: Chapter[], extra = {}) => ({ title: 'Overlord', rootPath: 'F:\\Books', chapters, volumeMap: null, customCovers: {}, ...extra })
  const row = (chapters: Pick<Chapter, 'number' | 'key'>[]): string => chapters.map((item) => `${item.number}=${item.key}`).join(' ')

  it('go on counting, each as a volume with its cover', () => {
    const series = novel([...book(1), ...book(2, 3, 4)], { volumeMap: [3, 3], customCovers: { 1: 'one.png', 2: 'two.png' } })
    const { scan, added } = withMoreChapters(series, found(book(3, 2), { 1: 'three.png' }, 'D:\\New'))
    expect([added, row(scan.chapters)]).toEqual([2, '1=v1-c1 2=v1-c2 3=v1-c3 4=v2-c1 5=v2-c2 6=v2-c3 7=v3-c1 8=v3-c2'])
    expect(scan.chapters.map((item) => item.absolutePath).filter(Boolean)).toEqual(Array(2).fill('D:\\New\\Overlord v03.epub'))
    expect(volumesOfBooks(series, scan.chapters as Chapter[], scan)).toEqual({ volumeMap: [3, 3, 2], customCovers: { 1: 'one.png', 2: 'two.png', 3: 'three.png' } })
  })

  it('take their place when one was missing, and every cover stays with its book', () => {
    const series = novel([...book(1), ...book(3, 3, 4)], { volumeMap: [3, 3], customCovers: { 1: 'one.png', 2: 'my own picture for three.png' } })
    const { scan } = withMoreChapters(series, found(book(2), { 1: 'two.png' }))
    expect(row(scan.chapters)).toBe('1=v1-c1 2=v1-c2 3=v1-c3 4=v2-c1 5=v2-c2 6=v2-c3 7=v3-c1 8=v3-c2 9=v3-c3')
    expect(volumesOfBooks(series, scan.chapters as Chapter[], scan).customCovers).toEqual({ 1: 'one.png', 2: 'two.png', 3: 'my own picture for three.png' })
  })

  it('keeps a chosen cover while its book is away, even through another look', () => {
    const all = [...book(1), ...book(2), ...book(3)]
    const before = novel(all, { volumeMap: [3, 3, 3], customCovers: { 1: 'one.png', 2: 'two.png', 3: 'three.png' } })
    const chapters = [...book(1), ...book(3)]
    const partial = { ...before, chapters, away: book(2), ...volumesOfBooks(before, chapters, found(chapters)) }
    expect(partial.customCovers).toEqual({ 1: 'one.png', 2: 'three.png' })
    const again = { ...partial, ...volumesOfBooks(partial, chapters, found(chapters)) }
    expect(volumesOfBooks(again, all, found(all, { 2: 'inside.png' })).customCovers).toEqual(before.customCovers)
  })

  it('lets go of a cover whose book is no longer known', () => {
    const before = novel(book(1), { volumeMap: [3], customCovers: { 1: 'one.png' }, awayCovers: { 'v9-c1': 'gone.png' } })
    expect(volumesOfBooks(before, book(1), found(book(1))).awayCovers).toBeUndefined()
  })

  it('grow where they stand, known as before', () => {
    const series = novel([...book(1), ...book(2, 3, 4)])
    const { scan, added } = withMoreChapters(series, found(book(1, 4)))
    expect([added, row(scan.chapters)]).toEqual([1, '1=v1-c1 2=v1-c2 3=v1-c3 4=v1-c4 5=v2-c1 6=v2-c2 7=v2-c3'])
    // Found in the series' own folder, they are not named as if they lay elsewhere: the next look at the folder has to know them again.
    expect(scan.chapters.every((item) => item.absolutePath === undefined)).toBe(true)
    expect(row(keepChapterKeys(series.chapters, scan.chapters))).toBe(row(scan.chapters))
  })

  it('keep their own numbers when they count through', () => {
    const { scan } = withMoreChapters(novel(book(1, 3, 1)), found(book(2, 2, 13)))
    expect(scan.chapters.map((item) => item.number)).toEqual([1, 2, 3, 13, 14])
  })

  it('stay when they lie elsewhere, and go when they are gone from the folder', () => {
    const elsewhere = { absolutePath: 'D:\\New\\Overlord v03.epub' }
    const old = [...book(1), ...book(2, 3, 4), ...book(3, 3, 7, elsewhere)]
    expect(row(joinBooks('F:\\Books', old, book(1)))).toBe('1=v1-c1 2=v1-c2 3=v1-c3 7=v3-c1 8=v3-c2 9=v3-c3')
    // A new book goes where the folder's own order puts it, when nothing lies elsewhere.
    const unnamed = (name: string): Chapter[] => [{ key: `${name}-1`, number: 1, label: name, file: `${name}.txt#1`, kind: 'text', variants: [] }]
    expect(row(joinBooks('F:\\Books', [...unnamed('b'), ...unnamed('d')], [...unnamed('a'), ...unnamed('b'), ...unnamed('d')]))).toBe('1=a-1 1=b-1 1=d-1')
    // Two books of one name in two folders are two books.
    const twin = { absolutePath: 'E:\\Old\\Overlord v01.epub' }
    expect(joinBooks('F:\\Books', [...book(1), ...book(1, 3, 4, twin)], book(1)).map((item) => item.absolutePath ?? 'own')).toEqual(['own', 'own', 'own', twin.absolutePath, twin.absolutePath, twin.absolutePath])
    // The same file with other chapters in it: none of the old ones is left beside them.
    const other = book(3, 2, 1, elsewhere).map((item) => ({ ...item, key: `${item.key}x`, file: `${item.file}x` }))
    expect(row(joinBooks('D:\\New', book(3, 3, 1, elsewhere), other))).toBe('1=v3-c1x 2=v3-c2x')
  })

  it('that were moved are the same books: in their place in the row, with their covers', () => {
    const series = novel([...book(1), ...book(2, 3, 4)], { volumeMap: [3, 3], customCovers: { 1: 'my own picture.png', 2: 'two.png' } })
    const gone = new Set(['f:\\books\\overlord v01.epub'])
    const { scan, added, replaced } = withMoreChapters(series, found(book(1), { 1: 'one.png' }, 'D:\\New'), gone)
    expect([added, replaced, row(scan.chapters)]).toEqual([0, 3, '1=v1-c1 2=v1-c2 3=v1-c3 4=v2-c1 5=v2-c2 6=v2-c3'])
    expect(scan.chapters.map((item) => item.absolutePath ?? 'own')).toEqual([...Array(3).fill('D:\\New\\Overlord v01.epub'), ...Array(3).fill('own')])
    expect(row(keepChapterKeys(series.chapters, scan.chapters, series.rootPath))).toBe(row(scan.chapters))
    expect(volumesOfBooks(series, scan.chapters as Chapter[], scan)).toEqual({ volumeMap: [3, 3], customCovers: { 1: 'my own picture.png', 2: 'two.png' } })
    // While it is still there, the same book in another folder is still one book, and not read twice.
    expect(withMoreChapters(series, found(book(1), {}, 'D:\\New')).scan.chapters).toHaveLength(6)
  })

  it('leave a split alone that the reader typed', () => {
    const series = novel(book(1), { volumeMap: [1, 2], volumeMapSource: 'manual' as const, customCovers: { 2: 'mine.png' } })
    expect(volumesOfBooks(series, [...book(1), ...book(2, 3, 4)], found([]))).toEqual({ volumeMap: [1, 2], customCovers: { 2: 'mine.png' } })
  })
})

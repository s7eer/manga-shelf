/** A book that comes under another name, or longer than before: its chapters are the ones the library knows. */
import { describe, expect, it } from 'vitest'
import { rememberAway } from '../src/shared/away-chapters'
import { joinBooks, keepChapterKeys, volumesOfBooks, withMoreChapters } from '../src/shared/chapter-list'
import { moveDoubts } from '../src/shared/moved-work'
import { withChapters } from '../src/shared/news'
import { chapterPairs, isSameBook } from '../src/shared/same-book'
import { textHash } from '../src/shared/text-hash'
import type { Chapter, ScanResult, Series } from '../src/shared/types'

const ROOT = 'F:\\Books\\Sea'
/** Chapters of a book as a look at it finds them: the key begins with the file or its volume, the id comes from the heading. */
const book = (file: string, labels: string[], extra: Partial<Chapter> = {}, volume?: number): Chapter[] => labels.map((label, index) => {
  const id = textHash(label)
  return { key: `${volume === undefined ? textHash(file) : `v${volume}`}-${id}`, number: index + 1, label, file: `${file}#${id}`, kind: 'text' as const, variants: [], ...extra }
})
const row = (count: number, of: (n: number) => string, from = 1): string[] => Array.from({ length: count }, (_, index) => of(from + index))
const named = (n: number): string => `Chapter ${n}: Night ${n} of the lamp`
const plain = (n: number): string => `Chapter ${n}`
const same = (one: string, a: string[], other: string, b: string[]): boolean => isSameBook(book(one, a), book(other, b))
const keysOf = (chapters: readonly { key: string }[]): string[] => chapters.map(({ key }) => key)

describe('the same book under another name', () => {
  it('is known by the names of its chapters, whatever the file is called', () => {
    expect(same('The Quiet Sea.txt', row(80, named), 'The Quiet Sea (complete).txt', row(80, named))).toBe(true)
    expect(same('sea.epub', row(80, named), 'Marwick, A. - 9781234.epub', row(80, named))).toBe(true)
    expect(same('Storm Bell c100.txt', row(100, named), 'Storm Bell c150.txt', row(150, named))).toBe(true)
    expect(same('ليالي المنارة.txt', row(40, (n) => `الفصل ${n}: ليلة المنارة ${n}`), 'رواية ليالي المنارة - فريق.txt', row(60, (n) => `الفصل ${n}: ليلة المنارة ${n}`))).toBe(true)
    expect(same('a.txt', row(12, (n) => `第${n}章　灯台の夜`), 'b.txt', row(12, (n) => `第${n}章　灯台の夜`))).toBe(true)
  })

  it('and where the chapters are only counted, by the names of the files too', () => {
    for (const other of ['The Quiet Sea (1).txt', 'The Quiet Sea (complete).txt', 'The Quiet Sea - Somebody.txt', '[Team] The Quiet Sea.txt', 'the_quiet_sea.txt', 'The Quiet Sea [2026-12] final.epub', 'The Quiet Sea 1-80.txt', 'The Quiet Sea (80 chapters).txt']) {
      expect([other, same('The Quiet Sea.txt', row(80, plain), other, row(80, plain))]).toEqual([other, true])
    }
    for (const [one, other] of [['Storm Bell c100.txt', 'Storm Bell c150.txt'], ['Storm Bell 1-100.txt', 'Storm Bell 1-150.txt'], ['Storm Bell - 100.txt', 'Storm Bell - 150.txt'], ['ظل الطريق حتى الفصل 100.txt', 'ظل الطريق حتى الفصل 150.txt'], ['Storm Bell.txt', 'Storm Bell (complete).txt']]) {
      expect([other, same(one, row(100, plain), other, row(150, plain))]).toEqual([other, true])
    }
    // The new edition gives its chapters names.
    expect(same('Storm Bell.txt', row(50, plain), 'Storm Bell (1).txt', row(50, named))).toBe(true)
  })

  it('is no other volume, and no other novel', () => {
    expect(same('The Boy.epub', row(12, (n) => `Chapter ${n}: The boy and the ${n} ships`), 'The Harbour.epub', row(12, (n) => `Chapter ${n}: A harbour without ${n} boats`))).toBe(false)
    for (const [one, other] of [
      ['Lamp Keeper v01.epub', 'Lamp Keeper v02.epub'], ['Lamp Keeper 12.txt', 'Lamp Keeper 13.txt'], ['Lamp Keeper II.txt', 'Lamp Keeper III.txt'], ['Lamp Keeper.txt', 'Lamp Keeper 2.txt'], ['Lamp Keeper.txt', 'Lamp Keeper II.txt'],
      ['الجزء الأول.txt', 'الجزء الثاني.txt'], ['Lamp Keeper 1-100.txt', 'Lamp Keeper 101-200.txt'], ['The Boy.txt', 'The Harbour.txt'], ['Lamp Keeper - The Boy.txt', 'Lamp Keeper - The Harbour.txt']
    ]) expect([one, other, same(one, row(12, plain), other, row(12, plain))]).toEqual([one, other, false])
    // What stands in front and at the end of every light novel proves nothing.
    const light = (n: number): string[] => ['Cover', 'Color Inserts', 'Title Page', 'Copyrights and Credits', 'Prologue', ...row(5, (c) => `Chapter ${c}: Of ${['bread', 'salt', 'tar'][n]} and ${['ropes', 'sails', 'oars'][n]} ${c}`), 'Afterword', 'Yen Newsletter']
    expect(same('One.epub', light(0), 'Two.epub', light(1))).toBe(false)
    expect(same('One.epub', light(0), 'One (Premium).epub', light(0))).toBe(true)
    expect(isSameBook([], [])).toBe(false)
    // The names of the chapters are the same in every volume of this one. The files say which volume they are.
    const rooms = ['The Kitchen', 'The Harbour', 'The Lamp Room', 'The Long Stairs', 'The Window']
    expect(same('Lamp Keeper v01.epub', rooms, 'Lamp Keeper v02.epub', rooms)).toBe(false)
    expect(same('Lamp Keeper v01.epub', rooms, 'Lamp Keeper v01 (Premium).epub', rooms)).toBe(true)
    expect(same('Lamp Keeper v01.epub', rooms, 'Lamp Keeper.epub', rooms)).toBe(true)
  })

  it('has its chapters where they were: by their names, else by their numbers', () => {
    const before = book('a.txt', ['Prologue', 'Chapter 1', 'Chapter 2', 'Chapter 3: Rain', 'Side Story'])
    const now = book('b.txt', ['Prologue', 'Chapter 1: Dawn', 'Chapter 2', 'Chapter 3: Heavy rain', 'Chapter 4', 'Side Story'])
    const pairs = chapterPairs(before, now)
    expect(now.map((chapter) => pairs.get(chapter)?.label ?? null)).toEqual(['Prologue', 'Chapter 1', 'Chapter 2', 'Chapter 3: Rain', null, 'Side Story'])
    // A novel that counts anew in every volume: a number alone says nothing there.
    const anew = (words: string): string[] => [1, 2].flatMap((v) => row(2, (n) => `Chapter ${n}: ${words} ${v}`))
    expect(chapterPairs(book('a.txt', anew('ship')), book('b.txt', anew('boat'))).size).toBe(0)
  })
})

describe('a folder whose book was renamed', () => {
  it('keeps the keys, and with them the place, the marks and the bookmarks', () => {
    const old = book('The Quiet Sea.txt', row(80, named))
    expect(keysOf(keepChapterKeys(old, book('The Quiet Sea (complete).txt', row(80, named)), ROOT))).toEqual(keysOf(old))
    // The longer edition too; what is new in it has keys of its own.
    const longer = keepChapterKeys(old, book('Sea, final.txt', row(120, named)), ROOT)
    expect(keysOf(longer).slice(0, 80)).toEqual(keysOf(old))
    expect(new Set(keysOf(longer)).size).toBe(120)
  })
  it('knows which book is which when several are renamed at once', () => {
    const old = [...book('One.txt', row(5, (n) => `${n}. Ships ${n} of the north`)), ...book('Two.txt', row(6, (n) => `${n}. Roads ${n} of the south`)), ...book('Three.txt', row(5, (n) => `${n}. Birds ${n} of the east`))]
    const now = [...book('b.txt', row(6, (n) => `${n}. Roads ${n} of the south`)), ...book('Three.txt', row(5, (n) => `${n}. Birds ${n} of the east`)), ...book('a.txt', row(5, (n) => `${n}. Ships ${n} of the north`))]
    expect(keysOf(keepChapterKeys(old, now, ROOT))).toEqual(keysOf([...old.slice(5, 11), ...old.slice(11), ...old.slice(0, 5)]))
  })
  it('gives nothing of a book that is still there to its neighbour', () => {
    const old = book('The Quiet Sea.txt', row(80, named))
    const now = [...book('The Quiet Sea.txt', row(80, named)), ...book('The Quiet Sea (1).txt', row(80, named))]
    const keys = keysOf(keepChapterKeys(old, now, ROOT))
    expect(keys.slice(0, 80)).toEqual(keysOf(old))
    expect(new Set(keys).size).toBe(160)
  })
  it('and a book whose headings were corrected keeps the places in it', () => {
    const old = book('Sea.txt', [...row(10, named), 'Chapter 11: The lampp'])
    const now = keepChapterKeys(old, book('Sea.txt', [...row(10, named), 'Chapter 11: The lamp', 'Chapter 12: The end of it']), ROOT)
    expect(keysOf(now).slice(0, 11)).toEqual(keysOf(old))
  })
  it('a file that is cut in other places now keeps the place as near as it can', () => {
    const parts = row(4, (n) => (n === 1 ? 'Beginning' : `Part ${n}`)).map((label, index): Chapter => ({ key: `k-part-${index + 1}`, number: index + 1, label, file: `sea.txt#part-${index + 1}`, kind: 'text', variants: [], pageCount: 80 }))
    const now = book('sea.txt', row(10, (n) => `البارت ${n}`)).map((chapter, index) => ({ ...chapter, was: `part-${Math.floor(index / 2.5) + 1}` }))
    const kept = keepChapterKeys(parts, now, ROOT)
    expect(keysOf(kept).filter((key) => key.startsWith('k-'))).toEqual(['k-part-1', 'k-part-2', 'k-part-3', 'k-part-4'])
    expect(kept.findIndex((chapter) => chapter.key === 'k-part-3')).toBe(5)
    expect(kept.some((chapter) => 'was' in chapter)).toBe(false)
  })
  it('and tells the third chapter of the second volume from that of the first', () => {
    const chapter = (id: string, label: string, was?: string): Chapter => ({ key: `k-${id}`, number: 1, label, file: `sea.txt#${id}`, kind: 'text', variants: [], ...(was ? { was } : {}) })
    const before = [chapter('one', 'Volume 1'), chapter('two', 'Volume 2'), chapter('three', 'Chapter 3')]
    const now = ['one', 'one', 'one', 'two', 'two', 'three'].map((was, index) => chapter(`new${index}`, plain(index % 3 + 1), was))
    const keys = keysOf(keepChapterKeys(before, now, ROOT))
    expect(before.map(({ key }) => keys.indexOf(key))).toEqual([0, 3, 5])
    // One that is no chapter of its own any more does not lead to that of another volume either.
    const without = keysOf(keepChapterKeys(before, [chapter('a', plain(1), 'one'), chapter('b', plain(1), 'two'), chapter('c', plain(3), 'two')], ROOT))
    expect(before.map(({ key }) => without.indexOf(key))).toEqual([0, 1, -1])
  })
  it('is quick with a thousand files', () => {
    const files = (of: (n: number) => string): Chapter[] => Array.from({ length: 1000 }, (_, n) => book(of(n), [`Night ${n} on the sea of ${n % 7} winds`])).flat()
    const started = performance.now()
    const old = files((n) => `night-${n}.txt`)
    expect(keysOf(keepChapterKeys(old, files((n) => `Sea, night ${n}.txt`), ROOT))).toEqual(keysOf(old))
    expect(performance.now() - started).toBeLessThan(3000)
  })
})

describe('a book that is gone for a while', () => {
  const series = (chapters: Chapter[]): Series => ({ id: 's', title: 'Lamp Keeper', rootPath: ROOT, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters })
  const look = (before: Series, found: Chapter[]): Series => rememberAway(before, (known) => withChapters(known, joinBooks(ROOT, known.chapters, keepChapterKeys(known.chapters, found, ROOT) as Chapter[])))
  const one = book('Lamp Keeper v01.epub', row(5, named), {}, 1)
  const two = book('Lamp Keeper v02.epub', row(5, named, 6), {}, 2)

  it('is not new when it is back, also under another name', () => {
    const without = look(series([...one, ...two]), one)
    expect(keysOf(without.chapters)).toEqual(keysOf(one))
    for (const file of ['Lamp Keeper v02.epub', 'Lamp Keeper, second book.epub']) {
      const back = look(without, [...one, ...book(file, row(5, named, 6))])
      expect(keysOf(back.chapters)).toEqual(keysOf([...one, ...two]))
      expect(back).not.toHaveProperty('newChapters')
      expect(back).not.toHaveProperty('away')
    }
  })
  it('takes the places back from the edition that was read meanwhile', () => {
    const [first, longer] = [book('Sea.txt', row(5, plain)), book('Sea (updated).txt', row(8, plain))]
    const read = look(series(first), longer)
    const back = look(look(look(read, first), book('the_sea.txt', row(5, plain))), longer)
    expect(keysOf(back.chapters)).toEqual(keysOf(read.chapters))
    expect(keysOf(back.chapters).slice(0, 5)).toEqual(keysOf(first))
  })
  it('makes no chapter of the next volume known', () => {
    const next = look(look(series([...one, ...two]), two), [...two, ...book('Lamp Keeper v03.epub', row(5, named, 11), {}, 3)])
    expect(next.newChapters).toHaveLength(5)
  })
})

describe('more books for a novel', () => {
  const found = (chapters: Chapter[], rootPath = 'D:\\Downloads'): ScanResult => ({ rootPath, folderName: 'Storm Bell', chapters, suggestedVolumeMap: null, suggestedKind: 'novel' })
  const novel = (chapters: Chapter[]) => ({ title: 'Storm Bell', rootPath: ROOT, chapters })

  it('a longer edition takes the place of the one before', () => {
    const old = book('Storm Bell c100.txt', row(100, named))
    const { scan, added } = withMoreChapters(novel(old), found(book('Storm Bell c150.txt', row(150, named))))
    expect(added).toBe(50)
    expect(scan.chapters).toHaveLength(150)
    expect(keysOf(scan.chapters).slice(0, 100)).toEqual(keysOf(old))
    expect(scan.chapters.every((chapter) => chapter.absolutePath === 'D:\\Downloads\\Storm Bell c150.txt')).toBe(true)
    expect(scan.chapters.map((chapter) => chapter.number)).toEqual(row(150, String).map(Number))
    // The folder still has the old file: the next look at it does not bring its hundred chapters back.
    const again = joinBooks(ROOT, scan.chapters, keepChapterKeys(scan.chapters as Chapter[], book('Storm Bell c100.txt', row(100, named)), ROOT))
    expect(again.map((chapter) => chapter.key)).toEqual(keysOf(scan.chapters))
  })
  it('one that has nothing new adds nothing; the same book in another file is read from there, for the one before may be gone', () => {
    const old = book('Storm Bell c150.txt', row(150, named))
    const add = (file: string, count: number) => withMoreChapters(novel(old), found(book(file, row(count, named))))
    const shorter = add('Storm Bell c100.txt', 100)
    expect([shorter.added, shorter.scan.chapters.map((chapter) => chapter.file)]).toEqual([0, old.map((chapter) => chapter.file)])
    const again = add('Storm Bell c150 (1).txt', 150)
    expect([again.added, keysOf(again.scan.chapters)]).toEqual([0, keysOf(old)])
    expect(again.scan.chapters[0].absolutePath).toBe('D:\\Downloads\\Storm Bell c150 (1).txt')
    // It was only a copy: the next look at the folder finds the book there, and reads it from there again.
    const looked = joinBooks(ROOT, again.scan.chapters, keepChapterKeys(again.scan.chapters as Chapter[], book('Storm Bell c150.txt', row(150, named)), ROOT))
    expect([looked.map((chapter) => chapter.key), looked[0].absolutePath]).toEqual([keysOf(old), undefined])
  })
  it('one that is gone gives way to any other of the same book, also a shorter one', () => {
    const old = book('Storm Bell c150.txt', row(150, named))
    const gone = new Set([`${ROOT}\\Storm Bell c150.txt`.toLowerCase()])
    const { scan, added, replaced } = withMoreChapters(novel(old), found(book('Storm Bell c100.txt', row(100, named))), gone)
    expect([added, replaced, keysOf(scan.chapters)]).toEqual([0, 100, keysOf(old).slice(0, 100)])
    const longer = withMoreChapters(novel(old), found(book('Storm Bell c160.txt', row(160, named))), gone)
    expect([longer.added, longer.replaced, longer.scan.chapters.length]).toEqual([10, 150, 160])
  })
  it('the next part goes behind it, as before', () => {
    const { scan, added } = withMoreChapters(novel(book('Storm Bell 1-100.txt', row(100, named))), found(book('Storm Bell 101-150.txt', row(50, named, 101).map((label) => label), {}).map((chapter, index) => ({ ...chapter, number: 101 + index }))))
    expect([added, scan.chapters.length]).toEqual([50, 150])
  })
  it('a volume of three takes the place of that volume alone', () => {
    const volume = (n: number, file: string, count = 5, extra = {}): Chapter[] => book(file, row(count, (c) => `Chapter ${c}: ${['Ships', 'Roads', 'Birds'][n - 1]} ${c} of the coast`), extra, n)
    const old = [...volume(1, 'v01.epub'), ...volume(2, 'v02.epub'), ...volume(3, 'v03.epub')]
    const { scan, added } = withMoreChapters(novel(old), found(volume(2, 'v02 (fixed).epub', 7)))
    expect([added, scan.chapters.length]).toEqual([2, 17])
    expect(scan.chapters.map((chapter) => chapter.file.split('#')[0])).toEqual([...Array(5).fill('v01.epub'), ...Array(7).fill('v02 (fixed).epub'), ...Array(5).fill('v03.epub')])
  })
})

describe('the cover of a volume', () => {
  it('stays with its book under another name', () => {
    const volume = (n: number, file: string): Chapter[] => book(file, row(5, (c) => `Chapter ${c}: ${['Ships', 'Roads'][n - 1]} ${c} of the coast`), {}, n)
    const before = { rootPath: ROOT, chapters: [...volume(1, 'v01.epub'), ...volume(2, 'v02.epub')], volumeMap: [5, 5], customCovers: { 1: 'one.png', 2: 'mine.png' } }
    const now = [...volume(1, 'v01.epub'), ...volume(2, 'Lamp Keeper, the second.epub')]
    const scan: ScanResult = { rootPath: ROOT, folderName: 'x', chapters: now, suggestedVolumeMap: [5, 5], suggestedKind: 'novel', covers: { 1: 'one.png', 2: 'two.png' } }
    expect(volumesOfBooks(before, keepChapterKeys(before.chapters, now, ROOT) as Chapter[], scan)).toEqual({ volumeMap: [5, 5], customCovers: { 1: 'one.png', 2: 'mine.png' } })
  })
})

describe('chosen files that were moved and renamed', () => {
  const at = (path: string, file: string, count = 30): Chapter[] => book(file, row(count, named), { absolutePath: `${path}\\${file}` })
  const old = at('C:\\Downloads', 'Night Harbour.txt')
  const work: Series = { id: 'n', title: 'Night Harbour', rootPath: 'C:\\Downloads', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: old, downloadSource: { folder: 'C:\\Downloads', layout: 'flat', name: 'Night Harbour' } }
  const scan: ScanResult = { rootPath: 'D:\\Novels', folderName: 'Night Harbour', chapters: at('D:\\Novels', 'Night Harbour - Somebody.txt'), suggestedVolumeMap: null, suggestedKind: 'novel', loose: true }

  it('are that work, with all their chapters and only once', () => {
    expect(moveDoubts(work, scan, [work])).toBeNull()
    const chapters = joinBooks(scan.rootPath, old, keepChapterKeys(old, scan.chapters, scan.rootPath) as Chapter[])
    expect(keysOf(chapters)).toEqual(keysOf(old))
    expect(new Set(chapters.map((chapter) => chapter.absolutePath))).toEqual(new Set(['D:\\Novels\\Night Harbour - Somebody.txt']))
  })
  it('also when only the folder is another one', () => {
    const moved = at('D:\\Novels', 'Night Harbour.txt')
    const chapters = joinBooks('D:\\Novels', old, keepChapterKeys(old, moved, 'D:\\Novels') as Chapter[])
    expect([keysOf(chapters), chapters[0].absolutePath]).toEqual([keysOf(old), 'D:\\Novels\\Night Harbour.txt'])
  })
  it('a book from elsewhere that was laid into the folder of its novel is there once', () => {
    const own = book('v01.epub', row(5, (n) => `Ships ${n} of the coast`), {}, 1)
    const other = book('v02.epub', row(5, (n) => `Roads ${n} of the coast`), { absolutePath: 'D:\\Downloads\\v02.epub' }, 2)
    const all = [...own, ...other]
    const chapters = joinBooks(ROOT, all, keepChapterKeys(all, [...own, ...book('v02.epub', row(5, (n) => `Roads ${n} of the coast`), {}, 2)], ROOT) as Chapter[])
    expect(keysOf(chapters)).toEqual(keysOf(all))
    expect(chapters.some((chapter) => chapter.absolutePath)).toBe(false)
  })
})

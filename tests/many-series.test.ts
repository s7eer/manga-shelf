import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { scanChosen } from '../src/main/add-files'
import { scanDownloadFolder } from '../src/main/download-scan'
import { scanFolder } from '../src/main/scanner'
import { isBox, isGroupName } from '../src/shared/chapter-groups'
import type { ScannedChapter } from '../src/shared/types'
import { lookupTitle } from '../src/shared/web-series'

/** What a person gets who chooses the folder in which all their manga lie, or one series sorted in folders of its own. */

const root = mkdtempSync(join(tmpdir(), 'manga-shelf-many-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
let count = 0

/** A folder `name` with these files; a name ending in "/" is a folder with two pictures in it. */
function lay(name: string, files: string[]): string {
  const at = join(root, `case-${++count}`, name)
  for (const file of files.flatMap((entry) => (entry.endsWith('/') ? [`${entry}001.jpg`, `${entry}002.jpg`] : [entry]))) {
    const path = join(at, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, /\.txt$/.test(file) ? 'words and words '.repeat(/credits/.test(file) ? 20 : 1400) : 'x')
  }
  return at
}
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
/** Three chapters called "Chapter 1.cbz" and so on, as most programs write them: the name of the work is only on the folder. */
const three = (series: string): string[] => range(1, 3).map((n) => `${series}/Chapter ${n}.cbz`)
const line = ({ label, variants }: ScannedChapter): string => `${label}${variants.length ? ` +${variants.map((variant) => variant.name).join('+')}` : ''}`
const noCovers = { importBytes: async () => '' }
/** The works that are offered, each with its chapters: "Naruto" with "Chapter 1", ... */
async function offered(at: string): Promise<Record<string, string[]>> {
  const scans = await scanChosen([at], noCovers)
  expect(new Set(scans.map((scan) => scan.folderName)).size).toBe(scans.length)
  return Object.fromEntries(scans.map((scan) => [scan.folderName, scan.chapters.map(line)]))
}
const counts = async (at: string): Promise<Record<string, number>> => Object.fromEntries(Object.entries(await offered(at)).map(([name, chapters]) => [name, chapters.length]))
const SHELF = { Naruto: 3, Bleach: 3, 'One Piece': 3 }
const shelf = [...three('Naruto'), ...three('Bleach'), ...three('One Piece')]

describe('a folder with many series offers each one', () => {
  it.each<[string, string[], Record<string, number>]>([
    ['nothing else in it', [], {}],
    ['a PDF that is no manga', ['invoice.pdf'], { invoice: 1 }],
    ['a ZIP', ['fonts.zip'], { fonts: 1 }],
    ['homework with a number', ['Homework 3.pdf'], { Homework: 1 }],
    ['a one-shot as a folder of pictures', ['Look Back/'], { 'Look Back': 1 }],
    ['two one-shots', ['Look Back/', 'Goodbye Eri.cbz'], { 'Look Back': 1, 'Goodbye Eri': 1 }],
    ['volumes of another manga', ['Akira v01.cbz', 'Akira v02.cbz'], { Akira: 2 }],
    ['a novel', ['Some Novel.txt'], { 'Some Novel': 1 }],
    ['a novel, a one-shot and a word from its makers', ['Some Novel.txt', 'Look Back/', 'credits.txt'], { 'Some Novel': 1, 'Look Back': 1 }],
    ['a second season', three('One Punch Man S2'), { 'One Punch Man S2': 3 }],
    ['both seasons', [...three('One Punch Man S1'), ...three('One Punch Man S2')], { 'One Punch Man S1': 3, 'One Punch Man S2': 3 }],
    ['a name with a volume', three('Berserk Deluxe Vol 1'), { 'Berserk Deluxe Vol 1': 3 }],
    ['a name that is a number', three('86'), { 86: 3 }],
    ['names with numbers in them', [...three('Mob Psycho 100'), ...three('20th Century Boys')], { 'Mob Psycho 100': 3, '20th Century Boys': 3 }],
    ['a name that begins like an extra', three('Bonus Stage'), { 'Bonus Stage': 3 }]
  ])('with %s beside them', async (_what, files, more) => {
    const at = lay('Manga', [...shelf, ...files])
    expect(await counts(at)).toEqual({ ...SHELF, ...more })
  })

  it('also when there are only two of them, and one is called like a season', async () => {
    expect(await counts(lay('Manga', [...three('Overlord Season 2'), ...three('Naruto')]))).toEqual({ 'Overlord Season 2': 3, Naruto: 3 })
    expect(await counts(lay('Manga', [...three('Naruto'), 'One Piece 1100.cbz']))).toEqual({ Naruto: 3, 'One Piece': 1 })
    expect(await counts(lay('Manga', ['Naruto/Chapter 1.cbz', 'Bleach/Chapter 2.cbz']))).toEqual({ Naruto: 1, Bleach: 1 })
    expect(await counts(lay('Manga', ['Naruto/Naruto v01.cbz', 'Naruto/Naruto v02.cbz', 'Bleach/Bleach v03.cbz', 'Bleach/Bleach v04.cbz']))).toEqual({ Naruto: 2, Bleach: 2 })
  })

  it('and each by the folder it lies in, however deep', async () => {
    const site = (name: string, series: string): string[] => three(`${name}/${series}`)
    const mihon = [...site('Inkwell (EN)', 'Naruto'), ...site('Inkwell (EN)', 'Bleach'), ...site('hazelwood (AR)', 'Berserk')]
    expect(await counts(lay('downloads', mihon))).toEqual({ Naruto: 3, Bleach: 3, Berserk: 3 })
    expect(await counts(lay('downloads', [...site('Inkwell (EN)', 'Naruto'), ...site('hazelwood (AR)', 'Berserk')]))).toEqual({ Naruto: 3, Berserk: 3 })
    expect(await counts(lay('downloads', site('Inkwell (EN)', 'Naruto')))).toEqual({ Naruto: 3 })
    // An archive that was unpacked into a folder of its own name.
    expect(await counts(lay('Manga', [...three('Naruto/Naruto'), ...three('Bleach')]))).toEqual({ Naruto: 3, Bleach: 3 })
    expect(await counts(lay('New folder', three('Naruto/Naruto')))).toEqual({ Naruto: 3 })
    // Suwayomi: downloads/mangas/<site>/<series>/<chapter>/001.jpg
    expect(await counts(lay('downloads', range(1, 3).map((n) => `mangas/Inkwell (EN)/Naruto/Ch.${n}/`)))).toEqual({ Naruto: 3 })
    const [scan] = await scanChosen([lay('downloads', site('Inkwell (EN)', 'Naruto'))], noCovers)
    expect(scan.rootPath).toBe(join(root, `case-${count}`, 'downloads', 'Inkwell (EN)', 'Naruto'))
    expect(scan.chapters[0].file).toBe('Chapter 1.cbz')
  })

  it('in the order of their names, wherever they lie', async () => {
    const scans = await scanChosen([lay('Manga', ['Look Back/', 'Zatch.cbz', ...three('Inkwell (EN)/One Piece'), ...three('Naruto'), ...three('Berserk/English'), ...three('Berserk/Arabic')])], noCovers)
    expect(scans.map((scan) => scan.folderName)).toEqual(['Berserk (Arabic)', 'Berserk (English)', 'Look Back', 'Naruto', 'One Piece', 'Zatch'])
  })

  it('and never calls a work by a language or a form', async () => {
    expect(await counts(lay('Berserk', [...three('English'), ...three('Arabic'), ...three('Raw')]))).toEqual({ 'Berserk (English)': 3, 'Berserk (Arabic)': 3, 'Berserk (Raw)': 3 })
    expect(await counts(lay('Manga', [...three('Berserk/عربي'), ...three('Berserk/English'), ...three('Naruto')]))).toEqual({ 'Berserk (عربي)': 3, 'Berserk (English)': 3, Naruto: 3 })
    expect(await counts(lay('Overlord', [...three('Manga'), 'Light Novel/Overlord v01.txt', 'Light Novel/Overlord v02.txt']))).toEqual({ 'Overlord (Manga)': 3, Overlord: 2 })
    // Words that are both: a film called "Raw", and "It".
    expect(await counts(lay('E-books', ['Raw/Raw.txt', 'It/It.txt', 'Dune/Dune.txt']))).toEqual({ Raw: 1, It: 1, Dune: 1 })
    expect(await counts(lay('Stuff', ['Novels/Overlord v01.txt', 'Novels/Dune.txt', ...three('Manga/Naruto'), ...three('Manga/Bleach')]))).toEqual({ Overlord: 1, Dune: 1, Naruto: 3, Bleach: 3 })
    expect(['Berserk (Arabic)', 'Berserk (1989)', 'Overlord (Light Novel)'].map((title) => lookupTitle({ title }))).toEqual(['Berserk', 'Berserk', 'Overlord'])
  })

  it('says how many it did not look at', async () => {
    const scans = await scanChosen([lay('Drive', range(1, 1003).map((n) => `Series ${'abcdefghij'[n % 10]}${n}/Chapter 1.cbz`))], noCovers)
    expect([scans.filter((scan) => scan.chapters.length).length, scans[0].beyond]).toEqual([1000, 3])
  })

  it('reads them the same way in a linked download folder', async () => {
    const at = lay('Downloads', [...shelf, ...three('Inkwell (EN)/Berserk'), ...three('One Punch Man S2'), 'invoice.pdf'])
    const groups = await scanDownloadFolder(at, 'series')
    expect(Object.fromEntries(groups.map((group) => [group.name, group.chapters.length]))).toEqual({ ...SHELF, Berserk: 3, 'One Punch Man S2': 3 })
  })
})

describe('a folder of books', () => {
  it('is as many novels as there are titles in it', async () => {
    expect(await counts(lay('E-books', ['Overlord v01.txt', 'Overlord v02.txt', 'Mushoku Tensei v01.txt', 'Dune.txt', 'The Hobbit.txt']))).toEqual({ Overlord: 2, 'Mushoku Tensei': 1, Dune: 1, 'The Hobbit': 1 })
    expect(await counts(lay('Novels', ['Mushoku Tensei v01.txt', 'Overlord/Overlord v01.txt', 'Overlord/Overlord v02.txt']))).toEqual({ 'Mushoku Tensei': 1, Overlord: 2 })
  })

  it('is one novel when it is called like it, or its files only say the volume or the chapter', async () => {
    expect(await counts(lay('Overlord', ['Overlord v01.txt', 'Overlord v02.txt', 'Side Story.txt']))).toEqual({ Overlord: 3 })
    expect(await counts(lay('Overlord', ['01 The Undead King.txt', '02 The Dark Warrior.txt']))).toEqual({ Overlord: 2 })
    expect(await counts(lay('My Novel', ['Prologue.txt', 'Chapter 1.txt', 'Chapter 2.txt', 'The End.txt']))).toEqual({ 'My Novel': 4 })
    expect(await counts(lay('Light novels', ['Overlord v01.txt', 'Overlord v02.txt']))).toEqual({ Overlord: 2 })
  })

  it('keeps a book beside its cover, as Calibre lays them down', async () => {
    const book = (author: string, title: string): string[] => [`${author}/${title}/${title.replace(/ \(\d+\)$/, '')} - ${author}.txt`, `${author}/${title}/cover.jpg`, `${author}/${title}/metadata.opf`]
    expect(await counts(lay('Calibre Library', [...book('Frank Herbert', 'Dune (1)'), ...book('Kugane Maruyama', 'Overlord, Vol. 1 (2)'), ...book('Kugane Maruyama', 'Overlord, Vol. 2 (3)')]))).toEqual({ Dune: 1, 'Kugane Maruyama': 2 })
    // Many pictures with a word from their makers are a chapter.
    expect((await scanFolder(lay('Chapter 12', ['001.jpg', '002.jpg', '003.jpg', '004.jpg', 'credits.txt']))).chapters.map((chapter) => chapter.kind)).toEqual(['images'])
  })

  it('and a manga in folders beside the books of a novel is a work of its own', async () => {
    expect(await counts(lay('Overlord', ['Overlord v01.txt', 'Overlord v02.txt', ...three('Side Manga')]))).toEqual({ Overlord: 2, 'Side Manga': 3 })
  })
})

describe('volumes of several manga side by side', () => {
  it('are works by their titles; files that only have names are chapters of one', async () => {
    expect(await counts(lay('Volumes', ['Naruto v01.cbz', 'Naruto v02.cbz', 'Bleach v01.cbz', 'Akira v01.cbz']))).toEqual({ Naruto: 2, Bleach: 1, Akira: 1 })
    expect(await counts(lay('Telegram', ['Naruto - Chapter 700.pdf', 'Bleach - Chapter 1.pdf', 'Bleach - Chapter 2.pdf']))).toEqual({ Naruto: 1, Bleach: 2 })
    expect(await counts(lay('Oneshots', ['Look Back.cbz', 'Goodbye Eri.cbz', 'Fire Punch v01.cbz']))).toEqual({ Oneshots: 3 })
    expect(await counts(lay('Kaisen', ['JJK - Chapter 1.cbz', 'Jujutsu Kaisen - Chapter 2.cbz', 'JJK - Chapter 3.cbz']))).toEqual({ Kaisen: 3 })
    expect(await counts(lay('Naruto', ['Naruto v01.cbz', 'Naruto v02.cbz', 'Naruto Gaiden v01.cbz']))).toEqual({ Naruto: 3 })
    expect(await counts(lay('Spy x Family', ['Mission 1.cbz', 'Mission 2.cbz', 'Short Mission 1.cbz']))).toEqual({ 'Spy x Family': 3 })
  })
})

describe('chapters by several groups, as Mihon and Suwayomi name them', () => {
  /** The same chapters as folders of pictures and as archives. */
  const both = (names: string[]): [string, string[]][] => [['folders', names.map((name) => `${name}/`)], ['archives', names.map((name) => `${name}.cbz`)]]
  it.each<[string, string[]]>([
    ['the newest chapters only', ['Lamp Scans_Chapter 1098', 'Kitescans_Chapter 1101', 'Lamp Scans_Chapter 1105']],
    ['one missing', ['Lamp Scans_Chapter 1', 'Lamp Scans_Chapter 2', 'Kitescans_Chapter 4', 'Lamp Scans_Chapter 5']],
    ['with volumes and names', ['Lamp Scans_Vol.1 Ch.1 - Romance Dawn', 'Kitescans_Vol.1 Ch.2 - They Call Him', 'Lamp Scans_Vol.1 Ch.4 - The Past']],
    ['with the sign newer versions put behind them', ['Lamp Scans_Chapter 1_3fa94c', 'Kitescans_Chapter 3_77ab21', 'Viz_Chapter 9_09bd1e']],
    ['an Arabic team', ['فريق النجوم_الفصل 1', 'مانجا المنارة_الفصل 3', 'فريق النجوم_الفصل 7']]
  ])('are one work: %s', async (_what, names) => {
    for (const [, files] of both(names)) expect(await counts(lay('One Piece', files))).toEqual({ 'One Piece': names.length })
  })
  it('and one that two groups have done is there twice, each under its name', async () => {
    for (const [, files] of both(['Breeze_Chapter 1', 'Breeze_Chapter 2', 'Sable_Chapter 2', 'Sable_Chapter 3'])) {
      expect(await offered(lay('Omniscient Reader', files))).toEqual({ 'Omniscient Reader': ['Chapter 1', 'Chapter 2', 'Sable_Chapter 2', 'Chapter 3'] })
    }
  })
  it('in the folders of a site too, beside other works', async () => {
    const files = [...['Lamp Scans_Chapter 1098', 'Kitescans_Chapter 1101'].map((name) => `Inkwell (EN)/One Piece/${name}/`), ...['Sable_Chapter 1', 'Breeze_Chapter 1'].map((name) => `Inkwell (EN)/Omniscient Reader/${name}/`), 'Vagabond/Chapter 1/']
    expect(await counts(lay('downloads', files))).toEqual({ 'One Piece': 2, 'Omniscient Reader': 2, Vagabond: 1 })
  })
  it('files that are chosen one by one belong to the work of their folder', async () => {
    const at = lay('One Piece', ['Lamp Scans_Chapter 1098.cbz', 'Kitescans_Chapter 1101.cbz'])
    const scans = await scanChosen(['Lamp Scans_Chapter 1098.cbz', 'Kitescans_Chapter 1101.cbz'].map((name) => join(at, name)), noCovers)
    expect(scans.map((scan) => [scan.folderName, scan.chapters.length])).toEqual([['One Piece', 2]])
  })
  it('but in a folder for anything the names are those of works, and so are names with "_" for every blank', async () => {
    expect(await counts(lay('Downloads', ['Naruto_Chapter 700.cbz', 'Bleach_Chapter 1.cbz', 'Bleach_Chapter 2.cbz']))).toEqual({ Naruto: 1, Bleach: 2 })
    expect(await counts(lay('From Sami', ['Naruto_Chapter_700.cbz', 'One_Piece_Chapter_1.cbz', 'One_Piece_Chapter_2.cbz']))).toEqual({ Naruto: 1, 'One Piece': 2 })
  })
  it.each(['Shonen', 'Manga 2025', 'Downloads (2)', 'Mihon', 'HakuNeko', 'Favourites', 'Currently reading'])('"%s" is such a folder, too', async (box) => {
    expect(await counts(lay(box, ['Naruto_Chapter 1.cbz', 'Naruto_Chapter 2.cbz', 'Bleach_Chapter 1.cbz', 'Bleach_Chapter 2.cbz']))).toEqual({ Naruto: 2, Bleach: 2 })
  })
  it('and a work may be called like a part of such a name', async () => {
    expect(['Area 88', '1984', '86', 'Reading Girl', 'My Home Hero', 'Comic Girls'].filter(isBox)).toEqual([])
    expect(['Lamp Scans', 'NightTranslation', 'Kitescans', 'Team Copperline', 'فريق النجوم'].filter(isGroupName)).toHaveLength(5)
  })
})

describe('chapters without a title that lie beside the folders of works', () => {
  const loose = range(1, 5).map((n) => `Chapter ${n}.cbz`)
  const naruto = range(1, 8).map((n) => `Naruto/Chapter ${n}.cbz`)
  const bleach = range(1, 6).map((n) => `Bleach/Chapter ${n}.cbz`)
  it.each<[string, string, string[], Record<string, number>]>([
    ['two works', 'Manga', [...loose, ...naruto, ...bleach], { Naruto: 8, Bleach: 6 }],
    ['one work', 'Manga', [...loose, ...naruto], { Naruto: 8 }],
    ['numbers only', 'Downloads', [...range(1, 5).map((n) => `${n}.zip`), ...naruto, ...bleach], { Naruto: 8, Bleach: 6 }],
    ['Arabic works', 'Manga', [...loose, ...range(1, 8).map((n) => `ناروتو/الفصل ${n}.cbz`), ...range(1, 6).map((n) => `بليتش/الفصل ${n}.cbz`)], { ناروتو: 8, بليتش: 6 }],
    ['two works in a folder called after neither', 'From Sami', [...loose, ...naruto, ...bleach], { Naruto: 8, Bleach: 6 }]
  ])('take none of them for a version of theirs: %s', async (_what, folder, files, works) => {
    const found = await offered(lay(folder, files))
    expect(Object.fromEntries(Object.entries(found).filter(([name]) => name in works).map(([name, chapters]) => [name, chapters.length]))).toEqual(works)
    // The loose ones are a work too, without anybody's chapters as extra versions.
    expect(Object.entries(found).filter(([name]) => !(name in works)).map(([, chapters]) => chapters)).toEqual([same(5)])
  })
  it('in the folder of a work the same chapters by two groups or in two languages are versions still', async () => {
    const [first] = Object.values(await offered(lay('One Piece', [...loose, ...three('Lamp Scans'), ...three('Kitescans')])))
    expect(first.slice(0, 2)).toEqual(['Chapter 1 +Kitescans+Lamp Scans', 'Chapter 2 +Kitescans+Lamp Scans'])
    expect(await offered(lay('One Piece', [...loose.slice(0, 3), ...three('Old PC')]))).toEqual({ 'One Piece': ['Chapter 1 +Old PC', 'Chapter 2 +Old PC', 'Chapter 3 +Old PC'] })
    // Whatever they are called: several folders with the very same chapters as the work.
    expect(await offered(lay('One Piece', [...loose, ...loose.map((name) => `Old PC/${name}`), ...loose.map((name) => `Kodansha/${name}`)]))).toEqual({ 'One Piece': same(5).map((name) => `${name} +Kodansha+Old PC`) })
  })
  const same = (count: number): string[] => range(1, count).map((n) => `Chapter ${n}`)
})

describe('a short folder beside a long series', () => {
  it('is an edition when it is called like one, and a story of its own when not', async () => {
    const long = range(1, 60).map((n) => `Chapter ${n}.cbz`)
    const scans = await scanChosen([lay('One Piece', [...long, ...three('Digital Colored Comics'), ...three('Episode A')])], noCovers)
    expect(scans.map((scan) => [scan.folderName, scan.chapters.length, scan.chapters.flatMap((chapter) => chapter.variants).length])).toEqual([['One Piece', 60, 3], ['Episode A', 3, 0]])
  })
})

describe('a work that is in the library keeps to itself', () => {
  it('when other series lie in folders beside its files', async () => {
    const at = lay('Oneshots', ['Look Back.cbz', 'Goodbye Eri.cbz', ...three('Naruto'), ...three('Bleach')])
    expect((await scanFolder(at)).chapters.map(line)).toEqual(['Goodbye Eri', 'Look Back'])
  })

  it('and when one of them is called like a season', async () => {
    const at = lay('Shelf', ['Look Back.cbz', ...three('One Punch Man S2'), ...three('Naruto')])
    expect((await scanFolder(at)).chapters.map(line)).toEqual(['Look Back'])
  })
})

describe('one series sorted in folders stays one series', () => {
  const same = (count: number): string[] => range(1, count).map((n) => `Chapter ${n}`)
  it.each<[string, string, string[], string[]]>([
    ['volumes', 'Berserk', ['Volume 1/Chapter 1.cbz', 'Volume 1/Chapter 2.cbz', 'Volume 2/Chapter 3.cbz'], same(3)],
    ['volumes with chapters that only have names', 'Berserk', ['Volume 1/The Brand.cbz', 'Volume 1/Chapter 1.cbz', 'Volume 2/Astra.cbz'], ['Chapter 1', 'The Brand', 'Astra']],
    ['volumes with the name in front', 'Berserk (1989)', ['Berserk v01/Chapter 1.cbz', 'Berserk v02/Chapter 2.cbz'], same(2)],
    ['volumes of a work in a folder of another name', 'New folder', ['Berserk v01/Chapter 1.cbz', 'Berserk v02/Chapter 2.cbz'], same(2)],
    ['a single volume', 'Berserk', ['Berserk v01/Chapter 1.cbz', 'Berserk v01/Chapter 2.cbz'], same(2)],
    ['numbers', 'Berserk', ['1/Chapter 1.cbz', '1/Chapter 2.cbz', '2/Chapter 3.cbz'], same(3)],
    ['ranges', 'Berserk', ['001-002/Chapter 1.cbz', '001-002/Chapter 2.cbz', '003-004/Chapter 3.cbz'], same(3)],
    ['arcs that count on', 'Berserk', ['Golden Age/Chapter 1.cbz', 'Golden Age/Chapter 2.cbz', 'Conviction/Chapter 3.cbz'], same(3)],
    ['new chapters at the top, old ones in a folder', 'Berserk', ['Chapter 4.cbz', 'Chapter 5.cbz', ...three('Old')], same(5)],
    ['a folder that is only called "Chapters"', 'Berserk', ['Extra.cbz', ...three('Chapters')], [...same(3), 'Extra']],
    ['extras', 'Berserk', ['Chapter 1.cbz', 'Extras/Extra 1.cbz', 'Extras/Art.cbz'], ['Chapter 1', 'Art', 'Extra 1']],
    ['specials as Kavita wants them', 'Vinland Saga', ['Vinland Saga v01.cbz', 'Vinland Saga v02.cbz', 'Specials/Vinland Saga SP01.cbz', 'Specials/Vinland Saga SP02.cbz'], ['Volume 1', 'Volume 2', 'Vinland Saga SP01', 'Vinland Saga SP02']],
    ['a colour edition', 'Berserk', [...range(1, 3).map((n) => `Chapter ${n}.cbz`), ...three('Color')], ['Chapter 1 +Color', 'Chapter 2 +Color', 'Chapter 3 +Color']],
    ['two more languages', 'Berserk', [...range(1, 2).map((n) => `Chapter ${n}.cbz`), 'AR/1.cbz', 'AR/2.cbz', 'JP/1.cbz', 'JP/2.cbz'], ['Chapter 1 +AR+JP', 'Chapter 2 +AR+JP']],
    ['an edition of volumes', 'Berserk', ['Berserk v01.cbz', 'Berserk v02.cbz', 'Color/Berserk v01.cbz', 'Color/Berserk v02.cbz'], ['Volume 1 +Color', 'Volume 2 +Color']],
    ['volumes and an edition in a folder', 'Berserk', ['Volume 1/Chapter 1.cbz', 'Volume 2/Chapter 2.cbz', 'Color/Chapter 1.cbz', 'Color/Chapter 2.cbz'], ['Chapter 1 +Color', 'Chapter 2 +Color']],
    ['chapters in the folder of a program inside each volume', 'Berserk', ['Volume 1/scans/Chapter 1.cbz', 'Volume 2/scans/Chapter 2.cbz'], same(2)],
    ['one series, seasons that start again', 'Tower of God', ['Tower of God S1/Ep 1.cbz', 'Tower of God S1/Ep 2.cbz', 'Tower of God S2/Ep 1.cbz'], ['Season 1 Chapter 1', 'Season 1 Chapter 2', 'Season 2 Chapter 1']]
  ])('%s', async (_what, name, files, chapters) => {
    const at = lay(name, files)
    expect(await offered(at)).toEqual({ [name]: chapters })
    expect((await scanFolder(at)).chapters.map(line)).toEqual(chapters)
  })
})

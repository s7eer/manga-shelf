import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  isDownloadChapterFile,
  isIgnoredDownloadName,
  parseDownloadChapterName,
  seriesTitleFromDownloadFile
} from '../src/shared/scan-rules'
import {
  matchDownloadSeries,
  normalizeAliases,
  typedAliases,
  normalizeDownloadFolders,
  REMOVED_WORK,
  removedNow,
  takesDownloads,
  wasRemoved,
  workKey,
  type DownloadSeriesRef
} from '../src/shared/download-folders'
import { safeFolderName } from '../src/shared/folder-name'
import { scanDownloadFolder } from '../src/main/download-scan'
import { detectDownloadLayout } from '../src/main/download-watch'

describe('download chapter names', () => {
  const cases: [string, number | null][] = [
    ['Chapter 12', 12],
    ['Chapter 12.5', 12.5],
    ['Ch. 12', 12],
    ['ch.031', 31],
    ['Vol.03 Ch.012', 12],
    ['Vol. 2 Chapter 7', 7],
    ['#12', 12],
    ['012', 12],
    ['[Group] Chapter 007 [English]', 7],
    ['Ch. 12 (v2) [Digital]', 12],
    ['Ch.12 - color', 12],
    ['[Group] Series - Ch. 005 [English]', 5],
    ['Series Name - 012 [Group]', 12],
    ['Vol.03', null],
    ['Artbook 2020', null],
    ['Extra', null],
    ['Chapter 12.cbz.part', null],
    ['Chapter 12.part.cbz', null]
  ]

  for (const [name, expected] of cases) {
    it(`parses "${name}" as ${expected ?? 'not a chapter'}`, () => {
      const parsed = parseDownloadChapterName(name)
      if (expected === null) expect(parsed).toBeNull()
      else expect(parsed?.number).toBe(expected)
      if (expected !== null) expect(parsed?.key).toBe(String(expected))
    })
  }

  it('recognizes chapter files and ignores temp/partial names', () => {
    expect(isDownloadChapterFile('Tokyo Ghoul - Ch 12.cbz')).toBe(true)
    expect(isDownloadChapterFile('Chapter 3.pdf')).toBe(true)
    expect(isDownloadChapterFile('Chapter 3.txt')).toBe(false)
    expect(isIgnoredDownloadName('Chapter 3.cbz.part')).toBe(true)
    expect(isIgnoredDownloadName('Chapter 3.cbz.crdownload')).toBe(true)
    expect(isIgnoredDownloadName('Chapter 3.5.cbz.!qB')).toBe(true)
    expect(isIgnoredDownloadName('Chapter 3.tmp.cbz')).toBe(true)
    expect(isIgnoredDownloadName('.DS_Store')).toBe(true)
    expect(isIgnoredDownloadName('Chapter 3.cbz')).toBe(false)
  })
})

describe('series names in flat download file names', () => {
  const cases: [string, string][] = [
    ['Tokyo Ghoul - Ch 12.cbz', 'Tokyo Ghoul'],
    ['[Group] Tokyo Ghoul - Chapter 012 (v2) [English].cbz', 'Tokyo Ghoul'],
    ['Tokyo.Ghoul.Ch.012.cbz', 'Tokyo Ghoul'],
    ['One Piece #1050.cbz', 'One Piece'],
    ['86 - Eighty Six - Ch.1.cbz', '86 - Eighty Six'],
    ['[Group] Frieren - 012 [English].cbz', 'Frieren'],
    ['Solo Leveling Chapter 179.pdf', 'Solo Leveling']
  ]
  for (const [name, expected] of cases) {
    it(`reads "${name}" as "${expected}"`, () => {
      expect(seriesTitleFromDownloadFile(name)).toBe(expected)
    })
  }
})

describe('matching downloads to library series', () => {
  const library: DownloadSeriesRef[] = [
    { id: 're', title: 'Tokyo Ghoul:re', rootPath: 'F:\\Manga\\Tokyo Ghoul re', aliases: ['Tokyo Ghoul Re'] },
    { id: 'tg', title: 'Tokyo Ghoul', rootPath: 'F:\\Manga\\Tokyo Ghoul' },
    { id: 'aot', title: 'Shingeki no Kyojin', rootPath: 'F:\\Manga\\Shingeki no Kyojin', aliases: ['Attack on Titan'] },
    { id: 'frieren', title: 'Frieren: Beyond Journey\'s End', rootPath: 'F:\\Manga\\Frieren' }
  ]

  it('matches punctuation, case and macrons through the normalized title', () => {
    expect(matchDownloadSeries('Tōkyō Ghoul :re', library)).toEqual({ kind: 'exact', seriesId: 're' })
    expect(matchDownloadSeries('TOKYO GHOUL RE', library)).toEqual({ kind: 'exact', seriesId: 're' })
  })

  it('matches an alias', () => {
    expect(matchDownloadSeries('Attack on Titan', library)).toEqual({ kind: 'exact', seriesId: 'aot' })
  })

  it('prefers a remembered mapping', () => {
    expect(matchDownloadSeries('Tokyo Ghoul', library, { tokyoghoul: 're' })).toEqual({ kind: 'mapped', seriesId: 're' })
    expect(matchDownloadSeries('Tokyo Ghoul', library, { tokyoghoul: 'missing' })).toEqual({ kind: 'exact', seriesId: 'tg' })
  })

  it('asks about a title that is only similar, even when there is just one', () => {
    expect(matchDownloadSeries('Frieren', library)).toEqual({ kind: 'ambiguous', candidates: [library[3]], similar: true })
  })

  it('never puts another work into a series whose name is part of its own', () => {
    // Real titles beside a real library: each of them was poured into the series on the right.
    const shelf: DownloadSeriesRef[] = ['Tokyo Ghoul:re', "JoJo's Bizarre Adventure - Part 8 - Jojolion", 'Jujutsu Kaisen', 'Berserk'].map((title, index) => ({ id: `s${index}`, title, rootPath: `F:\\Manga\\${index}` }))
    for (const name of ['Tokyo Ghoul', 'Tokyo Ghoul Redrawn', 'Jujutsu Kaisen 0', 'Jujutsu Kaisen Modulo', 'Berserk of Gluttony', "JoJo's Bizarre Adventure"]) {
      expect(matchDownloadSeries(name, shelf), name).toMatchObject({ kind: 'ambiguous', similar: true })
    }
    expect(matchDownloadSeries('JUJUTSU KAISEN', shelf)).toEqual({ kind: 'exact', seriesId: 's2' })
  })

  it('compares names in every script', () => {
    const shelf: DownloadSeriesRef[] = [{ id: 'a', title: 'طريق الفضّة', rootPath: 'F:\\a' }, { id: 'b', title: 'هجوم العمالقة 2', rootPath: 'F:\\b' }]
    expect(matchDownloadSeries('طريق الفضة', shelf)).toEqual({ kind: 'exact', seriesId: 'a' })
    // Both used to be "2".
    expect(matchDownloadSeries('قاتل الشياطين 2', shelf)).toEqual({ kind: 'none' })
    expect(workKey('The Tōkyō Ghoul:re')).toBe('tokyoghoulre')
  })

  it('remembers a work that was removed from the library', () => {
    expect(wasRemoved('Gone Road', { goneroad: REMOVED_WORK })).toBe(true)
    expect(wasRemoved('Gone Road', { goneroad: removedNow() })).toBe(true)
    expect(wasRemoved('Gone Road', { goneroad: 'some-series' })).toBe(false)
    expect(matchDownloadSeries('Gone Road', library, { goneroad: removedNow() })).toEqual({ kind: 'none' })
  })

  it('knows a series by its own folder, whatever it is called now', () => {
    const shelf: DownloadSeriesRef[] = [{ id: 'jojo', title: 'Jojolion', rootPath: 'E:/Comics/JoJo Part 8 - Jojolion/' }, { id: 'aot', title: 'هجوم العمالقة', rootPath: 'E:\\Comics\\Shingeki no Kyojin' }]
    expect(matchDownloadSeries('JoJo Part 8 - Jojolion', shelf)).toMatchObject({ kind: 'ambiguous' })
    expect(matchDownloadSeries('JoJo Part 8 - Jojolion', shelf, {}, 'E:\\Comics\\JoJo Part 8 - Jojolion')).toEqual({ kind: 'exact', seriesId: 'jojo' })
    expect(matchDownloadSeries('Shingeki no Kyojin', shelf, {}, 'e:\\comics\\shingeki no kyojin')).toEqual({ kind: 'exact', seriesId: 'aot' })
    // An answer that was given counts more.
    expect(matchDownloadSeries('Shingeki no Kyojin', shelf, { shingekinokyojin: 'jojo' }, 'E:\\Comics\\Shingeki no Kyojin')).toEqual({ kind: 'mapped', seriesId: 'jojo' })
  })

  it('knows a long title by the folder it is saved in, whose name is cut', () => {
    const title = 'I Was Reincarnated as the 7th Prince and Now I Can Take My Time Perfecting Magic at Last'
    const shelf: DownloadSeriesRef[] = [title, 'I Was Reincarnated as the 7th Prince'].map((name, index) => ({ id: `s${index}`, title: name, rootPath: `D:\\Manga\\${index}` }))
    expect(matchDownloadSeries(safeFolderName(title, ''), shelf)).toEqual({ kind: 'exact', seriesId: 's0' })
    // Two whose names are the same up to there: nobody but the person can tell.
    expect(matchDownloadSeries(safeFolderName(title, ''), [...shelf, { ...shelf[0], id: 's2', title: `${title}: Part 2` }])).toMatchObject({ kind: 'ambiguous' })
  })

  it('asks when several series could match', () => {
    for (const name of ['Tokyo Ghoul re v2', 'Tokyo Ghoul re extra']) {
      const match = matchDownloadSeries(name, library)
      expect(match.kind).toBe('ambiguous')
      if (match.kind === 'ambiguous') {
        expect(match.candidates.map((series) => series.id).sort()).toEqual(['re', 'tg'])
      }
    }
  })

  it('reports nothing when the library has no similar series', () => {
    expect(matchDownloadSeries('Berserk', library)).toEqual({ kind: 'none' })
    expect(matchDownloadSeries('', library)).toEqual({ kind: 'none' })
  })
})

describe('which series downloaded chapters can join', () => {
  const chapters = (kind: 'text' | 'zip') => [{ key: '1', number: 1, label: 'Chapter 1', file: 'a', kind, variants: [] }]
  it('files of a manga, and neither its novel nor the same work on a site', () => {
    expect(takesDownloads({ chapters: chapters('zip') })).toBe(true)
    expect(takesDownloads({ chapters: chapters('text') })).toBe(false)
    expect(takesDownloads({ chapters: chapters('zip'), web: { sourceId: 'hazelwood', url: 'https://site.test/a', thumbnail: null, shelved: true, checkedAt: 1 } })).toBe(false)
  })
})

describe('the Downloads folder of a student', () => {
  const root = mkdtempSync(join(tmpdir(), 'manga-shelf-student-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  let count = 0
  /** What is taken for manga of these files: the works, each with its files. A name ending in "/" is a folder with a picture in it. */
  async function taken(files: string[], library: string[] = []): Promise<Record<string, string[]>> {
    const at = join(root, String(++count))
    for (const file of files) { const path = join(at, file.endsWith('/') ? `${file}001.jpg` : file); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, 'x') }
    return Object.fromEntries((await scanDownloadFolder(at, 'series', undefined, (title) => library.includes(title))).map((group) => [group.name, group.chapters.map((chapter) => chapter.name)]))
  }

  it('is not turned into manga: homework, bills, scans, backups', async () => {
    expect(await taken([
      'Homework 3.pdf', 'Homework 03.pdf', 'Homework 04.pdf', 'EE330 HW 01.pdf', 'EE330 Homework 5.pdf', 'Lecture 05.pdf', 'Lec-05.pdf', 'EE330 - 3.pdf', 'EE330 - 03.pdf',
      'Invoice-0042.pdf', 'Invoice 2024-0042.pdf', 'Bill #12.pdf', 'Report_001.pdf', 'scan0001.pdf', 'scan_0001.pdf', 'CV.pdf', 'الواجب 03.pdf', 'محاضرة 5.pdf',
      'IMG_0001.zip', 'backup-001.zip', 'takeout-20241201T000000Z-001.zip', 'project v02.zip', 'University Physics Volume 3.pdf', 'archive-003.7z', 'photos 012.rar',
      'EE330 Chapter 3.pdf', 'EE 330 Ch 5.pdf', 'MATH-204 Chapter 2.pdf', 'Physics Chapter 7 Solutions.pdf', 'Lecture - Chapter 3.pdf', 'Chapter 3.pdf', 'ملخص الفصل 3.pdf',
      'Slides/Lecture 01.pdf', 'Slides/Lecture 02.pdf', 'Slides/Signals - 03.pdf', 'EE330/Chapter 1.pdf', 'EE330/Chapter 2.pdf', 'Lab 01/report.pdf', 'Photos/001.jpg'
    ])).toEqual({})
  })

  it('still gives the next chapters of a series that is in the library, however short their names are', async () => {
    const files = ['One Piece - 1051.pdf', 'One Piece #1052.pdf', 'JJK 237.pdf', 'JJK238.zip', 'Naruto - 5.pdf', 'Homework 03.pdf', '012.pdf']
    expect(await taken(files)).toEqual({})
    expect(await taken(files, ['One Piece', 'JJK', 'Homework'])).toEqual({ 'One Piece': ['One Piece - 1051.pdf', 'One Piece #1052.pdf'], JJK: ['JJK 237.pdf', 'JJK238.zip'] })
  })

  it('still gives every comic that says so', async () => {
    expect(await taken([
      'Naruto 003.cbz', 'Berserk v01.cbr', 'One Piece - Chapter 1100.pdf', 'One Piece - Ch 1101.zip', 'ون بيس الفصل 1100.pdf', 'JJK Ch 236.pdf', 'Tower of God S2 Ep. 12.rar',
      'Vagabond/Vagabond - 012.pdf', 'Vagabond/Vagabond - 013.pdf', 'Frieren/001.pdf', 'Frieren/002.pdf', 'Monster/Chapter 1/', 'Pluto/Pluto v01.pdf'
    ])).toEqual({
      Vagabond: ['Vagabond - 012.pdf', 'Vagabond - 013.pdf'], Frieren: ['001.pdf', '002.pdf'], Monster: ['Chapter 1'], Pluto: ['Pluto v01.pdf'],
      Naruto: ['Naruto 003.cbz'], Berserk: ['Berserk v01.cbr'], 'One Piece': ['One Piece - Chapter 1100.pdf', 'One Piece - Ch 1101.zip'], 'ون بيس': ['ون بيس الفصل 1100.pdf'],
      JJK: ['JJK Ch 236.pdf'], 'Tower of God': ['Tower of God S2 Ep. 12.rar']
    })
  })
})

describe('download settings records', () => {
  it('keeps one record per folder and defaults unknown layouts', () => {
    expect(normalizeDownloadFolders([
      { path: ' F:\\Downloads\\Manga ', layout: 'flat' },
      { path: 'f:\\downloads\\manga', layout: 'series' },
      { path: '', layout: 'flat' },
      { path: 'F:\\Other', layout: 'nonsense' },
      'not a folder'
    ])).toEqual([
      { path: 'F:\\Downloads\\Manga', layout: 'flat' },
      { path: 'F:\\Other', layout: 'series' }
    ])
  })

  it('drops empty and duplicate aliases', () => {
    expect(normalizeAliases([' Tokyo Ghoul re ', '', 'tokyo ghoul re', 'TG:re', 42])).toEqual(['Tokyo Ghoul re', 'TG:re'])
    expect(normalizeAliases('Tokyo Ghoul')).toEqual([])
  })
  it('reads other names from one field, and a name with a comma in it stays one', () => {
    const before = ['No Game, No Life', 'NGNL']
    expect(typedAliases('No Game, No Life, NGNL', before)).toEqual(before)
    expect(typedAliases('NGNL,No Game,  No Life , نو غيم', before)).toEqual(['NGNL', 'No Game, No Life', 'نو غيم'])
    expect(typedAliases('NGNL', before)).toEqual(['NGNL'])
    expect(typedAliases('One, Two, ', undefined)).toEqual(['One', 'Two'])
  })
})

describe('download layout detection', () => {
  const root = mkdtempSync(join(tmpdir(), 'manga-shelf-layout-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('detects the HakuNeko series layout', async () => {
    const folder = join(root, 'series')
    mkdirSync(join(folder, 'Tokyo Ghoul', 'Chapter 1'), { recursive: true })
    writeFileSync(join(folder, 'Tokyo Ghoul', 'Chapter 1', '001.jpg'), 'page')
    writeFileSync(join(folder, 'Tokyo Ghoul', 'Ch. 2.cbz'), 'archive')
    expect(await detectDownloadLayout(folder)).toBe('series')
  })

  it('detects flat chapter files', async () => {
    const folder = join(root, 'flat')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'Tokyo Ghoul - Ch 1.cbz'), 'archive')
    writeFileSync(join(folder, 'Berserk - Ch 2.cbz'), 'archive')
    expect(await detectDownloadLayout(folder)).toBe('flat')
  })

  it('falls back to the series preset for a missing folder', async () => {
    expect(await detectDownloadLayout(join(root, 'never existed'))).toBe('series')
  })
})

import { describe, expect, it } from 'vitest'
import { isWholeVolume, PROLOGUE, readChapterName } from '../src/shared/chapter-name'
import { arabicNumberAt, hanNumber } from '../src/shared/number-words'
import { chapterKindOfFile, parseChapterEntries } from '../src/shared/scan-rules'
import { FOLDERS, NAMES } from './fixtures/chapter-names'

/** What the reader makes of a name, in the words of the list: a number, "none" or "volume:3". */
function says(name: string): number | string {
  const read = readChapterName(name)
  if (isWholeVolume(read)) return `volume:${read.volume}`
  if (read.number === null) return 'none'
  return read.part && read.number > 0 ? Number((read.number + read.part / 10).toFixed(1)) : read.number
}

describe('real names of chapters', () => {
  it.each(NAMES.map((entry) => [entry.from, entry.name, entry.want] as const))('%s: "%s" is %s', (_from, name, want) => {
    expect(says(name)).toBe(want)
    // The same name on a file is the same chapter.
    for (const ending of ['.cbz', '.pdf', '.cbr', '.7z']) expect(readChapterName(name.trim() + ending)).toEqual(readChapterName(name))
  })
})

describe('the names of a whole folder', () => {
  it.each(FOLDERS.map((entry) => [entry.what, entry] as const))('%s', (_what, { folder, files, numbers }) => {
    const chapters = parseChapterEntries([...files].reverse().map((name) => ({ name, kind: chapterKindOfFile(name)! })), folder)
    expect(chapters.map(({ file, number }) => [file, number])).toEqual(files.map((file, index) => [file, numbers[index]]))
  })
})

describe('seasons, pieces and specials', () => {
  it('reads the season that stands before the chapter, and no other', () => {
    for (const [name, season] of [
      ['S2 - Chapter 5', 2], ['[Season 3] Ep. 12', 3], ['(S2) Ep. 13', 2], ['S03E12', 3], ['Tower of God Season 2 Chapter 120', 2], ['2nd Season Episode 4', 2],
      ['الموسم 2 الفصل 13', 2], ['الموسم الثاني الفصل 13', 2], ['시즌2 12화', 2],
      ['Chapter 200 [Season 1 End]', null], ['Chapter 100 - Season 2 Chapter 5', null], ['Chapter 12', null]
    ] as const) expect([name, readChapterName(name).season]).toEqual([name, season])
  })

  it('knows a piece of a chapter from a chapter whose title says "Part"', () => {
    expect(readChapterName('Chapter 12 Part 2')).toMatchObject({ number: 12, part: 2, piece: 'Part 2' })
    expect(readChapterName('0B - السياف الأسود')).toMatchObject({ number: 0, part: 2, piece: 'B' })
    expect(readChapterName('Chapter 0P')).toMatchObject({ number: 0, part: 16, piece: 'P' })
    expect(readChapterName('Chapter 12 - The Fall Part 2')).toMatchObject({ number: 12, part: null })
    expect(readChapterName('Chapter 12v2')).toMatchObject({ number: 12, part: null })
    expect(readChapterName('الفصل 12 الجزء 2')).toMatchObject({ number: 12, part: 2 })
  })

  it('counts specials on their own', () => {
    // Kavita wants its specials called so.
    for (const name of ['Vinland Saga SP01', 'SP02 - The Farm', 'Vinland Saga - SP3']) expect([name, readChapterName(name).special]).toEqual([name, true])
    for (const name of ['Spy x Family 12', 'Chapter 12 SP', 'WSP01', 'Naruto SP2000 12']) expect([name, readChapterName(name).special]).toEqual([name, false])
    expect(readChapterName('Vinland Saga SP01').title).toBe('Vinland Saga')
    for (const name of ['Special 3', 'Side Story Ep. 3', 'Extra 1', 'Bonus Chapter 2', 'فصل خاص 2', 'Extra', 'Epilogue']) expect([name, readChapterName(name).special]).toEqual([name, true])
    for (const name of ['Chapter 12.5 - Extra', 'Ch.0000 - Prologue', 'Chapter 3', 'Special A - Ch 12', 'Bonus Stage - Ch 12', 'Prologue of Love - Ch 12']) expect([name, readChapterName(name).special]).toEqual([name, false])
    for (const name of ['Solo Leveling Special - Ch 3', 'Special Episode 2', 'Extra Story 4', 'Extra - 5', 'Dragon Ball 2023 Special 88']) expect([name, readChapterName(name).special]).toEqual([name, true])
  })

  it('knows what comes before the first chapter', () => {
    for (const name of ['Prologue', '[Group] Prologue', 'المقدمة', 'مقدمة']) expect([name, PROLOGUE.test(name.replace(/\[.*?\]/, ''))]).toEqual([name, true])
    for (const name of ['Chapter 1', 'Epilogue', 'The Prologue of Love']) expect([name, PROLOGUE.test(name)]).toEqual([name, false])
  })
})

describe('the title of the work in a name', () => {
  it('is what stands before season, volume and chapter', () => {
    for (const [name, title] of [
      ['[Group] Tokyo Ghoul - Chapter 012 (v2) [English].cbz', 'Tokyo Ghoul'], ['Tokyo.Ghoul.Ch.012.cbz', 'Tokyo Ghoul'], ['One Piece #1050.cbz', 'One Piece'], ['86 - Eighty Six - Ch.1.cbz', '86 - Eighty Six'],
      ['Berserk v01 (2003) (Digital) (danke-Empire).cbz', 'Berserk'], ['One Piece 1080 (2023) (Digital) (1r0n).cbz', 'One Piece'], ['Tower of God Season 2 Chapter 120.cbz', 'Tower of God'],
      ['Special A - Ch 12.cbz', 'Special A'], ['Bonus Stage - Ch 12.cbz', 'Bonus Stage'], ['JJK12.pdf', 'JJK'], ['Mob Psycho 100 v01.cbz', 'Mob Psycho 100'],
      ['ون بيس الفصل 1100 مترجم.cbz', 'ون بيس'], ['هجوم العمالقة - الفصل ١٣٩.cbr', 'هجوم العمالقة'], ['Chapter 12.cbz', ''], ['012.cbz', '']
    ] as const) expect([name, readChapterName(name).title]).toEqual([name, title])
  })

  it('does not lend its number to a chapter', () => {
    expect(readChapterName('Mob Psycho 100 Extra', 'Mob Psycho 100').number).toBeNull()
    expect(readChapterName('Mob Psycho 100 7', 'Mob Psycho 100').number).toBe(7)
    expect(readChapterName('86 - 12', '86').number).toBe(12)
    expect(readChapterName('Area_51_-_03', 'Area 51').number).toBe(3)
    // A folder named after its first chapters says nothing about the others.
    expect(readChapterName('Gantz 12', 'Gantz 1').number).toBe(12)
    expect(readChapterName('One Piece 1100', 'One Piece 1100').number).toBe(1100)
  })
})

describe('numbers in words', () => {
  it('reads Arabic order words', () => {
    for (const [words, value] of [
      ['الأول', 1], ['الاول', 1], ['الأولى', 1], ['الثاني عشر', 12], ['الثانية عشرة', 12], ['العشرون', 20], ['الحادي والعشرون', 21], ['الخامس والعشرين: العودة', 25], ['التاسع والتسعون', 99],
      ['المئة', 100], ['الخامس بعد المئة', 105], ['الثاني والعشرون بعد المائة', 122], ['المئتان', 200], ['اثنا عشر', 12]
    ] as const) expect([words, arabicNumberAt(words)?.value]).toEqual([words, value])
    expect(arabicNumberAt('الأخير')).toBeNull()
    expect(arabicNumberAt('')).toBeNull()
    expect(arabicNumberAt('الثاني عشر - العودة')?.length).toBe('الثاني عشر'.length)
  })

  it('reads chapters, seasons and volumes that are numbered in words', () => {
    expect(readChapterName('الفصل الثاني عشر').number).toBe(12)
    expect(readChapterName('الفصل الحادي والعشرون: البداية').number).toBe(21)
    expect(readChapterName('المجلد الثالث').volume).toBe(3)
    expect(readChapterName('الفصل الأخير').number).toBeNull()
    expect([hanNumber('十二'), hanNumber('百二十'), hanNumber('三')]).toEqual([12, 120, 3])
  })
})

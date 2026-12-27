import { afterEach, describe, expect, it, vi } from 'vitest'
import { isFileAlready, isThereAlready, isNovelAlready, isWantedAnyway, wantAnyway } from '../src/renderer/src/translate/already-there'

afterEach(() => vi.unstubAllGlobals())

describe('a chapter that is Arabic already', () => {
  it('is known by its site, or by its own language where a site has many', () => {
    expect(isThereAlready({ language: 'ar' }, {})).toBe(true)
    expect(isThereAlready({ language: 'multi' }, { language: 'ar' })).toBe(true)
    expect(isThereAlready({ language: 'multi' }, { language: 'en' })).toBe(false)
    expect(isThereAlready({ language: 'en' }, {})).toBe(false)
    // The list of sites has not arrived yet, or the site was removed.
    expect(isThereAlready(undefined, undefined)).toBe(false)
  })
  it.each([
    ['F:\\Manga\\One Piece', 'الفصل 12.cbz', null, true],
    ['F:\\Manga\\One Piece', 'المجلد 1\\الفصل ١٢', null, true],
    ['F:\\Manga\\Berserk (Arabic)', 'ch1.cbz', null, true],
    ['F:\\Manga\\One Piece [AR]', 'ch1.cbz', null, true],
    ['F:\\Manga\\ون بيس مترجم', 'ch1.cbz', null, true],
    ['F:\\Manga\\One Piece', 'ch1.pdf', 'arabic', true],
    // Friends give an English work an Arabic name, too.
    ['F:\\Manga\\هجوم العمالقة', 'Chapter 12.cbz', null, false],
    ['F:\\مانجا\\One Piece', 'ch1.pdf', 'color', false],
    ['F:\\Manga\\Arabian Nights', 'Chapter 1.cbz', null, false]
  ])('is guessed for %s, %s (%s)', (rootPath, file, variant, expected) => expect(isFileAlready({ rootPath }, { file }, variant)).toBe(expected))
  it('is guessed by where the file really lies', () => {
    expect(isFileAlready({ rootPath: 'https://site.test/work' }, { file: 'https://site.test/work/1', absolutePath: 'E:\\Saved\\ون بيس\\الفصل 1' }, null)).toBe(true)
  })
})

describe('a chapter that is English already', () => {
  it('is known by en as the site or chapter language', () => {
    expect(isThereAlready({ language: 'en' }, {}, 'en')).toBe(true)
    expect(isThereAlready({ language: 'multi' }, { language: 'en' }, 'en')).toBe(true)
    expect(isThereAlready({ language: 'multi' }, { language: 'ar' }, 'en')).toBe(false)
    expect(isThereAlready({ language: 'ar' }, {}, 'en')).toBe(false)
  })
  it.each([
    ['F:\\Manga\\Berserk (English)', 'ch1.cbz', null, true],
    ['F:\\Manga\\One Piece [EN]', 'ch1.cbz', null, true],
    ['F:\\Manga\\One Piece (en)', 'ch1.cbz', null, true],
    ['F:\\Manga\\One Piece', 'ch1.pdf', 'eng', true],
    // Latin letters alone say nothing, and an Arabic chapter is not English.
    ['E:\\Books\\Spanish', 'Chapter 1.cbz', null, false],
    ['F:\\Manga\\Berserk', 'ch1.cbz', null, false],
    ['F:\\Manga\\الفصل 12', 'ch1.cbz', null, false],
    ['F:\\Manga\\Englishman', 'Chapter 1.cbz', null, false]
  ])('is guessed for %s, %s (%s)', (rootPath, file, variant, expected) => expect(isFileAlready({ rootPath }, { file }, variant, 'en')).toBe(expected))
  it('is known for a novel by its book language, its site language or its name', () => {
    expect(isNovelAlready({ rootPath: 'E:\\Books' }, { file: 'English.epub#c1' }, { lang: null }, 'en')).toBe(true)
    expect(isNovelAlready({ rootPath: 'E:\\Books' }, { file: 'Spanish.epub#c1' }, { lang: 'en' }, 'en')).toBe(true)
    expect(isNovelAlready({ rootPath: 'E:\\Books' }, { file: 'Spanish.epub#c1' }, { lang: null }, 'en')).toBe(false)
    expect(isNovelAlready({ rootPath: 'E:\\Books' }, { file: 'Chapter 1.txt#c1' }, { lang: null }, 'en')).toBe(false)
    expect(isNovelAlready({ rootPath: 'E:\\Books' }, { file: 'Arabic.epub#c1' }, { lang: 'ar' }, 'ar')).toBe(true)
  })
  it('keeps the list of works translated anyway for each language, Arabic where it was', () => {
    const memory = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, String(value)) } })
    wantAnyway('Road')
    expect(isWantedAnyway('Road')).toBe(true)
    expect(isWantedAnyway('Road', 'en')).toBe(false)
    wantAnyway('Road', 'en')
    expect(isWantedAnyway('Road', 'en')).toBe(true)
    expect([...memory.keys()].sort()).toEqual(['manga-shelf:translate-anyway', 'manga-shelf:translate-anyway:en'])
    expect(JSON.parse(memory.get('manga-shelf:translate-anyway')!)).toEqual(['Road'])
    expect(JSON.parse(memory.get('manga-shelf:translate-anyway:en')!)).toEqual(['Road'])
  })
})

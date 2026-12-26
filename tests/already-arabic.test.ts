import { describe, expect, it } from 'vitest'
import { isArabicFile, isArabicThere } from '../src/renderer/src/translate/already-arabic'

describe('a chapter that is Arabic already', () => {
  it('is known by its site, or by its own language where a site has many', () => {
    expect(isArabicThere({ language: 'ar' }, {})).toBe(true)
    expect(isArabicThere({ language: 'multi' }, { language: 'ar' })).toBe(true)
    expect(isArabicThere({ language: 'multi' }, { language: 'en' })).toBe(false)
    expect(isArabicThere({ language: 'en' }, {})).toBe(false)
    // The list of sites has not arrived yet, or the site was removed.
    expect(isArabicThere(undefined, undefined)).toBe(false)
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
  ])('is guessed for %s, %s (%s)', (rootPath, file, variant, expected) => expect(isArabicFile({ rootPath }, { file }, variant)).toBe(expected))
  it('is guessed by where the file really lies', () => {
    expect(isArabicFile({ rootPath: 'https://site.test/work' }, { file: 'https://site.test/work/1', absolutePath: 'E:\\Saved\\ون بيس\\الفصل 1' }, null)).toBe(true)
  })
})

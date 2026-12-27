import { describe, expect, it } from 'vitest'
import { cleanArabic } from '../src/main/novel/clean'
import { inArabicLetters } from '../src/shared/arabic-letters'
import { readMends } from '../src/shared/mends'
import { readNovelTranslation } from '../src/shared/novel'
import { readAnswer, readNames, readTranslation } from '../src/shared/translate'

describe('letters and marks that are always right', () => {
  it('turns Persian letters into the Arabic ones', () => {
    expect(inArabicLetters('کتابی الیوم')).toBe('كتابي اليوم')
    expect(inArabicLetters('على فتى')).toBe('على فتى')
  })
  it('writes a quotation mark once', () => {
    expect(inArabicLetters('«باب الدار»»، قال')).toBe('«باب الدار»، قال')
    expect(inArabicLetters('««باب الدار» هناك')).toBe('«باب الدار» هناك')
    expect(inArabicLetters('““باب””')).toBe('“باب”')
  })
  it('leaves a quotation in a quotation, and one that began in another bubble', () => {
    for (const text of ['قال: «سمعت «الباب»»', '««الباب» يا فتى»', 'إلى الباب»»']) expect(inArabicLetters(text)).toBe(text)
  })
  it('counts for answers, for what was translated before, for names and for novels', () => {
    const box = [10, 10, 90, 40]
    expect(readAnswer({ pages: [{ page: 1, items: [{ box, arabic: 'یوم' }] }] }, [{ width: 100, height: 100 }])![0][0].text).toBe('يوم')
    expect(readTranslation({ version: 1, pageCount: 1, pages: { 1: [{ box: [0.1, 0.1, 0.2, 0.2], text: 'یوم' }] } }, 1)!.pages[1][0].text).toBe('يوم')
    expect(readNames([{ name: 'Kiri', arabic: 'کیری' }])).toEqual([{ name: 'Kiri', written: 'كيري' }])
    expect(cleanArabic('یوم')).toBe('يوم')
    expect(readMends([{ page: 1, over: [], lines: [{ box: [0.1, 0.1, 0.2, 0.2], text: 'یوم', by: 'hand' }] }], 1)[0].lines[0].text).toBe('يوم')
    expect(readNovelTranslation({ version: 1, count: 1, paragraphs: { 1: 'یوم کیری' }, marks: {}, names: { Kiri: 'کیری' } })).toMatchObject({ paragraphs: { 1: 'يوم كيري' }, names: { Kiri: 'كيري' } })
  })
})

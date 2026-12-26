/** The words on the page of a work on a site: what is missing here and who has it, where the reader is, and why a site says nothing. */
import { describe, expect, it } from 'vitest'
import type { SourceChapter } from '../src/shared/sources'
import type { Chapter } from '../src/shared/types'
import { lineOf, type Standing } from '../src/renderer/src/site-work/chapter-line'
import { hereWords, missingNote, namesOfSites, placesWith, placeWords, silentWords } from '../src/renderer/src/site-work/page-words'
import type { KnownPlace } from '../src/renderer/src/site-work/places'

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const chapters = (...numbers: number[]): SourceChapter[] => numbers.map((number) => ({ url: `https://a.test/${number}`, title: `Chapter ${number}`, number }) as SourceChapter)
const place = (name: string, language: string, ...has: NonNullable<KnownPlace['has']>): KnownPlace =>
  ({ sourceId: `custom:${name}`, url: `https://${name}/`, language, has, count: has.reduce<number>((sum, span) => sum + (typeof span === 'number' ? 1 : span[1] - span[0] + 1), 0), at: 1 })
const names = (places: readonly KnownPlace[]): string => places.map(({ sourceId }) => sourceId.replace('custom:', '')).join()
/** What real sites have of one work: an Arabic one from the middle on, another with scraps of the beginning, and three English ones with everything. */
const others = [place('tik', 'ar', [1, 1], [116, 272]), place('pill', 'en', [1, 291]), place('weeb', 'en', [1, 291]), place('read', 'en', [1, 291])]

describe('what is missing here', () => {
  const late = lineOf(chapters(...range(127, 291)), { last: 291 }), early = lineOf(chapters(...range(1, 78)), { last: 327 })
  it('is said with the sites that have it, in one language', () => {
    expect(noteOf(late, [...others, place('team', 'ar', [1, 291])])).toMatchObject({ small: 'They are on team' })
    expect(noteOf(early, [place('weeb', 'en', [1, 327])])).toMatchObject({ title: 'After 78 it goes on in English', small: 'weeb' })
  })
  it('is not said when nobody has it, or nothing is missing', () => {
    expect(noteOf(late, [others[0]])).toBeNull()
    expect(noteOf(lineOf(chapters(1, 2, 3), { last: 3 }), others)).toBeNull()
  })
  it('leads to who has most of it, and to who has a few only when nobody has more', () => {
    const wish = { language: 'ar', next: 127 }
    expect(names(placesWith(others, range(1, 126), wish))).toBe('pill,weeb,read')
    expect(names(placesWith([others[0]], range(1, 126), wish))).toBe('tik')
    expect(placesWith(others, range(292, 300), wish)).toEqual([])
    expect(placesWith(others, [], wish)).toEqual([])
  })
})

describe('the other words', () => {
  it('names of sites are few', () => {
    expect([[], ['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']].map(namesOfSites)).toEqual(['', 'A', 'A and B', 'A, B and C', 'A, B and 2 others'])
  })
  it('the red line says where somebody is, here or on the other site', () => {
    const line = lineOf(chapters(1, 2, 3), { last: 3 }), standing = { place: { index: 1 }, inside: 'Page 4 of 19' } as Standing
    expect(placeWords(line, standing, null)).toBe('You are at 2, page 4 of 19')
    expect(placeWords(line, standing, { at: { number: 88, label: 'Chapter 88' } as Chapter, site: 'Lantern' })).toBe('You read it on Lantern, up to chapter 88')
    expect(placeWords(line, null, null)).toBe('You are here')
  })
  it('of a silent site it is said why, and what can be read all the same', () => {
    ])
    const line = lineOf(chapters(...range(1, 9)), { last: 9 }), here = (...numbers: number[]) => hereWords(line, (url) => numbers.some((number) => url === `https://a.test/${number}`))
    expect([here(), here(4), here(4, 5, 6), here(1, 5, 9)]).toEqual([null, 'Chapter 4 is on this PC.', 'Chapters 4 to 6 are on this PC.', '3 chapters are on this PC.'])
  })
})

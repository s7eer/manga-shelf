import { describe, expect, it } from 'vitest'
import type { SourceChapter } from '../src/shared/sources'
import { chapterLabel, nextChapter, previousChapter } from '../src/renderer/src/reader/webChapters'

const chapter = (number: number | null, title = String(number)): SourceChapter => ({
  url: `https://example.test/c/${title}`,
  title,
  number,
  dateText: null
})

// Sites list chapters newest-first.
const list = [chapter(12), chapter(11), chapter(null, 'Extra'), chapter(10), chapter(10, '10 (other group)'), chapter(9)]

describe('web reader chapter order', () => {
  it('leaves no chapter out: a special stands after the chapter it came after', () => {
    expect(nextChapter(list, list[3].url)?.title).toBe('Extra')
    expect(previousChapter(list, list[1].url)?.title).toBe('Extra')
  })
  it('counts the same chapter from another translation group once', () => {
    expect(nextChapter(list, list[4].url)?.title).toBe('Extra')
    expect(previousChapter(list, list[2].url)?.number).toBe(10)
    expect(nextChapter(list, list[5].url)?.number).toBe(10)
    expect(previousChapter(list, list[5].url)).toBeNull()
  })
  it('reads the seasons of a webtoon one after the other', () => {
    const seasons = ['S2 - Chapter 2', 'S2 - Chapter 1', 'S1 - Chapter 2', 'S1 - Chapter 1'].map((title) => chapter(Number(title.slice(-1)), title))
    expect(nextChapter(seasons, seasons[2].url)?.title).toBe('S2 - Chapter 1')
    expect(previousChapter(seasons, seasons[1].url)?.title).toBe('S1 - Chapter 2')
    expect(seasons.map(chapterLabel)).toEqual(['S2 - Chapter 2', 'S2 - Chapter 1', 'S1 - Chapter 2', 'S1 - Chapter 1'])
  })
  it('has no next chapter after the newest one', () => {
    expect(nextChapter(list, list[0].url)).toBeNull()
  })
  it('falls back to the site order for specials without a number', () => {
    expect(nextChapter(list, list[2].url)?.number).toBe(11)
    expect(previousChapter(list, list[2].url)?.number).toBe(10)
  })
  it('labels numbered chapters briefly and specials by their title', () => {
    expect(chapterLabel(chapter(354, '354 - title'))).toBe('Chapter 354')
    expect(chapterLabel(chapter(101, '101 - بداية الموسم الثاني'))).toBe('Chapter 101')
    expect(chapterLabel(chapter(0, '0B - The Second'))).toBe('0B - The Second')
    expect(chapterLabel(chapter(null, 'Extra'))).toBe('Extra')
  })
})

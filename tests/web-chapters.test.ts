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
  it('moves by chapter number, not list position', () => {
    expect(nextChapter(list, list[3].url)?.number).toBe(11)
    expect(previousChapter(list, list[1].url)?.number).toBe(10)
  })
  it('skips duplicate numbers from other translation groups', () => {
    expect(nextChapter(list, list[4].url)?.number).toBe(11)
    expect(previousChapter(list, list[5].url)).toBeNull()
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
    expect(chapterLabel(chapter(null, 'Extra'))).toBe('Extra')
  })
})

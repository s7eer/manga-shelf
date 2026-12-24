/** A bookmark in a chapter that is read downwards keeps its place on the picture: one can be forty windows long. */
import { describe, expect, it } from 'vitest'
import { bookmarkAt, markWords } from '../src/shared/bookmarks'
import { normalizeLibrary } from '../src/main/library-store'
import type { Bookmark, Chapter } from '../src/shared/types'

const mark = (page: number, share?: number, chapterKey = '1'): Bookmark => ({ id: `${chapterKey}-${page}-${share}`, chapterKey, page, variant: null, createdAt: 1, ...(share === undefined ? {} : { share }) })
const chapter = (pageCount: number): Chapter => ({ key: '1', number: 1, label: 'Chapter 1', file: 'a', variants: [], pageCount })

describe('which bookmark stands at a place', () => {
  const marks = [mark(1), mark(2, 0.2), mark(2, 0.8), mark(2, 0.5, '9')]
  it('is the one of the page where pages are turned', () => {
    expect(bookmarkAt(marks, { chapterKey: '1', page: 1 })).toBe(marks[0])
    expect(bookmarkAt(marks, { chapterKey: '1', page: 2 })).toBe(marks[1])
    expect(bookmarkAt(marks, { chapterKey: '1', page: 3 })).toBeUndefined()
  })
  it('is the nearest one within reach where a page is read downwards', () => {
    expect(bookmarkAt(marks, { chapterKey: '1', page: 2, share: 0.75 }, 0.1)).toBe(marks[2])
    expect(bookmarkAt(marks, { chapterKey: '1', page: 2, share: 0.5 }, 0.1)).toBeUndefined()
    expect(bookmarkAt(marks, { chapterKey: '1', page: 2, share: 0.45 }, 0.4)).toBe(marks[1])
    // One from before stands at the head of its page.
    expect(bookmarkAt(marks, { chapterKey: '1', page: 1, share: 0.05 }, 0.1)).toBe(marks[0])
    expect(bookmarkAt(marks, { chapterKey: '1', page: 1, share: 0.4 }, 0.1)).toBeUndefined()
  })
  it('is called by its page, or by how far into the chapter it is where nobody counts pages', () => {
    expect(markWords(chapter(20), mark(12))).toBe('Page 12')
    expect(markWords(chapter(20), mark(12, 0.5))).toBe('Page 12')
    expect(markWords(chapter(4), mark(1, 0.68))).toBe('17%')
    expect(markWords(chapter(4), mark(2))).toBe('Page 2')
  })
})

describe('the library file', () => {
  it('keeps how far down the page it is, and nothing that is no share', () => {
    const read = (share: unknown) => normalizeLibrary({ version: 1, series: [], bookmarks: { a: [{ id: 'x', chapterKey: '1', page: 2, variant: null, createdAt: 1, share }] } }).bookmarks.a[0].share
    expect([read(0.25), read(1), read(0), read(1.5), read('half'), read(undefined)]).toEqual([0.25, 1, undefined, undefined, undefined, undefined])
  })
})

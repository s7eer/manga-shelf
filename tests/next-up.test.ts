import { describe, expect, it } from 'vitest'
import { nextUp, nextUpWords, pageWords, partRead, placeWords } from '../src/shared/next-up'
import type { Chapter, Progress } from '../src/shared/types'

const chapter = (key: string, more: Partial<Chapter> = {}): Chapter => ({ key, number: Number(key), label: `Chapter ${key}`, file: key, variants: [], pageCount: 12, ...more })
const chapters = ['1', '2', '3', '4'].map((key) => chapter(key))
const at = (chapterKey: string, page: number, variant: string | null = null): Progress => ({ chapterKey, page, variant, updatedAt: 1 })
const next = (place: Progress | undefined, read: string[], list = chapters) => {
  const up = nextUp({ chapters: list }, place, new Set(read))
  return up && [up.step, up.chapter.key, up.page]
}

describe('what comes next in a work', () => {
  it('goes back to the page reading stopped at', () => {
    expect(next(at('2', 5), ['1'])).toEqual(['resume', '2', 5])
    expect(nextUp({ chapters }, at('2', 5, 'color'), new Set())?.variant).toBe('color')
  })

  it('offers the next chapter once this one is finished', () => {
    expect(next(at('1', 12), ['1'])).toEqual(['next', '2', 1])
    // The last spread shows two pages, a scrolled chapter stops with its last page half in view.
    expect(next(at('1', 11), ['1'])).toEqual(['next', '2', 1])
    // A chapter on a site that was never opened here has no page count.
    expect(next(at('1', 1), ['1'], [chapter('1', { pageCount: undefined }), chapter('2')])).toEqual(['next', '2', 1])
  })

  it('stays in a chapter that is being read again', () => {
    expect(next(at('1', 4), ['1', '2', '3'])).toEqual(['resume', '1', 4])
  })

  it('counts the pages of the edition that is read', () => {
    const colour = chapter('1', { variants: [{ name: 'color', file: 'c', pageCount: 30 }] })
    expect(next(at('1', 12, 'color'), ['1'], [colour, chapter('2')])).toEqual(['resume', '1', 12])
    expect(next(at('1', 30, 'color'), ['1'], [colour, chapter('2')])).toEqual(['next', '2', 1])
  })

  it('goes by how far down a picture reading came, where a chapter is a few long pictures', () => {
    const strip = [chapter('1', { pageCount: 2 }), chapter('2', { pageCount: 1 })]
    // Read before, and now read again: the first window of its last picture is not its end.
    expect(next({ ...at('1', 2), share: 0.1 }, ['1'], strip)).toEqual(['resume', '1', 2])
    expect(next({ ...at('1', 2), share: 0.97 }, ['1'], strip)).toEqual(['next', '2', 1])
    expect(next({ ...at('2', 1), share: 0.02 }, ['1', '2'], strip)).toEqual(['resume', '2', 1])
    const up = nextUp({ chapters: strip }, { ...at('1', 1), share: 0.5 }, new Set())!
    expect([partRead(up, 2), pageWords(up), placeWords(up)]).toEqual([0.25, '25 % read', 'Chapter 1 · 25 % read'])
    // Of many pages each one counts, read downwards or not.
    const pages = nextUp({ chapters }, { ...at('2', 5), share: 0.5 }, new Set())!
    expect([partRead(pages, 12), pageWords(pages), placeWords(pages)]).toEqual([4.5 / 12, 'Page 5 of 12', 'Chapter 2 · Page 5'])
    expect(partRead(at('2', 6), 12)).toBe(0.5)
  })

  it('starts at the beginning, or after what was marked as read by hand', () => {
    expect(next(undefined, [])).toEqual(['start', '1', 1])
    expect(next(undefined, ['1', '2'])).toEqual(['next', '3', 1])
    expect(next(at('gone', 3), ['1'])).toEqual(['next', '2', 1])
  })

  it('says so when nothing is left, and when there is nothing at all', () => {
    expect(next(at('4', 12), ['1', '2', '3', '4'])).toEqual(['done', '4', 1])
    expect(next(undefined, ['4'])).toEqual(['done', '4', 1])
    expect(next(undefined, [], [])).toBeNull()
  })

  it('has words for a button', () => {
    const words = (place: Progress | undefined, read: string[], list = chapters) => nextUpWords(nextUp({ chapters: list }, place, new Set(read))!)
    expect(words(at('2', 5), [])).toBe('Resume chapter 2')
    expect(words(at('1', 12), ['1'])).toBe('Read chapter 2')
    expect(words(at('4', 12), ['4'])).toBe('Read chapter 4 again')
    expect(words(undefined, [], [chapter('x', { label: 'Extra: Rain' })])).toBe('Read Extra: Rain')
    // A long name of a chapter belongs in the list.
    const long = 'شكراً لك يا عمي بارتولوميو كوما'
    expect(words(undefined, [], [chapter('1100', { label: `1100 - ${long}` })])).toBe('Read chapter 1100')
    expect(words(at('x', 3), [], [chapter('x', { label: long, number: Number.NaN })])).toBe('Resume reading')
  })
})

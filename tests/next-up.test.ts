import { describe, expect, it } from 'vitest'
import { besideChapter, calledInSentence, nextUp, nextUpWords, pageWords, partRead, placeWords } from '../src/shared/next-up'
import type { Chapter, Progress } from '../src/shared/types'

const chapter = (key: string, more: Partial<Chapter> = {}): Chapter => ({ key, number: Number(key), label: `Chapter ${key}`, file: key, variants: [], pageCount: 12, ...more })
const chapters = ['1', '2', '3', '4'].map((key) => chapter(key))
const at = (chapterKey: string, page: number, variant: string | null = null): Progress => ({ chapterKey, page, variant, updatedAt: 1 })
const next = (place: Progress | undefined, read: string[], list = chapters) => {
  const up = nextUp({ chapters: list }, place, new Set(read))
  return up && [up.step, up.chapter.key, up.page]
}

describe('the chapter before and after one', () => {
  const work = (left: string[], away: string[]) => ({ title: 'Road', chapters: chapters.filter(({ key }) => left.includes(key)), away: chapters.filter(({ key }) => away.includes(key)) })
  const both = (left: string[], away: string[], key: string) => ([-1, 1] as const).map((delta) => besideChapter(work(left, away), key, delta)?.key)

  it('are its neighbours in the list', () => {
    expect(both(['1', '2', '3'], [], '2')).toEqual(['1', '3'])
    expect(both(['1', '2', '3'], [], '1')).toEqual([undefined, '2'])
    expect(both(['1', '2', '3'], [], '3')).toEqual(['2', undefined])
  })
  it('stay the same once its file is gone, and are none for a chapter nobody knows', () => {
    expect(both(['1', '3', '4'], ['2'], '2')).toEqual(['1', '3'])
    expect(both(['2', '3'], ['1'], '1')).toEqual([undefined, '2'])
    expect(both(['1', '2', '3'], ['4'], '4')).toEqual(['3', undefined])
    expect(both(['1', '2', '3'], [], '4')).toEqual([undefined, undefined])
    expect(both([], ['1'], '1')).toEqual([undefined, undefined])
  })
})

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
    expect([partRead(up, 2), pageWords(up), placeWords(up)]).toEqual([0.25, '25% read', 'Chapter 1 · 25% read'])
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

  it('goes on after a chapter that the new site of a work does not have, by its number', () => {
    // An address says nothing of a chapter's place: "01J76" is no number.
    const there = (key: string, number = Number(key)) => chapter(key, { number, file: `https://site.test/chapters/01J76-${100 - number}/` })
    const after = (left: Chapter[], gone: Chapter, read: string[] = []) => { const up = nextUp({ chapters: left, away: [gone] }, at(gone.key, 3), new Set(read)); return up && [up.step, up.chapter.key] }
    expect(after(['1', '2', '3'].map((key) => there(key)), there('2.5'))).toEqual(['next', '3'])
    expect(after(['1', '2', '3'].map((key) => there(key)), there('7'), ['1', '2', '3'])).toEqual(['done', '3'])
    // Counted anew in every season, or an extra without a number: then what was read last says where.
    expect(after([there('1'), there('2'), there('1~2', 1), there('2~2', 2)], there('1.5'), ['1', '2'])).toEqual(['next', '1~2'])
    expect(after(['1', '2', '3'].map((key) => there(key)), there('extra', Number.NaN), ['1'])).toEqual(['next', '2'])
  })

  it('goes on after a chapter whose file is gone', () => {
    // Read and deleted to make room, also together with everything before it.
    const gone = (key: string) => chapter(key, { file: `Chapter ${key}.cbz` })
    const after = (left: string[], away: string[], place: Progress, read: string[]) => {
      const up = nextUp({ title: 'Road', chapters: left.map(gone), away: away.map(gone) }, place, new Set(read))
      return up && [up.step, up.chapter.key, up.page]
    }
    expect(after(['1', '2', '4', '5'], ['3'], at('3', 12), ['1', '2', '3'])).toEqual(['next', '4', 1])
    expect(after(['6', '7'], ['1', '2', '3', '4', '5'], at('5', 12), ['1', '2', '3', '4', '5'])).toEqual(['next', '6', 1])
    // Left in the middle of it, or never finished one: the page is gone too, and what was read before is not offered again.
    expect(after(['9', '10', '11'], ['8'], at('8', 4), [])).toEqual(['next', '9', 1])
    expect(after(['1', '2', '10.5', '11'], ['10'], at('10', 2), ['1'])).toEqual(['next', '10.5', 1])
    // Nothing comes after it.
    expect(after(['1', '2'], ['3'], at('3', 12), ['1', '2', '3'])).toEqual(['done', '2', 1])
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
  it('calls the chapters of a book as the book does, not by their place in the row', () => {
    const say = (label: string, number: number, file = 'Lamp Keeper v02.epub#a1') => nextUpWords({ chapter: chapter('x', { label, number, file, kind: 'text' }), page: 3, variant: null, step: 'resume' })
    // Every volume begins with chapter 1.
    expect(say('Chapter 1: The Boy Who Lit the Lamp', 15)).toBe('Resume volume 2, chapter 1')
    expect(say('Chapter 1', 15)).toBe('Resume volume 2, chapter 1')
    expect(say('Chapter 1: The Boy Who Lit the Lamp', 15, 'The Lamp, Complete.epub#a1')).toBe('Resume chapter 1')
    // One that counts on through all its volumes needs no volume.
    expect(say('Chapter 15: The Boy Who Lit the Lamp', 15)).toBe('Resume chapter 15')
    expect(say('Chapter 12.5: The Boy Who Lit the Lamp', 12.01, 'sea.txt#a1')).toBe('Resume chapter 12.5')
    // A prologue is no chapter 0.01.
    expect(say('Prologue: The Night the Sea Went Quiet', 0.01)).toBe('Resume Prologue')
    expect(say('The Storm That Came Over the Sea in the Night', 7)).toBe('Resume reading')
    // "Did you read the 14 chapters before volume 2, chapter 1 already?"
    expect(calledInSentence(chapter('x', { label: 'Chapter 1: The Boy Who Lit the Lamp', number: 15, file: 'Lamp Keeper v02.epub#a1', kind: 'text' }))).toBe('volume 2, chapter 1')
    expect(calledInSentence(chapter('x', { label: 'The Storm That Came Over the Sea in the Night', number: 7, file: 'sea.txt#a1', kind: 'text' }))).toBe('The Storm That Came Over the Sea in the Night')
    // A site gives its chapters their numbers itself.
    expect(say('الفصل 862: قيمة لا يعرفها أحد من الناس', 862, 'https://site/862')).toBe('Resume chapter 862')
  })
})

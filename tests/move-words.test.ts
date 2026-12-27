/** What the window says of a move, where its pages lead afterwards, and what it asks of the download queue. */
import { describe, expect, it } from 'vitest'
import { downloadRequests } from '../src/renderer/src/sites/download-choices'
import { chapterTyped, moveLines, numberTyped, spansOf, type MoveWords } from '../src/renderer/src/sites/move-words'
import { namesInTitle } from '../src/renderer/src/sites/names-in-title'
import { routeAfterMove } from '../src/renderer/src/state/move-routes'
import { matchChapters } from '../src/shared/chapter-match'
import type { MoveFacts } from '../src/shared/move-work'
import type { SourceChapter } from '../src/shared/sources'
import type { Chapter } from '../src/shared/types'
import { webChapters } from '../src/shared/web-series'

const chapter = (number: number, label = `Chapter ${number}`): Chapter => ({ key: label, number, label, file: `https://old.test/${label}`, variants: [] })
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const listed = (number: number | null, title = `Chapter ${number}`): SourceChapter => ({ url: `https://new.test/${title}`, title, number, dateText: null })

describe('chapters in few words', () => {
  it('are named by their numbers, and those in a row together', () => {
    expect(spansOf([chapter(10.5), chapter(12), ...range(16, 20).map((n) => chapter(n))])).toBe('10.5, 12 and 16–20')
    expect(spansOf([chapter(3)])).toBe('3')
    expect(spansOf([chapter(3), chapter(4)])).toBe('3 and 4')
  })
  it('by their names where the number says nothing', () => {
    expect(spansOf([chapter(Number.NaN, 'Extra: Rain'), chapter(4)])).toBe('Extra: Rain and 4')
    // Two seasons with a chapter 5 each.
    expect(spansOf([chapter(5, 'S1 - Chapter 5'), chapter(5, 'S2 - Chapter 5')])).toBe('S1 - Chapter 5 and S2 - Chapter 5')
    expect(spansOf([chapter(Number.NaN, 'فصل خاص')])).toBe('\u2068فصل خاص\u2069')
  })
  it('and never more than a line of them', () => {
    const odd = range(1, 40).filter((n) => n % 2).map((n) => chapter(n))
    expect(spansOf(odd)).toBe('1, 3, 5, 7, 9, 11 and 14 more')
  })
})

describe('a chapter that somebody types', () => {
  it('is a number, in any digits', () => {
    expect(['25', ' 25 ', '٢٥', '۲۵', '10.5', '10,5', '١٠٫٥', '', 'x'].map(numberTyped)).toEqual([25, 25, 25, 25, 10.5, 10.5, 10.5, Number.NaN, Number.NaN])
  })
  it('is the nearest one where every season has that number', () => {
    // As a site lists them: the newest first.
    const chapters = [['S2 - 3', 3], ['S2 - 2', 2], ['S2 - 1', 1], ['S1 - 3', 3], ['S1 - 2', 2], ['S1 - 1', 1]].map(([title, number]) => listed(number as number, title as string))
    const found = (number: number, near?: string) => chapterTyped(chapters, number, near && `https://new.test/${near}`)?.title
    expect([found(2), found(2, 'S1 - 3'), found(3, 'S1 - 1'), found(1, 'S2 - 3'), found(9)]).toEqual(['S2 - 2', 'S1 - 2', 'S1 - 3', 'S2 - 1', undefined])
    expect(chapterTyped([{ ...chapters[0], locked: true }], 3)).toBeUndefined()
  })
  it('is the upload that the list goes by where a site has it twice', () => {
    const [again, first] = [{ ...listed(25), url: 'https://new.test/again' }, listed(25)]
    const chapters = [listed(26), again, first, listed(24)]
    expect(chapterTyped(chapters, 25)?.url).toBe(first.url)
    const here = { title: 'A', chapters: webChapters([listed(25), listed(24), listed(23)]).map((entry) => ({ ...entry, file: entry.file.replace('new', 'old') })) }
    expect(matchChapters(here, { title: 'A', chapters }, { anchor: { key: '24', url: chapterTyped(chapters, 25)!.url } }).same.get('25')?.number).toBe(26)
  })
})

describe('what is said before a work moves', () => {
  const nothing: MoveFacts = { begun: true, read: 0, bookmarks: 0, saved: 0, gone: [], goneRead: 0, goneBookmarks: 0, locked: [], more: [], next: null, hole: null }
  const say = (facts: Partial<MoveFacts>, more: Partial<MoveWords> = {}): Record<string, string> =>
    Object.fromEntries(moveLines({ facts: { ...nothing, ...facts }, ...more }).map(({ id, text }) => [id, text]))

  it('what goes along, and what is more there', () => {
    expect(say({ read: 117, bookmarks: 2, saved: 1, more: range(121, 180).map((n) => listed(n)) }, { looks: true })).toEqual({
      along: 'Your reading progress, 117 read chapters, 2 bookmarks, 1 saved chapter, covers and volumes',
      more: '60 chapters: 121–180'
    })
    expect(say({}).along).toBe('Your reading progress')
    // A long row of names says less than how many there are.
    expect(say({ more: range(1, 9).map((n) => listed(null, `Magazine version ${n}`)) }).more).toBe('9 chapters')
    // Nobody has begun it: there is no place.
    expect(say({ begun: false }, { looks: true }).along).toBe('Covers and volumes')
    expect(say({ begun: false })).toEqual({})
  })
  it('what is not there, and that it is not lost', () => {
    expect(say({ gone: [chapter(10.5), chapter(12)], goneRead: 2, goneBookmarks: 1 }).gone).toBe('10.5 and 12. 2 read chapters and 1 bookmark are kept.')
    expect(say({ gone: [chapter(12)], goneBookmarks: 1 }).gone).toBe('12. 1 bookmark is kept.')
    expect(say({ goneBookmarks: 1 }).gone).toBe('1 bookmark is kept.')
    // Nobody opened them: there is nothing to keep.
    expect(say({ gone: [chapter(12), chapter(14)] }).gone).toBe('12 and 14')
    expect(say({ locked: range(18, 20).map((n) => chapter(n)) }).locked).toBe('18–20')
  })
  it('what else is good to know', () => {
    expect(say({}, { twin: 'chapter 130', goesOn: 'chapter 130', language: 'English', waiting: 3 })).toEqual({
      along: 'Your reading progress', twin: 'You read it there up to chapter 130. The two series become one, starting at chapter 130.', language: 'English', waiting: '3 waiting chapters come from there'
    })
    expect(say({}, { twin: null }).twin).toBe('It is in your library from there. The two series become one.')
  })
})

describe('the pages on the way back', () => {
  const move = { from: 'https://old.test/w/', to: { sourceId: 'custom:new.test' as const, url: 'https://new.test/w/' } }
  const urls = new Map([['https://old.test/w/3/', 'https://new.test/w/c3/']])
  it('lead to the other site', () => {
    expect(routeAfterMove({ name: 'source-manga', sourceId: 'hazelwood', url: move.from }, move, urls)).toEqual({ name: 'source-manga', ...move.to })
    expect(routeAfterMove({ name: 'source-reader', sourceId: 'hazelwood', mangaUrl: move.from, chapterUrl: 'https://old.test/w/3/', page: 4 }, move, urls)).toEqual({ name: 'source-reader', sourceId: move.to.sourceId, mangaUrl: move.to.url, chapterUrl: 'https://new.test/w/c3/', page: 4 })
    // A chapter that is not there: the page of the work.
    expect(routeAfterMove({ name: 'source-reader', sourceId: 'hazelwood', mangaUrl: move.from, chapterUrl: 'https://old.test/w/9/', page: 4 }, move, urls)).toEqual({ name: 'source-manga', ...move.to })
    const shelf = { name: 'shelf' as const, seriesId: 'twin' }
    expect(routeAfterMove(shelf, { ...move, twin: 'twin', id: 'road' }, urls)).toEqual({ name: 'shelf', seriesId: 'road' })
    expect(routeAfterMove(shelf, move, urls)).toBe(shelf)
  })
})

describe('a title that holds several names', () => {
  it('is known by each of them', () => {
    expect(namesInTitle('One Punch Man, onepunchman')).toEqual(['One Punch Man, onepunchman', 'One Punch Man', 'onepunchman'])
    expect(namesInTitle('Kaijuu 8-gou | Kaiju No. 8')).toEqual(['Kaijuu 8-gou | Kaiju No. 8', 'Kaijuu 8-gou', 'Kaiju No. 8'])
    // Nothing is taken out of a name that only has a comma in it.
    expect(namesInTitle('No, I am not')).toEqual(['No, I am not'])
  })
})

describe('chapters for the download queue', () => {
  it('carry what their folder is named by', () => {
    const work = { sourceId: 'hazelwood' as const, url: 'https://old.test/w/', title: 'Road', chapters: [listed(3), listed(null, 'Extra'), listed(2), listed(1)] }
    const [extra, third] = downloadRequests(work, [work.chapters[1], work.chapters[0]], true)
    expect(extra).toEqual({ sourceId: 'hazelwood', seriesTitle: 'Road', chapterTitle: 'Extra', chapterUrl: 'https://new.test/Extra', number: null, maxRealNumber: 3, workUrl: work.url, joins: true, after: 2 })
    expect(third).toEqual({ sourceId: 'hazelwood', seriesTitle: 'Road', chapterTitle: 'Chapter 3', chapterUrl: 'https://new.test/Chapter 3', number: 3, maxRealNumber: 3, workUrl: work.url, joins: true })
    expect(downloadRequests({ ...work, kind: 'novel' }, [work.chapters[0]])[0]).toMatchObject({ novel: true })
  })
})

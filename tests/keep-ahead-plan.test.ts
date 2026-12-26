/** Which chapters are to be here before anybody asks for them: worked out from the library alone. */
import { describe, expect, it } from 'vitest'
import { aheadPlan, aheadWords, KEEP_AHEAD, type AheadState, type AheadWork } from '../src/shared/keep-ahead'
import { emptyLibrary, type Chapter, type Library, type Progress, type Series } from '../src/shared/types'

const DAY = 24 * 60 * 60_000
const NOW = Date.parse('2026-12-24T19:00:00Z')
const SINCE = NOW - 30 * DAY

const chaptersOf = (slug: string, count: number, more: Partial<Chapter> = {}): Chapter[] => Array.from({ length: count }, (_, index) => (
  { key: String(index + 1), number: index + 1, label: `Chapter ${index + 1}`, file: `https://site.test/${slug}/${index + 1}`, variants: [], pageCount: 20, ...more }))
const work = (slug: string, count = 10, web: Partial<NonNullable<Series['web']>> = {}, chapters = chaptersOf(slug, count)): Series => ({
  id: slug, title: slug, rootPath: `https://site.test/${slug}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: 1,
  web: { sourceId: 'inkwell', url: `https://site.test/${slug}`, thumbnail: null, shelved: true, checkedAt: 1, ...web }
})
interface Reading { place?: Partial<Progress>; read?: string[] }
const library = (works: [Series, Reading?][], more: Partial<Library> = {}): Library => ({
  ...emptyLibrary(), series: works.map(([series]) => series),
  progress: Object.fromEntries(works.flatMap(([{ id }, reading]) => (reading?.place ? [[id, { chapterKey: '1', page: 1, variant: null, updatedAt: NOW - 1000, ...reading.place }]] : []))),
  read: Object.fromEntries(works.flatMap(([{ id }, reading]) => (reading?.read ? [[id, reading.read]] : []))), ...more
})
const plan = (lib: Library, count = KEEP_AHEAD, now = NOW): AheadWork[] => aheadPlan(lib, { count, since: SINCE, now })
/** "alpha: (3) 4 5 6": the chapter that is open in brackets. */
const said = (works: AheadWork[]): string[] => works.map(({ url, chapters }) => `${url.split('/').pop()}: ${chapters.map((chapter) => { const name = chapter.url.split('/').pop(); return chapter.from ? `(${name})` : name }).join(' ')}`)

describe('the chapters kept ahead', () => {
  it('are the three after the one that is open, and the rest of that one', () => {
    const [only] = plan(library([[work('alpha'), { place: { chapterKey: '3', page: 7 }, read: ['1', '2'] }]]))
    expect(said([only])).toEqual(['alpha: (3) 4 5 6'])
    expect(only).toMatchObject({ sourceId: 'inkwell', url: 'https://site.test/alpha' })
    expect(only.chapters[0]).toEqual({ url: 'https://site.test/alpha/3', from: 7 })
  })

  it('are the three after the one that was finished', () => {
    expect(said(plan(library([[work('alpha'), { place: { chapterKey: '3', page: 20 }, read: ['1', '2', '3'] }]])))).toEqual(['alpha: 4 5 6'])
  })

  it('end where the work ends, and at its last chapter there are none', () => {
    expect(said(plan(library([[work('alpha', 5), { place: { chapterKey: '4', page: 2 }, read: ['3'] }]])))).toEqual(['alpha: (4) 5'])
    expect(plan(library([[work('alpha', 5), { place: { chapterKey: '5', page: 20 }, read: ['5'] }]]))).toEqual([])
  })

  it('hold a new chapter of a work that was read to its end', () => {
    expect(said(plan(library([[work('alpha', 6), { place: { chapterKey: '5', page: 20, updatedAt: NOW - 7 * DAY }, read: ['4', '5'] }]])))).toEqual(['alpha: 6'])
  })

  it('go by the order of the library, which has no locked ones', () => {
    const chapters = chaptersOf('alpha', 8).filter(({ key }) => key !== '4')
    expect(said(plan(library([[work('alpha', 8, {}, chapters), { place: { chapterKey: '3' }, read: ['2'] }]])))).toEqual(['alpha: (3) 5 6 7'])
  })

  it('are as many as were asked for, and none when that is nothing', () => {
    const lib = library([[work('alpha'), { place: { chapterKey: '3' }, read: ['2'] }]])
    expect(said(plan(lib, 1))).toEqual(['alpha: (3) 4'])
    expect(plan(lib, 0)).toEqual([])
  })

  it('of a novel say that they are text', () => {
    const [novel] = plan(library([[work('alpha', 9, {}, chaptersOf('alpha', 9, { kind: 'text' })), { place: { chapterKey: '3', page: 4 }, read: ['2'] }]]))
    expect(novel.chapters.map(({ text }) => text)).toEqual([true, true, true, true])
  })
})

describe('a work that somebody only looks into', () => {
  const tried = (place: Partial<Progress>, read?: string[]): string[] => said(plan(library([[work('alpha', 10, { shelved: false }), { place, read }]])))
  it('has none until half of a chapter was read', () => {
    expect(tried({ page: 9 })).toEqual([])
    expect(tried({ page: 10 })).toEqual(['alpha: (1) 2'])
    expect(tried({ page: 2, share: 0.4 })).toEqual([])
  })
  it('never has more of them than were read', () => {
    expect(tried({ chapterKey: '1', page: 20 }, ['1'])).toEqual(['alpha: 2 3'])
    expect(tried({ chapterKey: '2', page: 1 }, ['1'])).toEqual(['alpha: (2) 3 4'])
    expect(tried({ chapterKey: '3', page: 1 }, ['1', '2'])).toEqual(['alpha: (3) 4 5 6'])
  })
  it('has them all from half of its first chapter on when it is on the shelf or followed, and before that the rest of the open one', () => {
    for (const shelved of [true, false]) {
      const at = (page: number): string[] => {
        const lib = library([[work('alpha', 10, { shelved }), { place: { page } }]])
        if (!shelved) lib.followed = [{ sourceId: 'inkwell', url: 'https://site.test/alpha', title: 'alpha', thumbnail: null, followedAt: 1 }]
        return said(plan(lib))
      }
      expect(at(1)).toEqual(['alpha: (1)'])
      expect(at(10)).toEqual(['alpha: (1) 2 3 4'])
    }
  })
  it('or only opens an old chapter of once more has the rest of that one, and the next ones when half of it was read again', () => {
    const all = Array.from({ length: 9 }, (_, n) => String(n + 1))
    const again = (page: number): string[] => said(plan(library([[work('alpha'), { place: { chapterKey: '3', page }, read: all }]])))
    expect(again(2)).toEqual(['alpha: (3)'])
    expect(again(11)).toEqual(['alpha: (3) 4 5 6'])
  })
  it('or jumps far ahead in is not read on there either before half of that chapter was read', () => {
    const jumped = (page: number): string[] => said(plan(library([[work('alpha', 40), { place: { chapterKey: '30', page }, read: ['1', '2', '3'] }]])))
    expect(jumped(5)).toEqual(['alpha: (30)'])
    expect(jumped(10)).toEqual(['alpha: (30) 31 32 33'])
  })
  it('has none while nobody knows how long its chapter is', () => {
    const chapters = chaptersOf('alpha', 5).map(({ pageCount: _count, ...chapter }) => chapter)
    expect(plan(library([[work('alpha', 5, { shelved: false }, chapters), { place: { page: 19 } }]]))).toEqual([])
  })
})

describe('the works', () => {
  const at = (days: number, read = ['1']): Reading => ({ place: { chapterKey: '2', page: 1, updatedAt: NOW - days * DAY }, read })
  it('come in the order they were read, the last one first', () => {
    const lib = library([[work('alpha'), at(9)], [work('bravo'), at(1)], [work('charlie'), at(4)]])
    expect(said(plan(lib))).toEqual(['bravo: (2) 3 4 5', 'charlie: (2) 3 4 5', 'alpha: (2) 3 4 5'])
  })
  it('are none that were never opened, lie on the disk, were taken off Home or were not read for five weeks', () => {
    const folder: Series = { ...work('folder'), web: undefined, rootPath: 'F:\\Manga\\folder' }
    const off = work('off', 10, { shelved: false, offHomeAt: NOW })
    const lib = library([[work('unread')], [folder, at(1)], [off, at(1)], [work('month'), at(29)], [work('old'), at(36)]])
    expect(said(aheadPlan(lib, { count: 3, since: 0, now: NOW }))).toEqual(['month: (2) 3 4 5'])
  })
  it('are only those that were read since this version came', () => {
    const lib = library([[work('alpha'), at(9)], [work('bravo'), at(1)]])
    expect(said(aheadPlan(lib, { count: 3, since: NOW - 2 * DAY, now: NOW }))).toEqual(['bravo: (2) 3 4 5'])
  })
  it('are ten at most', () => {
    const many = Array.from({ length: 14 }, (_, index): [Series, Reading] => [work(`w${index}`), at(index)])
    expect(said(plan(library(many)))).toHaveLength(10)
  })
  it('whose place is in a chapter that is gone go on after it', () => {
    const chapters = chaptersOf('alpha', 9)
    const [gone] = chapters.splice(4, 1)
    const lib = library([[{ ...work('alpha', 9, {}, chapters), away: [gone] }, { place: { chapterKey: '5' }, read: ['1'] }]])
    expect(said(plan(lib))).toEqual(['alpha: 6 7 8'])
  })
  it('that have a place nobody knows any more are left alone', () => {
    expect(plan(library([[work('alpha'), { place: { chapterKey: 'special-x' } }]]))).toEqual([])
  })
})

describe('what Settings says', () => {
  it.each<[string, AheadState]>([
    ['None yet', { ready: [], bytes: 0 }],
    ['1 chapter ready · 20 MB', { ready: ['a'], bytes: 20e6 }],
    // Of a novel only the text is here.
    ['3 chapters ready', { ready: ['a', 'b', 'c'], bytes: 0 }],
    ['2 chapters ready · 40 MB · paused on a metered connection', { ready: ['a', 'b'], bytes: 40e6, waits: 'metered' }],
    ['None yet · waiting for a connection', { ready: [], bytes: 0, waits: 'offline' }],
    ['1 chapter ready · 9 MB · the drive is nearly full', { ready: ['a'], bytes: 9e6, waits: 'room' }]
  ])('%s', (words, state) => expect(aheadWords(state, (bytes) => `${bytes / 1e6} MB`)).toBe(words))
})

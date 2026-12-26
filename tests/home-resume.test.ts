/** Which work stands in front on Home, and with which place. */
import { describe, expect, it } from 'vitest'
import { currentResume } from '../src/renderer/src/home/resume'
import { emptyLibrary, type Chapter, type Library, type Progress, type Series } from '../src/shared/types'

const chapter = (n: number): Chapter => ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}.cbz`, kind: 'zip', variants: [], pageCount: 6 })
const work = (id: string, numbers: number[], more: Partial<Series> = {}): Series => ({
  id, title: id, rootPath: `F:\\Manga\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: numbers.map(chapter), ...more
})
const at = (chapterKey: string, page: number, updatedAt: number): Progress => ({ chapterKey, page, variant: null, updatedAt })
const library = (series: Series[], progress: Library['progress'] = {}, read: Library['read'] = {}): Library => ({ ...emptyLibrary(), series, progress, read })
const front = (state: Library) => {
  const resume = currentResume(state)
  return resume && [resume.series.id, resume.chapter.key, resume.progress?.page ?? 'not started']
}

describe('the front of Home', () => {
  it('is the work that was read last', () => {
    expect(front(library([work('road', [1, 2, 3]), work('gate', [1, 2])], { road: at('2', 4, 50), gate: at('1', 2, 90) }))).toEqual(['gate', '1', 2])
  })
  it('stays that work when the chapter read last was deleted, and goes on with the next one', () => {
    const road = work('road', [1, 2, 3, 4, 6, 7], { away: [chapter(5)] })
    const newer = work('gate', [1, 2, 3], { addedAt: 99 })
    const state = library([road, newer], { road: at('5', 6, 90), gate: at('3', 4, 10) }, { road: ['1', '2', '3', '4', '5'] })
    expect(front(state)).toEqual(['road', '6', 6])
    expect(currentResume(state)?.volume.chapters.map(({ key }) => key)).toContain('6')
  })
  it('is the one read before it when nothing of a work is left', () => {
    expect(front(library([work('road', []), work('gate', [1, 2, 3], { addedAt: 99 }), work('moon', [1, 2])], { road: at('5', 6, 90), gate: at('3', 4, 10), moon: at('1', 3, 20) }))).toEqual(['moon', '1', 3])
  })
  it('never offers a work that has a place as a new one', () => {
    // Its chapter is not known any more at all: another version, or a list from a site.
    const state = library([work('road', [1, 2, 3]), work('gate', [1, 2], { addedAt: 99 })], { gate: at('gone', 4, 10) })
    expect(front(state)).toEqual(['gate', '1', 4])
  })
  it('is never a work that was taken off Home', () => {
    const web = { sourceId: 'hazelwood' as const, url: 'https://site.test/manga/a/', thumbnail: null, shelved: false, checkedAt: 1 }
    const works = (offHomeAt?: number) => library([work('seen', [1, 2], { web: { ...web, offHomeAt } }), work('road', [1, 2, 3])], { seen: at('2', 4, 90), road: at('1', 2, 10) })
    expect([front(works()), front(works(95)), front(works(80))]).toEqual([['seen', '2', 4], ['road', '1', 2], ['seen', '2', 4]])
  })
  it('is not a work that was read while the clock stood ahead, once another one was read', () => {
    const [now, year] = [Date.now(), 365 * 86_400_000]
    const works = [work('gate', [1, 2]), work('road', [1, 2, 3]), work('moon', [1])]
    const state = (progress: Library['progress']): Library => library(works, progress)
    expect(front(state({ gate: at('1', 2, now + 10 * year), road: at('3', 4, now - 5000), moon: at('1', 1, now - year) }))).toEqual(['road', '3', 4])
    // It is not lost: with nothing else to go on with, it is the one.
    expect(front(state({ gate: at('1', 2, now + 10 * year) }))).toEqual(['gate', '1', 2])
    // The clock stands wrong now, as with an empty battery: everything lies ahead, and keeps its order until something is read.
    const later = { gate: at('1', 2, now + 5 * year), road: at('3', 4, now + 7 * year), moon: at('1', 1, now + 6 * year) }
    expect(front(state(later))).toEqual(['road', '3', 4])
    expect(front(state({ ...later, moon: at('1', 1, now) }))).toEqual(['moon', '1', 1])
    // A clock that was put right by some minutes is no wrong clock.
    expect(front(state({ gate: at('1', 2, now + 9 * 60_000), road: at('3', 4, now) }))).toEqual(['gate', '1', 2])
  })
  it('is the newest work when nothing was read yet, and nothing without works', () => {
    expect(front(library([work('road', [1]), work('gate', [1, 2], { addedAt: 99 }), work('empty', [], { addedAt: 100 })]))).toEqual(['gate', '1', 'not started'])
    expect(currentResume(library([]))).toBeNull()
    expect(currentResume(library([work('empty', [])]))).toBeNull()
  })
})

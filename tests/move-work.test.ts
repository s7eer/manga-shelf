/** A work goes to another site: what belongs to it goes along, what is not there waits, and all of it can be taken back. */
import { describe, expect, it } from 'vitest'
import { normalizeLibrary, prepareLibraryForSave } from '../src/main/library-store'
import { movedLibrary, moveFacts, opensThere, planMove, samePage, sameThere, takeBackMove, targetOf, type WorkMove } from '../src/shared/move-work'
import { nextUp } from '../src/shared/next-up'
import type { SourceChapter, SourceMangaDetails } from '../src/shared/sources'
import { textHash } from '../src/shared/text-hash'
import { emptyLibrary, type Chapter, type Library, type Progress, type Series } from '../src/shared/types'
import { seriesVolumes } from '../src/shared/volumes'
import { atNewAddress, mergeWebChapters, webChapters, withoutReturned } from '../src/shared/web-series'

type Row = number | [title: string, number: number | null]
const OLD = 'https://old.test/manga/silver-road/'
const NEW = 'https://new.test/series/silver-road/'
const NOW = 5_000_000
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const urlOf = (site: 'old' | 'new', name: string | number): string => `https://${site}.test/c/${encodeURIComponent(name)}/`
const listed = (site: 'old' | 'new', rows: Row[]): SourceChapter[] => rows.map((row): SourceChapter => {
  const [title, number] = Array.isArray(row) ? row : [`Chapter ${row}`, row]
  return { url: urlOf(site, Array.isArray(row) ? title : row), title, number, dateText: null }
}).reverse()
const there = (rows: Row[], more: Partial<SourceMangaDetails> = {}): SourceMangaDetails => ({
  sourceId: 'custom:new.test', url: NEW, title: 'Silver Road', thumbnail: 'https://new.test/cover.jpg', latestChapter: null, description: null, author: null, artist: null,
  genres: [], status: 'ongoing', chapters: listed('new', rows), ...more
})
const work = (rows: Row[], more: Partial<Series> = {}): Series => ({
  id: 'road', title: 'Silver Road', rootPath: OLD, volumeMap: null, spreadOffset: true, readingDirection: 'ltr', chapters: webChapters(listed('old', rows)), addedAt: 100,
  web: { sourceId: 'hazelwood', url: OLD, thumbnail: 'https://old.test/cover.jpg', shelved: true, checkedAt: 5 }, ...more
})
const at = (chapterKey: string, page: number, more: Partial<Progress> = {}): Progress => ({ chapterKey, page, variant: null, updatedAt: 900, ...more })
const mark = (id: string, chapterKey: string, page: number) => ({ id, chapterKey, page, variant: null, createdAt: 1 })
const library = (series: Series[], more: Partial<Library> = {}): Library => ({ ...emptyLibrary(), series, ...more })
const pages = (series: Series, count: number, keys?: string[]): Series => ({ ...series, chapters: series.chapters.map((chapter) => (!keys || keys.includes(chapter.key) ? { ...chapter, pageCount: count } : chapter)) })
const go = (lib: Library, to: SourceMangaDetails, more: Partial<WorkMove> = {}): Library => movedLibrary(lib, { from: OLD, to, ...more }, NOW)
const only = (lib: Library): Series => { expect(lib.series).toHaveLength(1); return lib.series[0] }
const chapterOf = (series: Series, key: string): Chapter | undefined => series.chapters.find((chapter) => chapter.key === key)
const next = (lib: Library) => { const series = lib.series[0]; const up = nextUp(series, lib.progress[series.id], new Set(lib.read[series.id])); return up && [up.step, up.chapter.key, up.page] }

describe('a work goes to another site', () => {
  const before = library([pages(work(range(1, 120), {
    volumeMap: [8, 9], volumeMapSource: 'manual', customCovers: { 1: 'a.webp' }, view: { mode: 'single' }, newChapters: ['120'], chaptersAt: 50, aliases: ['Road'], anilist: { id: 7 } as Series['anilist']
  }), 20)], { progress: { road: at('118', 9) }, read: { road: range(1, 117).map(String) }, bookmarks: { road: [mark('b', '30', 4)] } })
  const after = go(before, there(range(1, 180)))
  const series = only(after)

  it('and is the same work there: its chapters keep their keys and get their new addresses', () => {
    expect(series.id).toBe('road')
    expect(series.chapters).toHaveLength(180)
    expect(series.chapters.map((chapter) => chapter.key)).toEqual(range(1, 180).map(String))
    expect(chapterOf(series, '118')?.file).toBe(urlOf('new', 118))
    expect(series).toMatchObject({ rootPath: NEW, web: { sourceId: 'custom:new.test', url: NEW, thumbnail: 'https://new.test/cover.jpg', shelved: true, checkedAt: NOW, before: { sourceId: 'hazelwood', url: OLD, at: NOW } } })
  })
  it('place, marks, bookmarks, volumes, covers, view and AniList go along', () => {
    expect(after.progress.road).toEqual(at('118', 9))
    expect(after.read.road).toEqual(before.read.road)
    expect(after.bookmarks.road).toEqual(before.bookmarks.road)
    expect(series).toMatchObject({ title: 'Silver Road', volumeMap: [8, 9], volumeMapSource: 'manual', customCovers: { 1: 'a.webp' }, view: { mode: 'single' }, spreadOffset: true, readingDirection: 'ltr', anilist: { id: 7 }, addedAt: 100 })
    expect(next(after)).toEqual(['resume', '118', 9])
  })
  it('what was counted in the pages of the old site is not known of the new ones', () => {
    expect(series.chapters.every((chapter) => chapter.pageCount === undefined)).toBe(true)
    expect(chapterOf(only(go(before, there(range(1, 180)), { pages: { [urlOf('new', 118)]: 22 } })), '118')?.pageCount).toBe(22)
  })
  it('one that only its folders spoke of has a whole list from then on', () => {
    const found = work([1, 2])
    expect(only(go(library([{ ...found, web: { ...found.web!, partial: true } }]), there(range(1, 9)))).web).not.toHaveProperty('partial')
  })
  it('nothing is called new because of it, and what was new stays so', () => {
    expect(series.newChapters).toEqual(['120'])
    expect(series.chaptersAt).toBe(50)
  })
  it('is found under its name there as well', () => {
    expect(only(go(before, there(range(1, 5), { title: 'طريق الفضة' }))).aliases).toEqual(['Road', 'طريق الفضة'])
    expect(series.aliases).toEqual(['Road'])
  })
  it('the file can be saved and read, and older versions find nothing odd in it', () => {
    const saved = normalizeLibrary(JSON.parse(JSON.stringify(prepareLibraryForSave(after))))
    expect(saved.series[0].web).toEqual(series.web)
    expect(saved.series[0].chapters.map(({ key, file }) => [key, file])).toEqual(series.chapters.map(({ key, file }) => [key, file]))
  })
  it('a work that was taken off Home is there again, and one that is not shelved stays so', () => {
    const read = library([work([1, 2], { web: { ...work([]).web!, shelved: false, offHomeAt: 950 } })], { progress: { road: at('1', 2) } })
    expect(only(go(read, there([1, 2]))).web).toMatchObject({ shelved: false })
    expect(only(go(read, there([1, 2]))).web).not.toHaveProperty('offHomeAt')
  })
  it('only to the same kind of work, and only when there is one', () => {
    expect(go(before, there(range(1, 5), { kind: 'novel' }))).toBe(before)
    expect(movedLibrary(before, { from: 'https://old.test/else/', to: there([1]) }, NOW)).toBe(before)
    expect(movedLibrary(before, { from: OLD, to: there([1], { url: OLD }) }, NOW)).toBe(before)
    // A site that sells all of its chapters has nothing to read on with.
    const { chapters } = there([1, 2])
    expect(go(before, there([], { chapters: chapters.map((chapter) => ({ ...chapter, locked: true as const })) }))).toBe(before)
  })
})

describe('the page in a chapter that is cut otherwise', () => {
  it('is the same where both have as many, and a little earlier where a page or two differ', () => {
    expect(samePage({ page: 9 }, 20, 20)).toEqual({ page: 9 })
    expect(samePage({ page: 9 }, 20, 22)).toEqual({ page: 9 })
    // The old one may have begun with a page of its translators: nobody misses a page.
    expect(samePage({ page: 9 }, 20, 18)).toEqual({ page: 7 })
    expect(samePage({ page: 1 }, 20, 18)).toEqual({ page: 1 })
  })
  it('is as far into it where a strip is cut into other pieces', () => {
    expect(samePage({ page: 31, share: 0 }, 60, 6)).toEqual({ page: 4, share: 0 })
    const { page, share } = samePage({ page: 2, share: 0.5 }, 4, 40)
    expect([page, share]).toEqual([16, 0])
  })
  it('stays at the end, and is left alone where nobody counted', () => {
    expect(samePage({ page: 20 }, 20, 47)).toEqual({ page: 47 })
    expect(samePage({ page: 9 }, undefined, 20)).toEqual({ page: 9 })
    expect(samePage({ page: 30 }, undefined, 20)).toEqual({ page: 20 })
    expect(samePage({ page: 30 }, 40, undefined)).toEqual({ page: 30 })
  })
  it('counts for the place and for every bookmark', () => {
    const before = library([pages(work(range(1, 5)), 60)], { progress: { road: at('3', 31, { share: 0 }) }, bookmarks: { road: [mark('a', '2', 45), mark('b', '4', 60)] } })
    const after = go(before, there(range(1, 5)), { pages: { [urlOf('new', 3)]: 6, [urlOf('new', 2)]: 6 } })
    expect(after.progress.road).toEqual(at('3', 4, { share: 0 }))
    // The pages of chapter 4 were not asked for.
    expect(after.bookmarks.road.map(({ id, page }) => [id, page])).toEqual([['a', 5], ['b', 60]])
  })
})

describe('the other place somebody has read at', () => {
  const beside = (chapterKey: string, page: number, more: { share?: number } = {}) => ({ chapterKey, page, variant: null, ...more })

  it('goes along like the first one: into the right page, and into the right piece of a chapter', () => {
    const before = library([pages(work(range(1, 30)), 60)], { progress: { road: at('3', 31, { share: 0, glance: true, other: beside('21', 31, { share: 0 }) }) } })
    const same = go(before, there(range(1, 30)), { pages: { [urlOf('new', 3)]: 6, [urlOf('new', 21)]: 6 } })
    expect(same.progress.road).toEqual(at('3', 4, { share: 0, glance: true, other: beside('21', 4, { share: 0 }) }))
    const cut = go(before, there([...range(1, 20), 21.1, 21.2, ...range(22, 30)]), { pages: { [urlOf('new', 21.2)]: 30 } })
    expect(cut.progress.road.other).toEqual(beside('21.2', 1, { share: 0 }))
  })
  it('waits with its chapter where the other site does not have it', () => {
    const after = go(library([work(range(1, 20))], { progress: { road: at('3', 2, { other: beside('19', 5) }) } }), there(range(1, 15)))
    expect(only(after).away?.map((chapter) => chapter.key)).toEqual(['19'])
    expect(after.progress.road.other).toEqual(beside('19', 5))
  })
  it('is kept when two works become one: what lies furthest on is where somebody really is', () => {
    const twin: Series = { ...work([]), id: 'twin', chapters: webChapters(listed('new', range(1, 50))), web: { sourceId: 'custom:new.test', url: NEW, thumbnail: null, shelved: true, checkedAt: 6 } }
    const both = (road: Progress, other: Progress): Progress => go(library([work(range(1, 50)), twin], { progress: { road, twin: other } }), there(range(1, 50))).progress.road
    expect(both(at('5', 2, { other: beside('44', 6) }), at('20', 3, { updatedAt: 1000 }))).toEqual(at('20', 3, { updatedAt: 1000, other: beside('44', 6) }))
    expect(both(at('5', 2), at('20', 3, { other: beside('41', 1) }))).toEqual(at('20', 3, { other: beside('41', 1) }))
    // One that lies behind belongs to its own place, and a chapter that was only opened gives way.
    expect(both(at('30', 2, { other: beside('7', 6) }), at('20', 3))).toEqual(at('30', 2, { other: beside('7', 6) }))
    expect(both(at('5', 2), at('40', 1, { glance: true }))).toEqual(at('5', 2))
  })
  it('is where it was once the move is taken back', () => {
    const before = library([pages(work(range(1, 30)), 60)], { progress: { road: at('3', 31, { other: beside('21', 31) }) } })
    const move: WorkMove = { from: OLD, to: there(range(1, 40)), pages: { [urlOf('new', 21)]: 6, [urlOf('new', 3)]: 6 } }
    const after = movedLibrary(before, move, NOW)
    expect(takeBackMove(after, before, after, move)).toEqual(before)
    const since = (place: Progress): Progress => takeBackMove({ ...after, progress: { road: place } }, before, after, move).progress.road
    expect(since(at('4', 1, { other: after.progress.road.other }))).toEqual(at('4', 1, { other: beside('21', 31) }))
    expect(since(at('4', 1, { other: beside('9', 2) }))).toEqual(at('4', 1, { other: beside('9', 2) }))
    // One in a chapter that only the other site has leads nowhere here.
    expect(since(at('4', 1, { other: beside('38', 2) }))).toEqual(at('4', 1))
  })
})

describe('what the other site does not have', () => {
  const before = library([work([...range(1, 10), 10.5, ...range(11, 20)])], { progress: { road: at('10.5', 3) }, read: { road: [...range(1, 10).map(String), '10.5', '12'] }, bookmarks: { road: [mark('b', '10.5', 2)] } })
  const after = go(before, there([...range(1, 11), ...range(13, 15)]))

  it('waits, with its marks and the place, and reading goes on after it', () => {
    const series = only(after)
    // Nobody was in 16 to 20: nothing of them has to wait.
    expect(series.away?.map((chapter) => chapter.key)).toEqual(['10.5', '12'])
    expect(after.progress.road).toEqual(at('10.5', 3))
    expect(after.read.road).toContain('12')
    expect(after.bookmarks.road).toHaveLength(1)
    expect(next(after)).toEqual(['next', '11', 1])
  })
  it('is there again, as if nothing had been, when the site brings it', () => {
    const series = only(after)
    const { chapters } = mergeWebChapters(series.chapters, listed('new', [...range(1, 10), 10.5, 11, 13, 14, 15]))
    // It was not read to its end.
    const later = { ...after, series: [withoutReturned({ ...series, chapters })], read: { road: after.read.road.filter((key) => key !== '10.5') } }
    expect(later.series[0].away?.map((chapter) => chapter.key)).toEqual(['12'])
    expect(next(later)).toEqual(['resume', '10.5', 3])
  })
  it('is known by its number when the other site counts otherwise, and nobody else gets its key', () => {
    // Their chapter 1 is the prologue. Our 12 is their 13, which they do not have yet.
    const shifted = go(before, there(range(1, 12)), { anchor: { key: '5', url: urlOf('new', 6) } })
    const series = only(shifted)
    expect(series.away?.map(({ key, number }) => [key, number])).toEqual([['10.5', 11.5], ['12', 13]])
    const come = (rows: Row[]) => mergeWebChapters(series.chapters, listed('new', rows), { waiting: series.away })
    const { chapters, added } = come([...range(1, 11), 11.5, 12, 13, 14])
    expect(chapters.map(({ key, number }) => [number, key]).slice(-5)).toEqual([[11, '10'], [11.5, '10.5'], [12, '11'], [13, '12'], [14, '14']])
    expect(withoutReturned({ ...series, chapters }).away).toBeUndefined()
    expect(added).toEqual(['12', '14'])
    // The key of one that still waits is not free: whoever read our 12 has not read another chapter.
    const other = mergeWebChapters(series.chapters, listed('new', [...range(1, 12), ['Extra', 12.5], ['Twelve', 112]]), { waiting: [{ ...series.away![1], key: '112', number: 113 }] })
    expect(other.chapters.map((chapter) => chapter.key).slice(-2)).toEqual(['12.5', '112~2'])
  })
  it('a place behind the end of the list waits for the chapters to come', () => {
    const far = library([work(range(1, 180))], { progress: { road: at('180', 9) }, read: { road: range(1, 180).map(String) } })
    const short = go(far, there(range(1, 150)))
    expect(next(short)).toEqual(['done', '150', 1])
    const { chapters } = mergeWebChapters(short.series[0].chapters, listed('new', range(1, 181)))
    expect(next({ ...short, series: [withoutReturned({ ...short.series[0], chapters })] })).toEqual(['next', '181', 1])
  })
  it('is told before anything happens', () => {
    const plan = planMove(before, { from: OLD, to: there([...range(1, 11), ...range(13, 17)]) }, NOW)!
    const facts = moveFacts(before, plan)
    expect(facts.gone.map((chapter) => chapter.label)).toEqual(['Chapter 10.5', 'Chapter 12', 'Chapter 18', 'Chapter 19', 'Chapter 20'])
    expect(facts).toMatchObject({ read: 10, goneRead: 2, bookmarks: 0, goneBookmarks: 1, saved: 0 })
    expect(facts.next).toMatchObject({ step: 'next', chapter: { key: '11' } })
    expect(moveFacts(before, planMove(before, { from: OLD, to: there(range(1, 25)) }, NOW)!).more.map((chapter) => chapter.number)).toEqual([21, 22, 23, 24, 25])
    // Where the lists count too differently, a bookmark before the chapter that was shown has no place there.
    const marked = library([work(range(1, 20))], { progress: { road: at('15', 2) }, bookmarks: { road: [mark('b', '3', 2), mark('c', '16', 2)] } })
    const far = planMove(marked, { from: OLD, to: there(range(1, 60)), anchor: { key: '15', url: urlOf('new', 40) } }, NOW)!
    expect(moveFacts(marked, far)).toMatchObject({ bookmarks: 1, goneBookmarks: 1, gone: [] })
    const fresh = library([work(range(1, 20))])
    expect([facts.begun, moveFacts(fresh, planMove(fresh, { from: OLD, to: there(range(1, 25)) }, NOW)!).begun]).toEqual([true, false])
  })
  it('a page of a saved chapter is compared with the one there, although the saved one stays', () => {
    const saved = work(range(1, 5))
    saved.chapters[2] = { ...saved.chapters[2], absolutePath: 'F:\\Road\\Chapter 3', pageCount: 20 }
    const plan = planMove(library([saved], { progress: { road: at('3', 9) } }), { from: OLD, to: there(range(1, 5)) }, NOW)!
    expect(targetOf(plan, at('3', 9))).toBeNull()
    const target = sameThere(plan, at('3', 9))!
    expect([target.key, target.chapter.number, target.at(21), target.at(undefined)]).toEqual(['3', 3, { page: 9 }, { page: 9 }])
    expect(targetOf(plan, at('4', 9))?.chapter.number).toBe(4)
  })
  it('a hole in the story between the place and the next chapter there is named', () => {
    // Lookism: one site has 1 to 622, the other one begins with 596.
    const reading = library([work(range(1, 622))], { progress: { road: at('436', 3) }, read: { road: range(1, 435).map(String) } })
    const facts = (lib: Library, rows: Row[]) => moveFacts(lib, planMove(lib, { from: OLD, to: there(rows) }, NOW)!)
    expect(facts(reading, range(596, 639))).toMatchObject({ next: { step: 'next', chapter: { key: '596' } }, hole: { from: 436, to: 595 } })
    expect(facts(reading, range(1, 639)).hole).toBeNull()
    // Only the chapter of the place is missing: that is said beside its page.
    expect(facts(reading, [...range(1, 435), ...range(437, 639)]).hole).toBeNull()
    const finished = library([work(range(1, 82))], { progress: { road: at('82', 9) }, read: { road: range(1, 82).map(String) } })
    expect(facts(finished, [...range(1, 82), 84]).hole).toEqual({ from: 83, to: 83 })
    expect(facts(finished, [...range(1, 82), 82.5, 83]).hole).toBeNull()
    expect(facts(finished, range(1, 82)).hole).toBeNull()
  })
  it('what its site keeps locked is told apart, and is no news on the day it opens', () => {
    const locked = there(range(1, 20))
    const to = { ...locked, chapters: locked.chapters.map((chapter) => (chapter.number! > 18 ? { ...chapter, locked: true as const } : chapter)) }
    const done = library([work(range(1, 20))], { progress: { road: at('20', 5) }, read: { road: range(1, 20).map(String) } })
    expect(moveFacts(done, planMove(done, { from: OLD, to }, NOW)!).locked.map((chapter) => chapter.key)).toEqual(['19', '20'])
    const moved = go(done, to)
    expect(moved.series[0].chapters).toHaveLength(18)
    expect(moved.series[0].away?.map((chapter) => chapter.key)).toEqual(['19', '20'])
  })
})

describe('a chapter that did not open here', () => {
  const reading = library([work(range(1, 30))], { progress: { road: at('24', 4) }, read: { road: range(1, 23).map(String) } })
  const opens = (rows: Row[], wanted: string, page = 1, more: Partial<WorkMove> = {}) => {
    const plan = planMove(reading, { from: OLD, to: there(rows), ...more }, NOW)!
    const found = opensThere(plan, { chapterKey: wanted, page }, more.pages)
    return found && [found.chapter.label, found.page, found.same]
  }
  it('opens there, at the page that was wanted', () => {
    expect(opens(range(1, 45), '25')).toEqual(['Chapter 25', 1, true])
    expect(opens(range(1, 45), '24', 4)).toEqual(['Chapter 24', 4, true])
    // Their first chapter is the prologue.
    expect(opens(range(1, 45), '25', 1, { anchor: { key: '24', url: urlOf('new', 25) } })).toEqual(['Chapter 26', 1, true])
  })
  it('or the next one after it that is there', () => {
    expect(opens([...range(1, 24), ...range(30, 45)], '25')).toEqual(['Chapter 30', 1, false])
    // Nothing after it is known here.
    expect(opens([...range(1, 28), 31, 32], '29')).toEqual(['Chapter 31', 1, false])
    expect(opens([...range(1, 28), 31, 32], '30')).toEqual(['Chapter 31', 1, false])
  })
  it('also one that is saved here, on a drive that is away', () => {
    const [series] = reading.series
    const saved = { ...reading, series: [{ ...series, chapters: series.chapters.map((chapter) => (chapter.key === '25' ? { ...chapter, absolutePath: 'E:\\Road\\Chapter 25' } : chapter)) }] }
    const found = opensThere(planMove(saved, { from: OLD, to: there(range(1, 45)) }, NOW)!, { chapterKey: '25', page: 3 })
    expect([found?.chapter.file, found?.page, found?.same]).toEqual([urlOf('new', 25), 3, true])
  })
  it('or nothing, where that site has not come so far', () => {
    expect(opens(range(1, 24), '25')).toBeNull()
  })
})

describe('a season that is a work of its own', () => {
  // Our chapters are its second season. The other site counts through, and has 78 chapters before it.
  const salt = (more: Partial<Series> = {}): Series => work(range(1, 30), { title: 'Tower of Salt S2', ...more })
  const through = there(range(1, 110), { title: 'Tower of Salt' })
  const before = library([salt()], { progress: { road: at('12', 3) }, read: { road: range(1, 11).map(String) } })
  const anchor = { key: '12', url: urlOf('new', 90) }
  const home: SourceMangaDetails = { ...there(range(1, 30)), sourceId: 'hazelwood', url: OLD, title: 'Tower of Salt S2', chapters: listed('old', range(1, 30)) }

  it('goes back without being asked again, chapter for chapter', () => {
    const after = go(before, through, { anchor })
    expect(planMove(before, { from: OLD, to: through }, NOW)!.match.unsure).toBe(true)
    expect(only(after).title).toBe('Tower of Salt S2')
    expect(only(after).web).toMatchObject({ title: 'Tower of Salt', before: { url: OLD, shown: { key: '12', url: urlOf('old', 12) } } })
    // Kept in the file.
    const file = normalizeLibrary(JSON.parse(JSON.stringify(prepareLibraryForSave(after))))
    const back = movedLibrary(file, { from: NEW, to: home }, NOW + 1)
    expect(only(back).chapters).toEqual(before.series[0].chapters)
    expect([back.progress.road, back.read.road]).toEqual([before.progress.road, before.read.road])
    expect(only(back).web?.title).toBeUndefined()
  })
  it('is not taken for its first chapters on a third site', () => {
    const after = go(before, through, { anchor })
    // It has the second season alone, as the first site had it: equal numbers are other chapters.
    const third = { ...there(range(1, 30)), url: 'https://third.test/w/', title: 'Tower of Salt Season 2', chapters: listed('old', range(1, 30)).map((chapter) => ({ ...chapter, url: chapter.url.replace('old', 'third') })) }
    expect(planMove(after, { from: NEW, to: third }, NOW)!.match.unsure).toBe(true)
    // It counts through as well: nobody has to be asked.
    const same = { ...through, url: 'https://third.test/w/', chapters: through.chapters.map((chapter) => ({ ...chapter, url: chapter.url.replace('new', 'third') })) }
    expect(planMove(after, { from: NEW, to: same }, NOW)!.match.same.get('12')?.number).toBe(90)
  })
  it('goes by what its site calls it, whatever its title is here', () => {
    const renamed = library([salt({ title: 'برج الملح' })], { progress: { road: at('12', 3) } })
    renamed.series[0].web!.title = 'Tower of Salt S2'
    expect(planMove(renamed, { from: OLD, to: through }, NOW)!.match.unsure).toBe(true)
  })
})

describe('a site that has another address now', () => {
  const at = (url: string): string => url.replace('old.test', 'old-now.test')
  it('takes its own works along, and is still the site a moved one came from', () => {
    const here = work([1, 2])
    expect(atNewAddress(here, 'hazelwood', at)).toMatchObject({ rootPath: at(OLD), web: { url: at(OLD) }, chapters: [{ file: at(urlOf('old', 1)) }, { file: at(urlOf('old', 2)) }] })
    const moved = only(go(library([here], { progress: { road: { chapterKey: '1', page: 1, variant: null, updatedAt: 1 } } }), there([1, 2, 3]), { anchor: { key: '1', url: urlOf('new', 2) } }))
    const { web, chapters, rootPath } = atNewAddress(moved, 'hazelwood', at)
    expect(web).toMatchObject({ url: NEW, before: { url: at(OLD), shown: { key: '1', url: at(urlOf('old', 1)) } } })
    expect([chapters, rootPath]).toEqual([moved.chapters, NEW])
    expect(atNewAddress(moved, 'custom:else.test', at)).toBe(moved)
  })
})

describe('volumes', () => {
  const sizes = (map: number[] | null, rows: Row[], more: Partial<Series> = {}, shown?: [string, number]) =>
    go(library([work(range(1, 20), { volumeMap: map, ...more })]), there(rows), shown ? { anchor: { key: shown[0], url: urlOf('new', shown[1]) } } : {}).series[0].volumeMap
  const inVolumes = (series: Series): string[] => seriesVolumes(series).map((volume) => volume.chapters.map((chapter) => chapter.key).join(' '))

  it('that somebody typed hold the same chapters when all numbers run higher or lower there', () => {
    expect(sizes([8, 6, 6], range(1, 25))).toEqual([8, 6, 6])
    // Their first chapter is the prologue, or ours was.
    expect(sizes([8, 6, 6], range(1, 25), {}, ['5', 6])).toEqual([9, 6, 6])
    expect(sizes([2, 6, 6], range(1, 25), {}, ['5', 2])).toEqual([0, 5, 6])
    const typed = library([work(range(1, 20), { volumeMap: [8, 6, 6], volumeMapSource: 'manual' })])
    const after = only(go(typed, there(range(1, 21)), { anchor: { key: '5', url: urlOf('new', 6) } }))
    expect(inVolumes(after).slice(1)).toEqual(inVolumes(typed.series[0]).slice(1))
  })
  it('that were found online go by the numbers of the book, whatever a site counts', () => {
    expect(sizes([8, 6, 6], range(1, 25), { volumeMapSource: 'site' }, ['5', 6])).toEqual([8, 6, 6])
    expect(sizes(null, range(1, 25), {}, ['5', 6])).toBeNull()
  })
})

describe('saved chapters', () => {
  const folder = (key: string): Partial<Chapter> => ({ absolutePath: `D:\\dl\\Silver Road\\Chapter ${key}`, kind: 'images', pageCount: 20, widePages: [4], variants: [{ name: 'upscaled', file: 'x', absolutePath: `D:\\up\\${key}` }] })
  const base = work([...range(1, 5), 5.5, 6])
  const series: Series = { ...base, chapters: base.chapters.map((chapter) => (['3', '5.5'].includes(chapter.key) ? { ...chapter, ...folder(chapter.key) } : chapter)) }
  const before = library([series], { progress: { road: at('3', 9) }, bookmarks: { road: [mark('b', '5.5', 2)] } })

  it('are the same files under the new address, page for page', () => {
    const after = go(before, there(range(1, 9)), { pages: { [urlOf('new', 3)]: 47 } })
    expect(chapterOf(only(after), '3')).toEqual({ key: '3', number: 3, label: 'Chapter 3', file: urlOf('new', 3), ...folder('3') })
    expect(after.progress.road).toEqual(at('3', 9))
  })
  it('stay in their place when the other site does not have them', () => {
    const after = go(before, there(range(1, 9)))
    expect(only(after).chapters.map((chapter) => chapter.key)).toEqual(['1', '2', '3', '4', '5', '5.5', '6', '7', '8', '9'])
    expect(chapterOf(only(after), '5.5')).toMatchObject({ file: urlOf('old', 5.5), ...folder('5.5') })
    // The drive is away at one start of the app, and the site is looked at: they are still there, for the day it is back.
    const { absolutePath: _away, ...without } = chapterOf(only(after), '5.5')!
    const listedAnew = mergeWebChapters(only(after).chapters.map((chapter) => (chapter.key === '5.5' ? without : chapter)), listed('new', range(1, 10)))
    expect(listedAnew.chapters.map((chapter) => chapter.key)).toEqual(['1', '2', '3', '4', '5', '5.5', '6', '7', '8', '9', '10'])
    // Back on the site that lists it, it is a chapter like the others.
    const home = movedLibrary(after, { from: NEW, to: { ...there([]), sourceId: 'hazelwood', url: OLD, chapters: listed('old', [...range(1, 5), 5.5, 6]) } }, NOW)
    expect(home.series[0].chapters).toEqual(series.chapters)
    expect(only(after).away).toBeUndefined()
    const facts = moveFacts(before, planMove(before, { from: OLD, to: there(range(1, 9)) }, NOW)!)
    expect(facts).toMatchObject({ saved: 2, bookmarks: 1, goneBookmarks: 0 })
    expect(facts.gone).toEqual([])
  })
  it('of a novel stay, also when a third site lists them and takes them down later', () => {
    const novel: Series = { ...work([]), chapters: webChapters(listed('old', [1, 2]), { novel: true }).map((chapter) => (chapter.number === 2 ? { ...chapter, kept: true as const } : chapter)), workKind: { kind: 'novel', from: 'site' } }
    const after = go(library([novel]), there([1, 2, 3], { kind: 'novel' }), { saved: [urlOf('old', 2)] })
    expect(mergeWebChapters(after.series[0].chapters, listed('new', [1, 3]), { novel: true }).chapters.map(({ file }) => file)).toEqual([1, 2, 3].map((number) => urlOf('new', number)))
  })
  it('of a novel are known by the list of what is saved, and no fresh list takes them away', () => {
    const novel: Series = { ...work([]), chapters: webChapters(listed('old', [1, 2, 2.5]), { novel: true }), workKind: { kind: 'novel', from: 'site' } }
    const before = library([novel])
    const after = go(before, there([1, 2, 3], { kind: 'novel' }), { saved: [urlOf('old', 2.5)] })
    const keysOf = (chapters: Chapter[]): unknown[] => chapters.map(({ key, kind }) => [key, kind])
    const all = [['1', 'text'], ['2', 'text'], ['2.5', 'text'], ['3', 'text']]
    expect(keysOf(only(after).chapters)).toEqual(all)
    const file = normalizeLibrary(JSON.parse(JSON.stringify(prepareLibraryForSave(after))))
    const later = mergeWebChapters(file.series[0].chapters, listed('new', [1, 2, 3, 4]), { novel: true })
    expect([keysOf(later.chapters), later.added]).toEqual([[...all, ['4', 'text']], ['4']])
    // Its old site has it in its list again.
    const home = movedLibrary(after, { from: NEW, to: { ...there([]), sourceId: 'hazelwood', url: OLD, kind: 'novel', chapters: listed('old', [1, 2, 2.5]) } }, NOW)
    expect(home.series[0].chapters).toEqual(novel.chapters)
  })
})

describe('a chapter that is in pieces there, or here', () => {
  it('counts as read in all its pieces, and the place goes into the right one', () => {
    const before = library([pages(work([20, 21, 22]), 40)], { progress: { road: at('21', 31) }, read: { road: ['20'] } })
    const to = there([20, 21.1, 21.2, 21.3, 21.4, 22])
    const after = go(before, to, { pages: { [urlOf('new', 21.4)]: 10 } })
    expect(after.progress.road).toEqual(at('21.4', 1))
    // What lies whole before the place was read.
    expect(after.read.road).toEqual(['20', '21.1', '21.2', '21.3'])
    expect(go({ ...before, read: { road: ['20', '21'] } }, to).read.road).toEqual(['20', '21', '21.1', '21.2', '21.3', '21.4'])
  })
  it('and pieces that are one chapter there are read when all of them are', () => {
    const before = library([pages(work([20, 21.1, 21.2, 22]), 10)], { progress: { road: at('21.2', 6) }, read: { road: ['20', '21.1'] } })
    const to = there([20, 21, 22])
    const after = go(before, to, { pages: { [urlOf('new', 21)]: 20 } })
    expect(after.progress.road).toEqual(at('21', 16))
    expect(after.read.road).toEqual(['20', '21.1'])
    expect(go({ ...before, read: { road: ['20', '21.1', '21.2'] } }, to).read.road).toContain('21')
  })
  it('one that has as many pages as the whole chapter there is no piece of it', () => {
    const before = library([pages(work([99, 100, 100.2, 101]), 40)], { progress: { road: at('100', 31) } })
    const to = there(range(90, 110))
    expect(go(before, to, { pages: { [urlOf('new', 100)]: 38 } }).progress.road.page).toBe(29)
    // Two halves of twenty pages each are one of forty.
    const halves = library([pages(work([99, 100, 100.2, 101]), 20)], { progress: { road: at('100', 11) } })
    expect(go(halves, to, { pages: { [urlOf('new', 100)]: 40 } }).progress.road.page).toBe(11)
  })
  it('the bookmarks go along', () => {
    const before = library([pages(work([20, 21, 22]), 40)], { bookmarks: { road: [mark('b', '21', 21), mark('c', '20', 3)] } })
    const after = go(before, there([20, 21.1, 21.2, 22]), { pages: { [urlOf('new', 21.2)]: 20 } })
    expect(after.bookmarks.road.map(({ id, chapterKey, page }) => [id, chapterKey, page])).toEqual([['b', '21.2', 1], ['c', '20', 3]])
  })
})

describe('sites that count in another way', () => {
  const inSeasons: Row[] = [...range(1, 50).map((n): Row => [`S1 - Chapter ${n}`, n]), ...range(1, 40).map((n): Row => [`S2 - Chapter ${n}`, n]), ['S2 - Chapter 40.5', 40.5]]
  const keyOf = (series: Series, label: string): string => series.chapters.find((chapter) => chapter.label === label)!.key

  it('by season here and through there: every chapter keeps its key, its marks and its place', () => {
    const series = work(inSeasons)
    const here = keyOf(series, 'S2 - Chapter 5')
    const before = library([series], { progress: { road: at(here, 3) }, read: { road: [keyOf(series, 'S2 - Chapter 4')] } })
    const after = go(before, there(range(1, 95)))
    expect(chapterOf(only(after), here)).toMatchObject({ number: 55, file: urlOf('new', 55), label: 'Chapter 55' })
    expect(new Set(only(after).chapters.map((chapter) => chapter.key)).size).toBe(95)
    // What waits is counted like the others now: reading goes on after it.
    const extra = { ...before, progress: { road: at(keyOf(series, 'S2 - Chapter 40.5'), 2) } }
    expect(next(go(extra, there(range(1, 95))))).toEqual(['next', '91', 1])
  })
  it('a new chapter never gets the key of another one', () => {
    // 1 to 3 here are 2 to 4 there: the prologue there is number 1.
    const before = library([work([1, 2, 3])], { read: { road: ['1', '2'] } })
    const after = go(before, there([1, 2, 3, 4]), { anchor: { key: '3', url: urlOf('new', 4) } })
    expect(only(after).chapters.map(({ key, number }) => [key, number])).toEqual([['1~2', 1], ['1', 2], ['2', 3], ['3', 4]])
    expect(after.read.road).toEqual(['1', '2'])
  })
  it('far apart, everything before the chapter that was shown counts as read when it was', () => {
    const before = library([work(range(73, 245))], { progress: { road: at('240', 4) }, read: { road: range(73, 239).map(String) } })
    const move = { anchor: { key: '240', url: urlOf('new', 300) } }
    const after = go(before, there(range(1, 307)), move)
    const read = new Set(after.read.road)
    const series = only(after)
    expect(series.chapters.filter((chapter) => read.has(chapter.key)).map((chapter) => chapter.number)).toEqual(range(1, 299))
    expect(chapterOf(series, after.progress.road.chapterKey)?.number).toBe(300)
    const facts = moveFacts(before, planMove(before, { from: OLD, to: there(range(1, 307)), ...move }, NOW)!)
    expect(facts.gone).toEqual([])
    // Half of it read is not read: only the very chapters are, sixty further on.
    const half = go({ ...before, read: { road: range(73, 150).map(String) } }, there(range(1, 307)), move)
    expect(half.series[0].chapters.filter((chapter) => half.read.road.includes(chapter.key)).map((chapter) => chapter.number)).toEqual(range(133, 210))
    // One that was left out stays unread.
    const most = go({ ...before, read: { road: range(73, 239).filter((number) => number !== 100).map(String) } }, there(range(1, 307)), move)
    expect(most.series[0].chapters.filter((chapter) => chapter.number < 300 && !most.read.road.includes(chapter.key)).map((chapter) => chapter.number)).toEqual([160])
  })
  it('far apart, a place before the chapter that was shown is as far from it there, and on the way back', () => {
    const before = library([work(range(73, 245))], { progress: { road: at('200', 4) }, read: { road: range(73, 199).map(String) }, bookmarks: { road: [mark('b', '90', 2)] } })
    const move: WorkMove = { from: OLD, to: there(range(1, 307)), anchor: { key: '240', url: urlOf('new', 300) } }
    const after = movedLibrary(before, move, NOW)
    const numberOf = (key: string): number | undefined => chapterOf(only(after), key)?.number
    // The chapter has a key of its own here: older marks go by it.
    expect([numberOf(after.progress.road.chapterKey), numberOf(after.bookmarks.road[0].chapterKey), only(after).away]).toEqual([260, 150, undefined])
    expect(next(after)).toEqual(['resume', '200', 4])
    expect(opensThere(planMove(before, move, NOW)!, { chapterKey: '200', page: 4 })).toMatchObject({ chapter: { number: 260 }, page: 4, same: true })
    const back = movedLibrary(after, { from: NEW, to: { ...there([]), sourceId: 'paper-moon', url: OLD, chapters: listed('old', range(73, 245)) } }, NOW + 1)
    expect(only(back).chapters).toEqual(before.series[0].chapters)
    expect([back.progress, back.bookmarks, back.read.road.filter((key) => Number(key) >= 73 && Number(key) <= 245)]).toEqual([before.progress, before.bookmarks, before.read.road])
  })
  it('far apart, a place behind a gap stays where it was', () => {
    const before = library([work(range(73, 245))], { progress: { road: at('200', 4) }, read: { road: range(73, 150).map(String) } })
    const after = go(before, there(range(1, 307).filter((number) => number !== 270)), { anchor: { key: '240', url: urlOf('new', 300) } })
    expect(after.progress).toEqual(before.progress)
    expect(only(after).away?.map((chapter) => chapter.key)).toContain('200')
    expect([chapterOf(only(after), '211')?.number, chapterOf(only(after), '209')]).toEqual([271, undefined])
  })
})

describe('a work that is in the library from both sites', () => {
  const ours = pages(work(range(1, 120), { customCovers: { 1: 'ours.webp' }, newChapters: ['120'] }), 20)
  const twinOf = (rows: Row[], more: Partial<Series> = {}): Series => ({
    ...work([]), id: 'twin', addedAt: 50, chapters: webChapters(listed('new', rows)), web: { sourceId: 'custom:new.test', url: NEW, thumbnail: null, shelved: false, checkedAt: 6 }, ...more
  })
  const base = library([twinOf(range(100, 130), { customCovers: { 1: 'theirs.webp', 2: 'two.webp' } }), ours], {
    progress: { road: at('118', 9), twin: at('125', 3, { updatedAt: 1000 }) }, read: { road: range(1, 117).map(String), twin: range(118, 124).map(String) },
    bookmarks: { road: [mark('a', '30', 4)], twin: [mark('b', '121', 2), mark('c', '30', 4)] }
  })

  it('becomes one, with the marks of both and the place that is further along', () => {
    const after = go(base, there(range(1, 130)))
    const series = only(after)
    expect(series.id).toBe('road')
    expect(after.progress).toEqual({ road: at('125', 3, { updatedAt: 1000 }) })
    expect(after.read).toEqual({ road: range(1, 124).map(String) })
    expect(after.bookmarks).toEqual({ road: [mark('a', '30', 4), mark('b', '121', 2)] })
    expect(series.customCovers).toEqual({ 1: 'ours.webp', 2: 'two.webp' })
    expect(series.web).toMatchObject({ url: NEW, shelved: true })
    expect(series.addedAt).toBe(50)
  })
  it('keeps its own place when that one is further, but as read last', () => {
    const ahead = { ...base, progress: { road: at('118', 9), twin: at('101', 3, { updatedAt: 1000 }) } }
    expect(go(ahead, there(range(1, 130))).progress).toEqual({ road: at('118', 9, { updatedAt: 1000 }) })
  })
  it('also where both have a chapter under other keys', () => {
    const series = work([1, 2, 3])
    const twin = twinOf([1, 2, 3, 4])
    const both = library([series, twin], { read: { road: ['2'], twin: ['1'] }, progress: { twin: at('2', 4) } })
    const after = go(both, there([1, 2, 3, 4]), { anchor: { key: '3', url: urlOf('new', 4) } })
    const numbers = (keys: string[]) => keys.map((key) => chapterOf(only(after), key)?.number)
    expect(numbers(after.read.road).sort()).toEqual([1, 3])
    expect(numbers([after.progress.road.chapterKey])).toEqual([2])
  })
  it('a chapter that was saved from the other site stays saved', () => {
    const twin = twinOf(range(1, 5))
    const saved = { ...twin, chapters: twin.chapters.map((chapter) => (chapter.key === '2' ? { ...chapter, absolutePath: 'D:\\b\\2', kind: 'images' as const, pageCount: 30 } : chapter)) }
    const after = go(library([work(range(1, 5)), saved]), there(range(1, 5)))
    expect(chapterOf(only(after), '2')).toMatchObject({ absolutePath: 'D:\\b\\2', pageCount: 30 })
    // Ours was saved as well, with half as many pages: the place goes into the files that stay.
    const ours = work(range(1, 5))
    const both = { ...ours, chapters: ours.chapters.map((chapter) => (chapter.key === '2' ? { ...chapter, absolutePath: 'D:\\a\\2', kind: 'images' as const, pageCount: 15 } : chapter)) }
    expect(go(library([both, saved], { progress: { road: at('2', 8) } }), there(range(1, 5))).progress.road).toEqual(at('2', 15))
  })

  describe('and where chapters wait in the other one', () => {
    const waits = (number: number, more: Partial<Chapter> = {}): Chapter => ({ ...webChapters([{ url: `https://third.test/c/${number}/`, title: `Chapter ${number}`, number, dateText: null }])[0], ...more })
    const waiting = (away: Chapter[], ours: Series, to = there(range(1, 20)), more: Partial<WorkMove> = {}): Library => go(library([ours, twinOf(range(1, 20), { away })], {
      progress: { twin: at('21', 3) }, read: { twin: ['21', '22'] }, bookmarks: { twin: [mark('b', '21', 2)] }
    }), to, more)

    it('keeps them, with the place, the marks and the bookmarks in them', () => {
      const after = waiting([waits(21), waits(22)], work(range(1, 10)))
      expect(only(after).away?.map(({ key, number }) => [key, number])).toEqual([['21', 21], ['22', 22]])
      expect([after.progress, after.read, after.bookmarks]).toEqual([{ road: at('21', 3) }, { road: ['21', '22'] }, { road: [mark('b', '21', 2)] }])
      const file = normalizeLibrary(JSON.parse(JSON.stringify(prepareLibraryForSave(after))))
      expect([file.series[0].away, file.progress]).toEqual([only(after).away, after.progress])
    })
    it('knows them again when the site lists them by now', () => {
      const after = waiting([waits(21), waits(22)], work(range(1, 10)), there(range(1, 21)))
      expect(only(after).away?.map(({ key }) => key)).toEqual(['22'])
      expect(chapterOf(only(after), '21')?.file).toBe(urlOf('new', 21))
      expect(next({ ...after, read: {} })).toEqual(['resume', '21', 3])
    })
    it('goes by the count of the other site', () => {
      // Our 20 is their 21, and neither is listed there yet. Our 21 is another chapter.
      const after = waiting([waits(21)], work(range(1, 21)), there(range(1, 20)), { anchor: { key: '3', url: urlOf('new', 4) } })
      expect(only(after).away?.map(({ key, number }) => [key, number])).toEqual([['20', 21]])
      expect([after.progress.road, after.read.road, after.bookmarks.road]).toEqual([at('20', 3), ['20'], [mark('b', '20', 2)]])
    })
    it('has a chapter once that waits in both', () => {
      const ours = library([work(range(1, 22)), twinOf(range(1, 20), { away: [waits(21), waits(22, { file: urlOf('old', 22), key: 'was 22' })] })], {
        progress: { road: at('4', 2), twin: at('was 22', 3) }, read: { twin: ['21'] }
      })
      const after = go(ours, there(range(1, 20)))
      expect(only(after).away?.map(({ key }) => key)).toEqual(['21', '22'])
      expect([after.progress.road, after.read.road]).toEqual([at('22', 3), ['21']])
    })
    it('has an extra chapter once that waits in both', () => {
      const extra = { ...webChapters([{ url: 'https://third.test/c/extra/', title: 'Extra', number: null, dateText: null }])[0] }
      const ours = work([...range(1, 20), ['Extra', null]])
      const oldExtra = ours.chapters.find((chapter) => chapter.label === 'Extra')!.key
      const after = go(library([ours, twinOf(range(1, 20), { away: [extra] })], { progress: { road: at(oldExtra, 2) }, read: { twin: [extra.key] } }), there(range(1, 20)))
      expect(only(after).away?.map(({ label }) => label)).toEqual(['Extra'])
      expect(after.read.road).toEqual([oldExtra])
      expect(after.progress.road).toEqual(at(oldExtra, 2))
    })
    it('takes no two chapters for one that only have the same number', () => {
      // Ours is the 21st of the second season, theirs the first one after the first season.
      const ours = work([...range(1, 20), ['S2 - Chapter 20', 20], ['S2 - Chapter 21', 21]])
      const after = go(library([ours, twinOf(range(1, 20), { away: [waits(21)] })], { read: { road: ['21'], twin: ['21'] } }), there(range(1, 20)))
      expect(only(after).away?.map(({ key }) => key)).toEqual(['21', '21~2'])
      expect(after.read.road).toEqual(['21', '21~2'])
    })
  })
})

describe('following and news', () => {
  const entry = { sourceId: 'hazelwood' as const, url: OLD, title: 'Silver Road', thumbnail: 'https://old.test/cover.jpg', followedAt: 40, seen: ['x'], checkedAt: 5 }
  const other = { sourceId: 'hazelwood' as const, url: 'https://old.test/else/', title: 'Else', thumbnail: null, followedAt: 30 }
  const news = [120, 119].map((number) => ({ sourceId: 'hazelwood' as const, work: OLD, workTitle: 'Silver Road', thumbnail: null, url: urlOf('old', number), title: `Chapter ${number}`, seenAt: 400 }))

  it('go on at the new site, and what it has already is not new', () => {
    const before = library([work(range(1, 120))], { followed: [other, entry], news: [{ ...news[0], work: 'https://old.test/else/', url: 'https://old.test/c/else/' }, ...news] })
    const after = go(before, there(range(1, 119), { status: 'completed' }))
    expect(after.followed[0]).toBe(other)
    expect(after.followed[1]).toEqual({
      sourceId: 'custom:new.test', url: NEW, title: 'Silver Road', thumbnail: 'https://new.test/cover.jpg', followedAt: 40, completed: true, checkedAt: NOW,
      seen: range(80, 119).reverse().map((number) => textHash(urlOf('new', number)))
    })
    expect(after.news.map(({ work: page, url, sourceId }) => [page, url, sourceId])).toEqual([['https://old.test/else/', 'https://old.test/c/else/', 'hazelwood'], [NEW, urlOf('new', 119), 'custom:new.test']])
  })
  it('also for a work that is only followed', () => {
    const before = library([], { followed: [entry] })
    expect(planMove(before, { from: OLD, to: there([1, 2]) }, NOW)).toBeNull()
    const after = go(before, there([1, 2]))
    expect(after.followed.map((one) => one.url)).toEqual([NEW])
    expect(after.series).toEqual([])
  })
  it('once, where both were followed', () => {
    const both = library([], { followed: [entry, { ...entry, sourceId: 'custom:new.test', url: NEW, followedAt: 90, seen: ['y'] }] })
    const after = go(both, there([1, 2]))
    expect(after.followed.map(({ url, followedAt, seen }) => [url, followedAt, seen])).toEqual([[NEW, 40, ['y']]])
    expect(takeBackMove(after, both, after, { from: OLD, to: there([1, 2]) })).toEqual(both)
    // Another work was followed meanwhile, and this one is not wanted any more.
    const since = { ...after, followed: [other, ...after.followed] }
    expect(takeBackMove(since, both, after, { from: OLD, to: there([1, 2]) }).followed.map((one) => one.url)).toEqual([other.url, OLD, NEW])
    expect(takeBackMove({ ...after, followed: [other] }, both, after, { from: OLD, to: there([1, 2]) }).followed).toEqual([other])
  })
})

describe('a bookmark in a long picture', () => {
  it('keeps how far down it is, and two in one picture stay two', () => {
    const marks = [{ ...mark('a', '2', 1), share: 0.25 }, { ...mark('b', '2', 1), share: 0.75 }]
    const before = library([pages(work([1, 2]), 1)], { bookmarks: { road: marks } })
    expect(go(before, there([1, 2])).bookmarks.road).toEqual(marks)
    expect(go(before, there([1, 2]), { pages: { [urlOf('new', 2)]: 8 } }).bookmarks.road).toEqual([{ ...marks[0], page: 3, share: 0 }, { ...marks[1], page: 7, share: 0 }])
  })
})

describe('taking it back', () => {
  const move: WorkMove = { from: OLD, to: there([...range(1, 10), ...range(12, 30)]), pages: { [urlOf('new', 9)]: 6 } }
  const before = library([pages(work(range(1, 20), { newChapters: ['20'] }), 60)], {
    progress: { road: at('9', 31, { share: 0 }) }, read: { road: range(1, 8).map(String) }, bookmarks: { road: [mark('a', '3', 4)] },
    followed: [{ sourceId: 'hazelwood', url: OLD, title: 'Silver Road', thumbnail: null, followedAt: 40 }], news: []
  })
  const after = movedLibrary(before, move, NOW)

  it('leaves everything as it was', () => {
    expect(after.progress.road).toEqual(at('9', 4, { share: 0 }))
    expect(takeBackMove(after, before, after, move)).toEqual(before)
  })
  it('keeps what was read, marked and changed since', () => {
    const since: Library = {
      ...after, progress: { road: at('10', 2, { updatedAt: 2000 }) }, read: { road: [...after.read.road, '9', '25'] }, bookmarks: { road: [...after.bookmarks.road, mark('n', '10', 2)] },
      series: [{ ...after.series[0], readingDirection: 'rtl', chapters: after.series[0].chapters.map((chapter) => ({ ...chapter })) }]
    }
    const back = takeBackMove(since, before, after, move)
    expect(back.progress.road).toEqual(at('10', 2, { updatedAt: 2000 }))
    expect(back.read.road).toEqual([...range(1, 9).map(String), '25'])
    expect(back.bookmarks.road.map((entry) => entry.id)).toEqual(['a', 'n'])
    expect(back.series[0]).toEqual({ ...before.series[0], readingDirection: 'rtl' })
    // A chapter only the other site has is no place in this one.
    expect(takeBackMove({ ...since, progress: { road: at('25', 2, { updatedAt: 2000 }) } }, before, after, move).progress.road).toEqual(before.progress.road)
  })
  it('makes two works of one again', () => {
    const twin: Series = { ...work([]), id: 'twin', chapters: webChapters(listed('new', range(1, 12))), web: { sourceId: 'custom:new.test', url: NEW, thumbnail: null, shelved: true, checkedAt: 6 } }
    const both = library([before.series[0], twin], { progress: { ...before.progress, twin: at('12', 1) }, read: { ...before.read, twin: ['12'] }, bookmarks: before.bookmarks })
    const one = movedLibrary(both, move, NOW)
    expect(one.series).toHaveLength(1)
    expect(takeBackMove(one, both, one, move)).toEqual(both)
  })
  describe('gives the other one of two works what happened in the chapters that only that one has', () => {
    const twin: Series = { ...work([]), id: 'twin', rootPath: NEW, chapters: webChapters(listed('new', range(1, 20))), web: { sourceId: 'custom:new.test', url: NEW, thumbnail: null, shelved: true, checkedAt: 6 } }
    const both = library([work(range(1, 10)), twin], {
      progress: { road: at('5', 2), twin: at('15', 3, { updatedAt: 1000 }) }, read: { road: ['1'], twin: range(2, 14).filter((number) => number !== 10).map(String) }, bookmarks: { twin: [mark('b', '15', 2)] }
    })
    const move: WorkMove = { from: OLD, to: there(range(1, 20)) }
    const one = movedLibrary(both, move, NOW)
    const since = (place: Progress, more: Partial<Library> = {}): Library => takeBackMove({ ...one, progress: { road: place }, ...more }, both, one, move)

    it('the place, the marks and the bookmarks', () => {
      const back = since(at('16', 4, { updatedAt: 2000 }), { read: { road: [...one.read.road, '10', '16'] }, bookmarks: { road: [...one.bookmarks.road, mark('n', '16', 2), mark('m', '9', 1)] } })
      expect(back.progress).toEqual({ road: at('5', 2), twin: at('16', 4, { updatedAt: 2000 }) })
      expect(back.read).toEqual({ road: ['1', '10'], twin: [...range(2, 14).filter((number) => number !== 10).map(String), '16'] })
      expect(back.bookmarks).toEqual({ road: [mark('m', '9', 1)], twin: [mark('b', '15', 2), mark('n', '16', 2)] })
      expect(back.series).toEqual(both.series)
    })
    it('also a mark or a bookmark that was taken away', () => {
      const back = since(one.progress.road, { read: { road: one.read.road.filter((key) => key !== '14') }, bookmarks: {} })
      expect([back.read.twin, back.bookmarks.twin, back.progress]).toEqual([range(2, 13).filter((number) => number !== 10).map(String), undefined, both.progress])
    })
    it('and the place that was left there, when reading went on in a chapter that both have', () => {
      const beside = (chapterKey: string, page: number) => ({ chapterKey, page, variant: null })
      const back = since(at('7', 1, { updatedAt: 3000, other: beside('17', 6) }))
      expect(back.progress).toEqual({ road: at('7', 1, { updatedAt: 3000 }), twin: at('17', 6, { updatedAt: 3000 }) })
      // It is where the other one was before the move: nobody has read there since.
      expect(since(at('7', 1, { updatedAt: 3000, other: beside('15', 3) })).progress).toEqual({ road: at('7', 1, { updatedAt: 3000 }), twin: at('15', 3, { updatedAt: 1000 }) })
    })
    it('but no place that is older than its own', () => {
      expect(since(at('16', 4, { updatedAt: 999 })).progress).toEqual(both.progress)
    })
    it('under the keys that its chapters have there', () => {
      // The prologue is number 1 on the other site: its 1 has another key while both are one.
      const shifted: WorkMove = { from: OLD, to: there(range(1, 20)), anchor: { key: '3', url: urlOf('new', 4) } }
      const joined = movedLibrary(both, shifted, NOW)
      const key = (number: number): string => joined.series[0].chapters.find((chapter) => chapter.number === number)!.key
      expect([key(1), key(16)]).toEqual(['1~2', '16'])
      const back = takeBackMove({ ...joined, progress: { road: at('1~2', 4, { updatedAt: 2000 }) }, bookmarks: { road: [...joined.bookmarks.road, mark('n', '1~2', 2)] } }, both, joined, shifted)
      expect(back.progress).toEqual({ road: at('5', 2), twin: at('1', 4, { updatedAt: 2000 }) })
      expect(back.bookmarks).toEqual({ twin: [mark('b', '15', 2), mark('n', '1', 2)] })
    })
    it('into a work that had nothing yet, and into a chapter that waits there', () => {
      const plain = library([both.series[0], { ...twin, away: [{ ...webChapters(listed('old', [21]))[0], file: 'https://third.test/c/21/' }] }])
      const joined = movedLibrary(plain, move, NOW)
      const back = takeBackMove({ ...joined, read: { road: ['21', '3', '12'] } }, plain, joined, move)
      expect([back.read, back.progress, back.bookmarks, back.series]).toEqual([{ road: ['3'], twin: ['21', '12'] }, {}, {}, plain.series])
    })
  })
  it('leaves every field where it was: the file reads as before', () => {
    const plain = library([{ ...work(range(1, 3)), note: 'x' } as Series])
    const moved = movedLibrary(plain, { from: OLD, to: there(range(1, 4), { title: 'Gin no Michi' }) }, NOW)
    expect(moved.series[0].aliases).toEqual(['Gin no Michi'])
    const renamed = { ...moved, series: [{ ...moved.series[0], title: 'My Road' }] }
    expect(JSON.stringify(takeBackMove(moved, plain, moved, { from: OLD, to: there([1]) }))).toBe(JSON.stringify(plain))
    // What somebody changed meanwhile stays changed.
    expect(takeBackMove(renamed, plain, moved, { from: OLD, to: there([1]) }).series[0]).toEqual({ ...plain.series[0], title: 'My Road' })
  })
  it('does nothing for a work that was removed since', () => {
    const gone = { ...after, series: [], progress: {}, read: {}, bookmarks: {} }
    expect(takeBackMove(gone, before, after, move).series).toEqual([])
  })
  it('is the same as moving back later on, with everything that was read there', () => {
    const extra = library([work([...range(1, 10), 10.5, 11, 12])], { progress: { road: at('10.5', 3) }, read: { road: range(1, 10).map(String) }, bookmarks: { road: [mark('b', '10.5', 2)] } })
    const moved = go(extra, there(range(1, 15)))
    const read: Library = { ...moved, progress: { road: at('11', 5) }, read: { road: [...moved.read.road, '14', '15'] } }
    const home = movedLibrary(read, { from: NEW, to: { ...there([...range(1, 10), 10.5, ...range(11, 14)]), sourceId: 'hazelwood', url: OLD, chapters: listed('old', [...range(1, 10), 10.5, ...range(11, 14)]) } }, NOW + 1)
    const series = only(home)
    expect(series.chapters.map(({ key, file }) => [key, file])).toEqual([...range(1, 10), 10.5, ...range(11, 14)].map((number) => [String(number), urlOf('old', number)]))
    expect(series.away?.map((chapter) => chapter.key)).toEqual(['15'])
    expect(home.bookmarks.road).toHaveLength(1)
    expect(home.progress.road).toEqual(at('11', 5))
    expect(home.read.road).toContain('14')
    expect(series.web?.before).toEqual({ sourceId: 'custom:new.test', url: NEW, at: NOW + 1 })
  })
})

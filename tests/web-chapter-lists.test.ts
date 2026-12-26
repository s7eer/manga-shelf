import { describe, expect, it } from 'vitest'
import { chapterRangeLabel } from '../src/shared/volumes'
import { neighbour, orderChapters } from '../src/shared/chapter-order'
import { mergeWebChapters, readingList, webChapters } from '../src/shared/web-series'
import { buildNumberedVolumes } from '../src/shared/volumes'
import type { SourceChapter } from '../src/shared/sources'

const chapter = (title: string, number: number | null, slug = title): SourceChapter => ({ url: `https://site.test/w/${encodeURIComponent(slug)}/`, title, number, dateText: null })
const keys = (list: { key: string }[]) => list.map((entry) => entry.key)

/** hazelwood lists the beginning of a work as 0A, 0B, 0C: three chapters, all of them "0". */
const lettered = [chapter('2 - Two', 2), chapter('1 - One', 1), chapter('0C - Third', 0), chapter('0B - Second', 0), chapter('0A - First', 0)]
const seasons = [...[3, 2, 1].map((n) => chapter(`S2 - Chapter ${n}`, n)), ...[2, 1, 0].map((n) => chapter(`S1 - Chapter ${n}`, n))]

describe('chapters that share a number', () => {
  it('are all kept, in the order they are read', () => {
    const list = webChapters(lettered)
    expect(list.map((entry) => entry.label)).toEqual(['0A - First', '0B - Second', '0C - Third', 'Chapter 1', 'Chapter 2'])
    expect(keys(list)).toEqual(['0', '0~2', '0~3', '1', '2'])
  })
  it('stand one season after the other, and the first keeps the plain number', () => {
    const list = webChapters(seasons)
    expect(list.map((entry) => entry.label)).toEqual(['S1 - Chapter 0', 'S1 - Chapter 1', 'S1 - Chapter 2', 'S2 - Chapter 1', 'S2 - Chapter 2', 'S2 - Chapter 3'])
    expect(keys(list)).toEqual(['0', '1', '2', '1~2', '2~2', '3'])
    expect(buildNumberedVolumes(list, null).map((volume) => [volume.number, volume.chapters.length])).toEqual([[1, 3], [2, 3]])
  })
  it('keep the keys that reading places are saved by', () => {
    const old = webChapters(lettered.slice(0, 2).concat(lettered[4]))
    expect(keys(old)).toEqual(['0', '1', '2'])
    const merged = mergeWebChapters(old, lettered)
    expect(merged.chapters.find((entry) => entry.key === '0')?.label).toBe('0A - First')
    expect(merged.chapters).toHaveLength(5)
    // They were always there: the app had left them out. That is not news.
    expect(merged.added).toEqual([])
  })
  it('are not made of the same chapter uploaded twice', () => {
    expect(webChapters([chapter('Chapter 2', 2, 'a'), chapter('Chapter 2 [Group B]', 2, 'b'), chapter('Chapter 1', 1)])).toHaveLength(2)
  })
})

describe('order of a list', () => {
  it('starts at the first chapter when the site counts without numbers', () => {
    expect(orderChapters(['c', 'b', 'a'].map((title) => chapter(title, null))).map((entry) => entry.chapter.title)).toEqual(['a', 'b', 'c'])
  })
  it('is right for a site that lists the oldest first', () => {
    expect(webChapters([chapter('1', 1), chapter('2', 2), chapter('Extra', null), chapter('3', 3)]).map((entry) => entry.label)).toEqual(['Chapter 1', 'Chapter 2', 'Extra', 'Chapter 3'])
  })
  it('does not take the words "season two" in a name for a new count', () => {
    const list = [chapter('50 - uploaded again', 50, 'late'), chapter('102', 102), chapter('101 - Season 2 begins', 101), chapter('100 - End of Season 1', 100), chapter('49', 49)]
    expect(webChapters(list).map((entry) => entry.number)).toEqual([49, 50, 100, 101, 102])
  })
})

describe('a list that changed', () => {
  it('keeps what is saved on disk, also when the site took it down', () => {
    const old = webChapters([3, 2, 1].map((n) => chapter(String(n), n))).map((entry) => (entry.key === '2' ? { ...entry, absolutePath: 'D:\\dl\\Work\\Chapter 2', kind: 'images' as const, pageCount: 20, variants: [{ name: 'upscaled', file: 'x' }] } : entry))
    const merged = mergeWebChapters(old, [4, 3, 1].map((n) => chapter(String(n), n)))
    expect(keys(merged.chapters)).toEqual(['1', '2', '3', '4'])
    expect(merged.chapters[1]).toMatchObject({ absolutePath: 'D:\\dl\\Work\\Chapter 2', kind: 'images', pageCount: 20 })
    expect(merged.added).toEqual(['4'])
  })
  it('calls new only what came after the last chapter that was known', () => {
    const list = (from: number, to: number): SourceChapter[] => Array.from({ length: to - from + 1 }, (_, index) => chapter(String(to - index), to - index))
    expect(mergeWebChapters(webChapters(list(1, 3)), list(1, 4)).added).toEqual(['4'])
    // An extra stays behind the newest chapter for good.
    expect(mergeWebChapters(webChapters([chapter('Extra', null), ...list(1, 3)]), [chapter('Extra', null), ...list(1, 4)]).added).toEqual(['4'])
    // The beginning of the story turned up later: missing before, not new.
    expect(mergeWebChapters(webChapters(list(2, 3)), list(1, 3)).added).toEqual([])
    // 20 chapters were shown at first, and now all 220: the list was cut short.
    expect(mergeWebChapters(webChapters(list(1, 20)), list(1, 220)).added).toEqual([])
    // A young work with one chapter does get two more.
    expect(mergeWebChapters(webChapters(list(1, 1)), list(1, 3)).added).toEqual(['2', '3'])
  })
  it('may get shorter when a site with many languages is read in one of them', () => {
    const old = webChapters(Array.from({ length: 30 }, (_, index) => chapter(`Chapter ${30 - index}`, 30 - index, `ru-${index}`)))
    const english = Array.from({ length: 10 }, (_, index) => ({ ...chapter(`Chapter ${10 - index}`, 10 - index, `en-${index}`), language: 'en' }))
    expect(mergeWebChapters(old, english).chapters).toHaveLength(10)
    expect(mergeWebChapters(old, english.map(({ language: _language, ...entry }) => entry)).chapters).toBe(old)
  })
})

describe('a work of 1.9.3 that had one chapter for each number, in any language', () => {
  const site = (from: number, to: number, language?: string): SourceChapter[] =>
    Array.from({ length: to - from + 1 }, (_, index) => ({ ...chapter(`Chapter ${to - index}`, to - index, `${language ?? 'any'}-${to - index}`), ...(language ? { language } : {}) }))
  const old = webChapters(site(1, 60))
  const upTo = (last: number): Set<string> => new Set(Array.from({ length: last }, (_, index) => String(index + 1)))
  /** English has 10 to 20 and 40 to 45. */
  const english = [...site(40, 45, 'en'), ...site(10, 20, 'en')]

  it('keeps the place, what was read, and the way on from there', () => {
    const { chapters, added } = mergeWebChapters(old, english, { held: new Set(['50']), read: upTo(49) })
    expect(keys(chapters)).toEqual(keys(old))
    expect(added).toEqual([])
    // Where the chosen language has a chapter, it is that one from now on.
    expect(chapters[9].file).toContain('/en-10/')
    expect(chapters[49].file).toContain('/any-50/')
    // The next look finds the same.
    expect(keys(mergeWebChapters(chapters, english, { held: new Set(['50']), read: upTo(49) }).chapters)).toEqual(keys(old))
    // Going back to read chapter 12 once more costs nothing either.
    expect(keys(mergeWebChapters(chapters, english, { held: new Set(['12']), read: upTo(50) }).chapters)).toEqual(keys(old))
  })
  it('goes over to the chosen language as soon as that goes on', () => {
    const { chapters } = mergeWebChapters(old, english, { held: new Set(['22']), read: upTo(21) })
    // 23 to 39 are only there in other languages, but they are the way from 22 to 40; what lies behind 45 is not.
    expect(keys(chapters)).toEqual(keys(old).slice(0, 45))
  })
  it('that nobody began is read in the chosen language alone', () => {
    expect(keys(mergeWebChapters(old, english).chapters)).toEqual(['10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '40', '41', '42', '43', '44', '45'])
  })
  it('is read on through all of it: next and previous know the chapters the list lacks', () => {
    const { chapters } = mergeWebChapters(old, english, { held: new Set(['50']), read: upTo(49) })
    const list = readingList(english, { chapters })
    const url = (number: number, language = 'any'): string => `https://site.test/w/${language}-${number}/`
    expect(neighbour(list, url(50), 1)?.url).toBe(url(51))
    expect(neighbour(list, url(46), -1)?.url).toBe(url(45, 'en'))
    // A list that has everything stays the site's own.
    expect(readingList(english, { chapters: webChapters(english) })).toBe(english)
  })
})

describe('a chapter the site has taken down', () => {
  const site = (...numbers: number[]): SourceChapter[] => numbers.map((number) => chapter(String(number), number))
  it('stays when it is the one being read, or has a bookmark; others go', () => {
    const { chapters, added } = mergeWebChapters(webChapters(site(6, 5, 4, 3, 2, 1)), site(7, 6, 3, 1), { held: new Set(['4']), read: new Set(['1', '2']) })
    expect(keys(chapters)).toEqual(['1', '3', '4', '6', '7'])
    expect(added).toEqual(['7'])
  })
  it('stays where it stood, also an extra without a number and one of a later season', () => {
    const saved = (list: SourceChapter[], ...titles: string[]) => webChapters(list).map((entry) => (titles.includes(entry.label) ? { ...entry, absolutePath: 'D:\\x' } : entry))
    const extra = [chapter('4', 4), chapter('Extra', null), chapter('3', 3), chapter('2', 2), chapter('1', 1)]
    expect(mergeWebChapters(saved(extra, 'Extra'), extra.filter((entry) => entry.title !== 'Extra')).chapters.map((entry) => entry.label)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3', 'Extra', 'Chapter 4'])
    const without = seasons.filter((entry) => !['S1 - Chapter 2', 'S2 - Chapter 2'].includes(entry.title))
    expect(mergeWebChapters(saved(seasons, 'S1 - Chapter 2', 'S2 - Chapter 2'), without).chapters.map((entry) => entry.label)).toEqual(webChapters(seasons).map((entry) => entry.label))
    // A number that came in between goes before it.
    expect(keys(mergeWebChapters(saved(site(5, 3, 1), 'Chapter 5'), site(6, 4, 3, 1)).chapters)).toEqual(['1', '3', '4', '5', '6'])
  })
})

describe('chapters of a novel', () => {
  it('are text, and are called what the site calls them', () => {
    const [first] = webChapters([chapter('Part 2: Later', 2), chapter('Part 1: Before', 1)], { novel: true })
    expect(first).toMatchObject({ key: '1', kind: 'text', label: 'Part 1: Before', number: 1 })
  })
  it('get a key from their address when a number is there twice', () => {
    const list = [chapter('Volume 2, Prologue', 0, 'v2-0'), chapter('Volume 1, Prologue', 0, 'v1-0')]
    const before = webChapters(list, { novel: true })
    expect(new Set(keys(before)).size).toBe(2)
    expect(keys(before).every((key) => /^0~[0-9a-z]+$/.test(key))).toBe(true)
    // A third one in front changes nobody's key.
    const after = webChapters([...list, chapter('Prologue', 0, 'v0')], { novel: true })
    expect(keys(after).slice(1)).toEqual(keys(before))
  })
})

describe('a chapter with two translations under one address', () => {
  const twice = [chapter('الفصل 2: ب', 2, '2'), chapter('الفصل 2: باء', 2, '2'), chapter('الفصل 1: أ', 1, '1'), chapter('الفصل 1: ألف', 1, '1')]
  const once = [chapter('الفصل 3', 3, '3'), twice[0], twice[2]]
  it('stood in a library of 1.9.5 twice, and keeps the key that was read or holds the place', () => {
    const old = webChapters(twice, { novel: true })
    expect(old).toHaveLength(4)
    for (const [read, held] of [[old[0], old[2]], [old[1], old[3]]]) {
      const { chapters, added } = mergeWebChapters(old, once, { novel: true, read: new Set([read.key]), held: new Set([held.key]) })
      expect(keys(chapters)).toEqual([read.key, held.key, '3'])
      expect(added).toEqual(['3'])
    }
  })
})

describe('a novel that counts anew in every volume', () => {
  const row = (volume: number | null, number: number): SourceChapter => ({ ...chapter(`الفصل ${number}`, number, `v${volume}c${number}`), ...(volume ? { volume: `المجلد ${volume}` } : {}) })
  const read = (list: SourceChapter[], novel = true): string[] => orderChapters(list, { novel }).map((entry) => /v(\d|null)c\d+/.exec(entry.chapter.url)![0])
  it('is read volume after volume', () => {
    expect(read([2, 1].flatMap((volume) => [3, 2, 1].map((number) => row(volume, number))))).toEqual(['v1c1', 'v1c2', 'v1c3', 'v2c1', 'v2c2', 'v2c3'])
  })
  it('and one that counts on stays in the order of its numbers', () => {
    // A chapter that stands under the wrong volume stays where its number says.
    expect(read([row(2, 5), row(1, 4), row(2, 3), row(1, 2), row(1, 1)])).toEqual(['v1c1', 'v1c2', 'v2c3', 'v1c4', 'v2c5'])
  })
})

describe('what a volume says of its chapters', () => {
  const volume = (...numbers: number[]) => ({ number: 1, chapters: numbers.map((number, index) => ({ key: `${number}~${index}`, number, label: Number.isNaN(number) ? 'Side story' : `Chapter ${number}`, file: String(index), variants: [] })) }) as never
  it('never shows how the app keeps them apart', () => {
    expect(chapterRangeLabel(volume(1, 2, 3))).toBe('Chapters 1–3')
    // The beginning of a work that its site lists as 0A to 0P.
    expect(chapterRangeLabel(volume(0, 0, 0))).toBe('3 chapters')
    expect(chapterRangeLabel(volume(NaN, 4, 5, NaN))).toBe('Chapters 4–5')
    expect([chapterRangeLabel(volume(7)), chapterRangeLabel(volume(NaN)), chapterRangeLabel(volume())]).toEqual(['Chapter 7', 'Side story', ''])
  })
})

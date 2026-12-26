/** Which chapter of another site is which chapter here. The ways of counting are those of real sites on 24 December 2026. */
import { describe, expect, it } from 'vitest'
import { matchChapters, type ChapterMatch } from '../src/shared/chapter-match'
import type { SourceChapter } from '../src/shared/sources'
import { webChapters } from '../src/shared/web-series'

type Row = number | string | [title: string, number: number | null]
const chapter = (row: Row, site: string, at: number): SourceChapter => {
  const [title, number] = Array.isArray(row) ? row : typeof row === 'number' ? [`Chapter ${row}`, row] : [row, null]
  return { url: `https://${site}.test/w/${at}-${encodeURIComponent(title)}/`, title, number, dateText: null }
}
/** A site's list from the oldest to the newest, as it would give it: the newest first. */
const listed = (site: string, rows: Row[]): SourceChapter[] => rows.map((row, at) => chapter(row, site, at)).reverse()
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)

/** What a match says, in words: which key here is which title there. */
function said(match: ChapterMatch, keys: string[]): Record<string, string | undefined> {
  return Object.fromEntries(keys.map((key) => [key, match.same.get(key)?.title]))
}
function match(here: Row[], there: Row[], options: { titles?: [string, string]; anchor?: [key: string, title: string]; novel?: boolean } = {}) {
  const chapters = webChapters(listed('old', here), { novel: options.novel })
  const other = listed('new', there)
  const found = matchChapters(
    { title: options.titles?.[0] ?? 'Silver Road', chapters }, { title: options.titles?.[1] ?? 'Silver Road', chapters: other },
    { novel: options.novel, ...(options.anchor ? { anchor: { key: options.anchor[0], url: other.find((entry) => entry.title === options.anchor![1])!.url } } : {}) }
  )
  return { ...found, chapters, titles: { gone: found.gone, more: found.more.map((entry) => entry.title), cut: found.cut.map((entry) => [entry.here.join(' '), entry.there.map((one) => one.title).join(' ')]) } }
}

describe('two lists that count alike', () => {
  it('go by their numbers, whatever the chapters are called', () => {
    const found = match([['354 - مشروع الطريق', 354], ['355', 355]], [353, 354, 355, 356])
    expect(said(found, ['354', '355'])).toEqual({ 354: 'Chapter 354', 355: 'Chapter 355' })
    expect(found.titles).toEqual({ gone: [], more: ['Chapter 353', 'Chapter 356'], cut: [] })
    expect(found.unsure).toBeUndefined()
  })
  it('may begin at another place, and a prologue shifts nothing', () => {
    // Solo Leveling: 71 to 179 on one site, 0 to 200 on another.
    const found = match(range(71, 179), range(0, 200))
    expect(found.same.size).toBe(109)
    expect(found.same.get('71')?.number).toBe(71)
    expect(found.titles.more).toHaveLength(201 - 109)
    expect(match(range(0, 200), range(71, 179)).titles.gone).toEqual([...range(0, 70), ...range(180, 200)].map(String))
  })
  it('names what the other site lacks', () => {
    const found = match([1, 2, 3, 3.5, 4, 5, 6], [1, 2, 3, 6, 7])
    expect(found.titles).toEqual({ gone: ['3.5', '4', '5'], more: ['Chapter 7'], cut: [] })
  })
})

describe('extras', () => {
  it('without a number are found by what they come after', () => {
    const found = match([1, 2, 'فصل خاص', 3], [1, 2, 'Special', 3])
    expect(found.same.size).toBe(4)
    expect(found.titles).toEqual({ gone: [], more: [], cut: [] })
  })
  it('may have a number on one site only', () => {
    const found = match([1, 2, 'Extra', 3], [1, 2, 2.5, 3])
    expect([...found.same.values()].map((entry) => entry.number)).toEqual([1, 2, 2.5, 3])
  })
  it('go by their words where there are several', () => {
    const found = match([1, 'Extra: Rain', 'Extra: Snow', 2], [1, 'Extra: Snow', 2])
    expect(found.titles.gone).toHaveLength(1)
    const snow = found.chapters.find((entry) => entry.label === 'Extra: Snow')!
    expect(found.same.get(snow.key)?.title).toBe('Extra: Snow')
  })
  it('are never taken for the chapter they belong to', () => {
    const found = match([1, 2, 3], [1, 2.5, 3])
    expect(found.titles).toEqual({ gone: ['2'], more: ['Chapter 2.5'], cut: [] })
  })
})

describe('the beginning of a work', () => {
  const letters: Row[] = [...'ABCDEFGHIJKLMNOP'].map((letter): Row => [`0${letter} - البداية ${letter}`, 0])
  it('is the same as 0A to 0P, as prologues without a number and as 0.01 to 0.16', () => {
    const prologues: Row[] = range(1, 16).map((number) => `Prologue ${number}`)
    const hundredths: Row[] = range(1, 16).map((number) => number / 100)
    for (const [here, there] of [[letters, prologues], [prologues, hundredths], [hundredths, letters]]) {
      const found = match([...here, 1, 2, 3], [...there, 1, 2, 3])
      expect(found.same.size).toBe(19)
      expect(found.titles).toEqual({ gone: [], more: [], cut: [] })
      const third = found.chapters[2].key
      expect(found.same.get(third)).toBe(found.same.get(third))
      expect(found.same.get(third)?.url).toContain('/2-')
    }
  })
  it('is one part of the story where one site has a piece more', () => {
    const found = match([...letters, 1], [...Array.from({ length: 17 }, (_, index): Row => [`Chapter 0 (${index})`, 0]).map((row, index): Row => [`Chapter 0${'abcdefghijklmnopq'[index]}`, (row as [string, number])[1]]), 1])
    expect(found.titles.cut).toHaveLength(1)
    expect(found.cut[0].here).toHaveLength(16)
    expect(found.cut[0].there).toHaveLength(17)
    expect(found.same.size).toBe(1)
  })
})

describe('chapters in pieces', () => {
  it('one here and four there are the same part of the story', () => {
    const found = match([20, 21, 22], [20, 21.1, 21.2, 21.3, 21.4, 22])
    expect(found.titles).toEqual({ gone: [], more: [], cut: [['21', 'Chapter 21.1 Chapter 21.2 Chapter 21.3 Chapter 21.4']] })
    expect(match([20, 21.1, 21.2, 21.3, 21.4, 22], [20, 21, 22]).titles.cut).toEqual([['21.1 21.2 21.3 21.4', 'Chapter 21']])
  })
  it('as many on both sides go by their order, however they are counted', () => {
    // One-Punch Man, chapter 20 on three sites.
    const found = match([20, 20.5, 20.6], [20.1, 20.2, 20.5])
    expect(said(found, ['20', '20.5', '20.6'])).toEqual({ 20: 'Chapter 20.1', '20.5': 'Chapter 20.2', '20.6': 'Chapter 20.5' })
  })
  it('a second half is a piece, and .5 is an extra', () => {
    const found = match([17, 18], [17, 17.2, 18, 18.5])
    expect(found.titles).toEqual({ gone: [], more: ['Chapter 18.5'], cut: [['17', 'Chapter 17 Chapter 17.2']] })
  })
  it('the same chapter uploaded twice is no chapter in two pieces', () => {
    const found = match([1, 2], [1, ['Chapter 1 - Group', 1], 2])
    expect(found.cut).toEqual([expect.objectContaining({ here: ['1'], copies: true })])
  })
})

describe('seasons', () => {
  const season = (number: number, from: number, to: number): Row[] => range(from, to).map((chapterNumber): Row => [`S${number} - Chapter ${chapterNumber}`, chapterNumber])
  // As Tower of God, only shorter: with a chapter 0 at the beginning of the first two seasons.
  const inSeasons = [...season(1, 0, 78), ...season(2, 0, 120), ...season(3, 1, 40)]
  const all = 79 + 121 + 40

  it('that both sites name are never mixed up', () => {
    const found = match(inSeasons, [...season(1, 0, 78), ...season(2, 1, 120), ...season(3, 1, 45)])
    const second = found.chapters.find((entry) => entry.label === 'S2 - Chapter 5')!
    expect(found.same.get(second.key)?.title).toBe('S2 - Chapter 5')
    expect(found.titles.gone).toHaveLength(1)
    expect(found.titles.more).toHaveLength(5)
  })
  it('that one site counts through go by the place in the row', () => {
    const found = match(inSeasons, range(1, all))
    const keyOf = (label: string): string => found.chapters.find((entry) => entry.label === label)!.key
    expect(said(found, [keyOf('S1 - Chapter 0'), keyOf('S1 - Chapter 78'), keyOf('S2 - Chapter 0'), keyOf('S3 - Chapter 40')])).toEqual({
      [keyOf('S1 - Chapter 0')]: 'Chapter 1', [keyOf('S1 - Chapter 78')]: 'Chapter 79', [keyOf('S2 - Chapter 0')]: 'Chapter 80', [keyOf('S3 - Chapter 40')]: `Chapter ${all}`
    })
    expect(found.titles).toEqual({ gone: [], more: [], cut: [] })
  })
  it('and back', () => {
    const found = match(range(1, all), inSeasons)
    expect(said(found, ['1', '80', '201', String(all)])).toEqual({ 1: 'S1 - Chapter 0', 80: 'S2 - Chapter 0', 201: 'S3 - Chapter 1', [all]: 'S3 - Chapter 40' })
  })
  it('where the chapters 0 are not counted, the totals say so', () => {
    const found = match(inSeasons, range(1, 78 + 120 + 40))
    const keyOf = (label: string): string => found.chapters.find((entry) => entry.label === label)!.key
    expect(found.same.get(keyOf('S1 - Chapter 1'))?.number).toBe(1)
    expect(found.same.get(keyOf('S2 - Chapter 1'))?.number).toBe(79)
    expect(found.titles.gone).toEqual([keyOf('S1 - Chapter 0'), keyOf('S2 - Chapter 0')])
  })
  it('a season that is a work of its own is found among all of them', () => {
    const found = match(range(0, 100), inSeasons, { titles: ['Silver Road S2', 'Silver Road'] })
    expect(said(found, ['0', '100'])).toEqual({ 0: 'S2 - Chapter 0', 100: 'S2 - Chapter 100' })
    expect(match(range(0, 100), range(0, 120), { titles: ['Silver Road s2', 'Silver Road S2'] }).same.size).toBe(101)
  })
  it('a season against a list that counts through says that it cannot know', () => {
    const found = match(range(0, 100), range(1, all), { titles: ['Silver Road S2', 'Silver Road'] })
    expect(found.unsure).toBe(true)
    expect(found.same.size).toBe(0)
  })
})

describe('a chapter somebody showed', () => {
  it('sets the counting right that is one off', () => {
    const found = match(range(1, 50), range(1, 60), { anchor: ['40', 'Chapter 41'] })
    expect(said(found, ['1', '40', '50'])).toEqual({ 1: 'Chapter 2', 40: 'Chapter 41', 50: 'Chapter 51' })
    expect(found.titles.more[0]).toBe('Chapter 1')
    expect(found.before).toBeUndefined()
  })
  it('far off, sets the ones before it right too, as far as the numbers go', () => {
    const found = match(range(73, 245), range(1, 307), { anchor: ['240', 'Chapter 300'] })
    expect(said(found, ['73', '239', '240', '245'])).toEqual({ 73: 'Chapter 133', 239: 'Chapter 299', 240: 'Chapter 300', 245: 'Chapter 305' })
    expect(found.same.size).toBe(245 - 73 + 1)
    expect(found.before?.here).toHaveLength(240 - 73)
    expect(found.before?.there).toHaveLength(299)
    expect(found.titles.gone).toEqual([])
    expect(found.titles.more).toEqual(['Chapter 306', 'Chapter 307'])
  })
  it('far off, says nothing of what lies before a gap or a doubt but that it lies before', () => {
    const first = (here: Row[], there: Row[], anchor: [string, string] = ['240', 'Chapter 300']) => {
      const found = match(here, there, { anchor })
      expect(found.before?.here).toContain(found.chapters[0].key)
      return [...found.same.keys()][0]
    }
    const [ours, theirs] = [range(73, 245), range(1, 307)]
    const but = (list: number[], number: number, ...instead: Row[]): Row[] => list.flatMap((one): Row[] => (one === number ? instead : [one]))
    // A number that only one of them has.
    expect(first(but(ours, 200), theirs)).toBe('201')
    expect(first(ours, but(theirs, 260))).toBe('201')
    // An extra may be a chapter with a number of its own on the other site: from there on the distance is another one.
    expect(first(but(ours, 200, 200, 200.5), theirs)).toBe('201')
    expect(first(ours, but(theirs, 260, 260, 'Extra'))).toBe('201')
    expect(first(ours, but(theirs, 260, 260.1, 260.2))).toBe('201')
    expect(first(ours, but(theirs, 260, 260, ['Chapter 260 - Group', 260]))).toBe('201')
    // The same extra on both sides is none.
    expect(first(but(ours, 200, 200, 200.5), but(theirs, 260, 260, 260.5))).toBe('73')
    // Both begin with the story, so the distance has grown somewhere in between, and nobody knows where.
    expect(first(range(1, 245), theirs)).toBe('240')
    expect(first(range(2, 245), theirs)).toBe('240')
    // The one that was shown is only a part of its number.
    expect(first(but(ours, 240, 240, 240.5), theirs, ['240.5', 'Chapter 300'])).toBe('240.5')
    expect(first(ours, but(theirs, 300, 300, 'Extra'), ['240', 'Extra'])).toBe('240')
  })
  it('is that very chapter, also where it seems to be a piece', () => {
    // 100 and 100.2 here, and somebody says that 100 is their 105.
    const found = match([99, 100, 100.2, 101], range(90, 110), { anchor: ['100', 'Chapter 105'] })
    expect([found.same.get('100')?.number, found.same.get('101')?.number]).toEqual([105, 106])
    expect(found.titles).toMatchObject({ cut: [], gone: ['100.2'] })
  })
  it('counts what stands before it, whatever else is known by its address', () => {
    const there = listed('new', range(1, 60))
    // Five chapters wait with the addresses they have there. Their 40 is our 55.
    const waits = webChapters(there.slice(-5)).map((entry) => ({ ...entry, key: `was ${entry.key}` }))
    const chapters = [...waits, ...webChapters(listed('old', range(1, 80)))]
    const found = matchChapters({ title: 'A', chapters }, { title: 'A', chapters: there }, { anchor: { key: '55', url: there.find((entry) => entry.number === 40)!.url } })
    expect(found.before?.here).toEqual(range(1, 54).map(String))
    expect(found.gone).toEqual(range(76, 80).map(String))
  })
  it('helps a season to its place in a list that counts through', () => {
    const found = match(range(0, 100), range(1, 240), { titles: ['Silver Road S2', 'Silver Road'], anchor: ['50', 'Chapter 130'] })
    expect(found.unsure).toBeUndefined()
    expect(said(found, ['0', '50', '51', '100'])).toEqual({ 0: 'Chapter 80', 50: 'Chapter 130', 51: 'Chapter 131', 100: 'Chapter 180' })
    // The first season is there too, and nobody said that it was read.
    expect(found.before).toBeUndefined()
    expect(found.titles.gone).toEqual([])
    expect(found.titles.more).toHaveLength(79 + 60)
  })
})

describe('a chapter that was read there before', () => {
  it('is known by its address, whatever its number is', () => {
    const there = listed('new', [1, 2, 3])
    const waits = webChapters(there.filter((entry) => entry.number === 2)).map((entry) => ({ ...entry, key: 'waits', number: 40 }))
    const chapters = [...webChapters(listed('old', [1, 2, 3])), ...waits]
    const found = matchChapters({ title: 'A', chapters }, { title: 'A', chapters: there })
    expect(said(found, ['1', '2', '3', 'waits'])).toEqual({ 1: 'Chapter 1', 2: undefined, 3: 'Chapter 3', waits: 'Chapter 2' })
    // What was read of it here meanwhile still counts for it.
    expect(found.cut).toEqual([{ here: ['2'], there: [there[1]], copies: true }])
    expect(found.gone).toEqual([])
  })
})

describe('chapters that are locked there', () => {
  it('are no counterpart one can read, and are named', () => {
    const chapters = webChapters(listed('old', [1, 2, 3, 4]))
    const there = listed('new', [1, 2, 3, 4]).map((entry) => (entry.number! > 2 ? { ...entry, locked: true as const } : entry))
    const found = matchChapters({ title: 'A', chapters }, { title: 'A', chapters: there })
    expect([...found.same.keys()]).toEqual(['1', '2'])
    expect(found.locked).toEqual(['3', '4'])
    expect(found.gone).toEqual([])
    // One that nobody knew here is only counted.
    expect(matchChapters({ title: 'A', chapters: chapters.slice(0, 2) }, { title: 'A', chapters: there }).more).toEqual([])
  })
})

describe('novels', () => {
  it('that count anew in every volume go by volume and number', () => {
    const row = (volume: number, number: number): SourceChapter => ({ url: `https://old.test/v${volume}c${number}`, title: `الفصل ${number}`, number, dateText: null, volume: `المجلد ${volume}` })
    const list = (site: string): SourceChapter[] => [2, 1].flatMap((volume) => [3, 2, 1].map((number) => ({ ...row(volume, number), url: `https://${site}.test/v${volume}c${number}` })))
    const chapters = webChapters(list('old'), { novel: true })
    const found = matchChapters({ title: 'A', chapters }, { title: 'A', chapters: list('new') }, { novel: true })
    expect(chapters.map((entry) => found.same.get(entry.key)?.url)).toEqual(chapters.map((entry) => entry.file.replace('old', 'new')))
  })
})

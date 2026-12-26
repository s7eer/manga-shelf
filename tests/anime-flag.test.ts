/** The flag where the anime of a work stops: what stands on it, and where it stands on the ruler, over a page, in a strip and in a list. */
import { createElement, useState, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { afterAnime, animeInStrip, animeMarks, flagOnSpread, flagOver, flagsFor, HANGS, pageOfMark, pictureOf, plateWords, saidOf, STANDS, wordsOf, type AnimeMark } from '../src/renderer/src/anime/anime-marks'
import { lineOf, readUpTo, standingOf } from '../src/renderer/src/site-work/chapter-line'
import { allRows, rowsAround, rowsFound, type ListRow } from '../src/renderer/src/site-work/chapter-rows'
import { chaptersOf, edgeOf, flaggedIn, flagsOn, inGap, marksOf, placeAt, rulingOf, strokeOf, strokesOf, type NumberedChapter, type RulerPlace } from '../src/renderer/src/strips/chapter-ruler'
import { rulerOf } from '../src/renderer/src/volumes/ruler-of'
import type { AnimeEnd, AnimeStop } from '../src/shared/anime-stop'
import type { SourceChapter } from '../src/shared/sources'
import type { Chapter, Series } from '../src/shared/types'
import { seriesVolumes } from '../src/shared/volumes'

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
/** Ends that all have their chapter: its id is its number. */
const stopAt = (...ends: (AnimeEnd | number)[]): AnimeStop => ({ ends: ends.map((end) => (typeof end === 'number' ? { chapter: end, at: String(end) } : { at: String(end.chapter), ...end })) })
const THREE = stopAt({ chapter: 63, name: 'Season 1' }, { chapter: 137, name: 'Season 2' }, { chapter: 181, page: 14, name: 'Season 3' })
const said = (stop: AnimeStop): string[] => [...animeMarks(stop).values()].map((mark) => `${mark.at}${mark.isStop ? '!' : ''} ${saidOf(mark)}`)
/** A later season is known, and nobody has written down how far it goes. */
const goesOn = ({ ends }: AnimeStop): AnimeStop => ({ ends: [...ends, { chapter: Infinity }] })

describe('what stands on it', () => {
  it('is that the anime stops, and with which season; the seasons before that are only named', () =>
    expect(said(THREE)).toEqual(['63 Anime, end of season 1', '137 Anime, end of season 2', '181! The anime stops here, season 3']))
  it('is how far it has come while it still runs', () => {
    expect(said(stopAt({ chapter: 1150, until: 'episode 1180' }))).toEqual(['1150! The anime has come this far, episode 1180'])
    expect(said(stopAt({ chapter: 90, name: 'Season 4', until: 'episode 12' }))).toEqual(['90! The anime has come this far, season 4, episode 12'])
  })
  it('keeps the name of a film and of a year as it is, and does without one', () => {
    expect(said(stopAt({ chapter: 38, name: 'Season 1' }, { chapter: 52, name: 'Reze Movie' }))).toEqual(['38 Anime, end of season 1', '52! The anime stops here, Reze Movie'])
    expect(said(stopAt({ chapter: 185, name: '1999' }, { chapter: 339, name: '2011' }))).toEqual(['185 Anime, 1999', '339! The anime stops here, 2011'])
    expect(said(stopAt(12, 24))).toEqual(['12 Anime', '24! The anime stops here'])
  })
  it('names an episode, and not the end of its season, where the anime leaves the manga in the middle of one', () => {
    expect(said(stopAt({ chapter: 15, name: 'Season 1, episode 18' }, { chapter: 29, name: '2003, episode 34' }, { chapter: 37, name: 'Episode 36' })))
      .toEqual(['15 Anime, season 1, episode 18', '29 Anime, 2003, episode 34', '37! The anime stops here, episode 36'])
    expect(plateWords([...animeMarks(stopAt({ chapter: 15, name: 'Season 1, episode 18' }, 40)).values()][0])).toEqual(['Anime, season 1, episode 18', 'Anime, season 1, episode 18', 'Anime, season 1, episode 18'])
  })
  it('does not say that it stops where a later season is known to exist', () =>
    expect(said(goesOn(THREE))).toEqual(['63 Anime, end of season 1', '137 Anime, end of season 2', '181 Anime, end of season 3']))
  it('names both where two end with one chapter', () => expect(said(stopAt({ chapter: 40, name: 'Season 2' }, { chapter: 40, name: 'Reze Movie' }))).toEqual(['40! The anime stops here, season 2 and Reze Movie']))
  it('says on the plate of a chapter as much as has room there', () => {
    const on = (stop: AnimeStop): string[][] => [...animeMarks(stop).values()].map(plateWords)
    expect(on(THREE)).toEqual([['Anime, end of season 1', 'Anime, season 1', 'Anime, season 1'], ['Anime, end of season 2', 'Anime, season 2', 'Anime, season 2'], ['The anime stops here, season 3', 'The anime stops here', 'Anime stops here']])
    expect(on(goesOn(THREE)).at(-1)).toEqual(['Anime, end of season 3', 'Anime, season 3', 'Anime, season 3'])
    expect(on(stopAt({ chapter: 1150, until: 'episode 1180' }))).toEqual([['Anime, episode 1180', 'Anime, episode 1180', 'Anime, episode 1180']])
  })
  it('has the season under it', () => expect(['63', '181'].map((at) => wordsOf(animeMarks(THREE).get(at)!))).toEqual([{ words: 'Anime', small: 'End of season 1' }, { words: 'The anime stops here', small: 'Season 3' }]))
  it('is nothing without an anime, and where the list has no such chapter; then no other season is called the last', () => {
    expect([animeMarks(null).size, animeMarks({ ends: [] }).size, animeMarks({ ends: [{ chapter: 63, name: 'Season 1' }] }).size]).toEqual([0, 0, 0])
    expect(said({ ends: [THREE.ends[0], { chapter: 137, name: 'Season 2' }] })).toEqual(['63 Anime, end of season 1'])
  })
})

/* ---------- the ruler ---------- */

const CLOTH = 66, RED = 9, WIDTHS = [583, 935, 1430, 1855]
/** The flags of a ruler so wide, and from where to where its red line goes. */
function standing(chapters: readonly NumberedChapter[], ends: number[], wide: number, place: RulerPlace | null = null) {
  const marks = animeMarks(stopAt(...ends)), ruling = rulingOf(chapters.length, wide, [2, 6]), strokes = strokesOf(chapters, ruling, place)
  const flags = flagsOn(flagsFor(chapters.map(({ number, here }) => (here ? String(number) : null)), marks), ruling, { place: strokes.place, red: RED, cloth: CLOTH }), left = strokes.place === null ? NaN : inGap(strokes.place, ruling, RED)
  return { flags, ruling, line: [left, left + RED] }
}
/** From where to where a flag reaches. */
const reach = ({ left, isBack, word }: { left: number; isBack: boolean; word?: string }): [number, number] => (word ? (isBack ? [left + 3 - CLOTH, left + 3] : [left, left + CLOTH]) : [left, left + 3])

describe('the flag on the ruler', () => {
  it.each([5, 23, 60, 159, 291, 1343, 5000])('of %i chapters stands behind its chapter, in any window', (total) => {
    const chapters = chaptersOf([[1, total]])
    for (const wide of WIDTHS) for (const last of [2, Math.ceil(total / 2), total - 1, total]) {
      const { flags: [flag, ...others], ruling } = standing(chapters, [last], wide), behind = (flag.left + (ruling.gap + 3) / 2) / ruling.step
      expect(others).toEqual([])
      expect(flag).toMatchObject({ index: last - 1, word: 'Anime' })
      expect(behind).toBeCloseTo(Math.round(behind), 6)
      expect(Math.abs(behind - edgeOf(last, ruling))).toBeLessThanOrEqual(0.5 + 1e-9)
      if (ruling.per === 1) expect(behind).toBeCloseTo(last, 6)
      const [from, to] = reach(flag)
      expect(from).toBeGreaterThanOrEqual(-3)
      expect(to).toBeLessThanOrEqual(wide + 6)
    }
  })
  it('has a small stroke for every season before it, also where they stand close together', () => {
    const { flags } = standing(chaptersOf([[1, 832]]), [173, 260, 364, 441, 489, 540], 1430)
    expect(flags.map(({ index, word }) => `${index + 1}${word ? '!' : ''}`)).toEqual(['173', '260', '364', '441', '489', '540!'])
    // Four of them in the space of one stroke: the flag stands there, and one season otherwise.
    expect(standing(chaptersOf([[1, 5000]]), [1000, 1003, 2000, 2002], 1430).flags.map(({ index, word }) => `${index + 1}${word ? '!' : ''}`)).toEqual(['1003', '2002!'])
  })
  it('is quieter where the anime goes on, or stops at a chapter that is not here', () => {
    const quiet = (stop: AnimeStop, last: number) => flagsFor(range(1, last).map(String), animeMarks(stop)).map(({ says, word, isQuiet }) => [says, word, isQuiet])
    expect(quiet(THREE, 271).at(-1)).toEqual(['The anime stops here, season 3', 'Anime', undefined])
    expect(quiet(goesOn(THREE), 271).at(-1)).toEqual(['Anime, end of season 3', 'Anime', true])
    expect(quiet(THREE, 150)).toEqual([['Anime, end of season 1', undefined, undefined], ['Anime, end of season 2', 'Anime', true]])
  })
  it('stands beside the red line where both belong behind one chapter, and at the very end before it', () => {
    const chapters = chaptersOf([[1, 291]])
    for (const wide of WIDTHS) for (const at of [40, 181, 270, 289, 290, 291]) {
      const { flags: [flag], line } = standing(chapters, [at], wide, placeAt(chapters, at)), [from, to] = reach(flag)
      expect(from >= line[1] || to <= line[0], `${at} of 291 in ${wide}: ${from} to ${to}, the red line ${line}`).toBe(true)
      expect(to).toBeLessThanOrEqual(wide + 6)
    }
  })
  it('keeps clear of a red line that stands in a broad slice, close behind the chapter or close before its end', () => {
    const chapters = chaptersOf([[1, 5]])
    for (const inside of [0, 0.005, 0.02, 0.5, 0.98, 0.995, 1]) for (const wide of WIDTHS) {
      const at = standing(chapters, [2, 3], wide, { index: 2, inside })
      for (const { left } of at.flags) expect(left >= at.line[1] || left + 3 <= at.line[0], `${inside} of chapter 3 in ${wide}: ${left}, the red line ${at.line}`).toBe(true)
      expect(at.flags[0].left < at.line[0] || inside === 0).toBe(true)
    }
  })
  it('flies away from a red line that stands near', () => {
    const chapters = chaptersOf([[1, 159]])
    expect(standing(chapters, [80], 1430, placeAt(chapters, 83)).flags[0].isBack).toBe(true)
    expect(standing(chapters, [80], 1430, placeAt(chapters, 78)).flags[0].isBack).toBe(false)
    expect(standing(chapters, [80], 1430, placeAt(chapters, 100)).flags[0].isBack).toBe(false)
    // At the very beginning there is no room for that.
    expect(standing(chapters, [2], 1430, placeAt(chapters, 4)).flags[0].isBack).toBe(false)
  })
  it('stands behind half chapters and pieces of one, and between chapters that are missing', () => {
    const halves = chaptersOf([[1, 9], 10, 10.5, [11, 20]])
    expect(standing(halves, [10], 583).flags[0].index).toBe(9)
    expect(standing(halves, [10.5], 583).flags[0].index).toBe(10)
    expect(standing(chaptersOf([[1, 15], [17, 26]], { last: 327 }), [26], 1430).flags[0].index).toBe(25)
    // Not here, so nothing is drawn.
    expect(standing(chaptersOf([[1, 15], [17, 26]], { last: 327 }), [16, 200], 1430).flags).toEqual([])
  })
  it('is meant by whoever points at its stroke, which can stand for several chapters', () => {
    const chapters = chaptersOf([[1, 291]]), { flags, ruling } = standing(chapters, [63, 137, 181], 1430)
    const at = (number: number): number | null => flaggedIn(flags, strokeOf(number - 1, ruling), ruling)
    expect(ruling.per).toBe(2)
    expect([62, 63, 64, 65].map(at)).toEqual([null, 62, 62, null])
    expect([60, 100, 137, 181, 185].map(at)).toEqual([null, null, 136, 180, null])
    const five = standing(chaptersOf([[1, 5]]), [3], 1430)
    expect(range(0, 4).map((stroke) => flaggedIn(five.flags, stroke, five.ruling))).toEqual([null, null, 2, null, null])
  })
  it('changes nothing of the numbers under it', () => {
    const chapters = chaptersOf([[127, 291]])
    expect(marksOf(chapters, rulingOf(291, 1430, [2, 6]), placeAt(chapters, 240)).map(({ text }) => text)).toEqual(['1', '127', 'You are at 240', '291'])
  })
  it('of nothing is nothing', () => {
    expect(standing([], [3], 1430).flags).toEqual([])
    expect(standing(chaptersOf([[1, 9]]), [3], 0).flags).toEqual([])
  })
})

describe('the ruler of a work in the library', () => {
  const chapter = (number: number, more: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, kind: 'zip', variants: [], ...more })
  const work = (chapters: Chapter[], more: Partial<Series> = {}): Series => ({ id: 'w', title: 'Paper Moon', rootPath: 'D:/Manga/Paper Moon', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: 1, ...more })
  it('has it behind the chapter, whatever is missing before it, with volumes and without', () => {
    for (const more of [{}, { volumeMap: [9, 11], volumeMapSource: 'manual' as const }]) {
      const series = work([...range(4, 15), ...range(17, 30)].map((n) => chapter(n)), more), { chapters, keys } = rulerOf(series, seriesVolumes(series), null, new Set())
      const flags = flagsFor(keys, animeMarks(stopAt(12, 16, 25)))
      expect(flags.map(({ index, word }) => [chapters[index].name, word])).toEqual([['12', undefined], ['25', 'Anime']])
    }
  })
})

/* ---------- a page ---------- */

const spread = (pages: (number | undefined)[], width: number, height: number) => ({ boxes: pages.map((page) => ({ page, width })), width: width * pages.length, height })
const NONE = new Set<number>()

describe('the page of a chapter', () => {
  it('is the printed one: a double page in one picture is two of them', () => {
    expect([pictureOf(14, 20, NONE), pictureOf(14, 20, new Set([3, 8])), pictureOf(3, 20, new Set([3])), pictureOf(4, 20, new Set([3])), pictureOf(21, 20, NONE), pictureOf(1, 20, NONE)]).toEqual([14, 12, 3, 3, null, 1])
  })
  it('is the last one where nobody knows it, or the chapter has not so many', () => {
    expect([pageOfMark({ page: null }, 20, NONE), pageOfMark({ page: 14 }, 20, NONE), pageOfMark({ page: 14 }, 9, NONE)]).toEqual([20, 14, 9])
  })
})

describe('the flag over a page', () => {
  it('stands in the black over a small page, on the side where the page ends', () => {
    // Read from the right: page 13 lies on the right, 14 on the left.
    const at = flagOver(spread([14, 13], 325, 468), 14, 1040, true)!
    expect(at).toMatchObject({ left: 12, top: -STANDS, stands: true, isBack: false, down: 0 })
    expect(flagOver(spread([14, 13], 325, 468), 13, 1040, true)!.left).toBe(337)
    expect(flagOver(spread([13, 14], 325, 468), 14, 1040, false)).toMatchObject({ left: 638, isBack: true })
  })
  it('hangs over the edge of a page that is as high as the window, and goes down while the controls would cover it', () =>
    expect(flagOver(spread([14, 13], 700, 1000), 14, 1000, true)).toEqual({ left: 12, top: 0, high: HANGS, wide: 676, isBack: false, stands: false, down: 68 }))
  it('covers as little of the page as it can, never more than a finger, and never leaves the window', () => {
    for (let height = 300; height <= 1400; height += 7) {
      const at = flagOver(spread([14, 13], 500, height), 14, 1000, true)!, black = Math.max(0, (1000 - height) / 2)
      expect(at.top + at.high).toBeLessThanOrEqual(HANGS)
      expect(at.top + at.high).toBeGreaterThanOrEqual(0)
      if (black >= 4) expect(black + at.top).toBeGreaterThanOrEqual(4)
      expect(at.stands).toBe(black >= STANDS + 4)
    }
  })
  it('is there on its own spread alone, and not before it is known how many pages there are', () => {
    const [mark] = [...animeMarks(stopAt({ chapter: 181, page: 14 })).values()]
    expect(flagOnSpread(mark, spread([12, 11], 700, 1000), 20, NONE, 1000, true)).toBeNull()
    expect(flagOnSpread(mark, spread([14, 13], 700, 1000), 20, NONE, 1000, true)).not.toBeNull()
    expect(flagOnSpread({ ...mark, page: null }, spread([undefined, 20], 700, 1000), 20, NONE, 1000, true)?.left).toBe(712)
    expect([flagOnSpread(undefined, spread([14], 700, 1000), 20, NONE, 1000, true), flagOnSpread(mark, null, 20, NONE, 1000, true), flagOnSpread(mark, spread([14], 700, 1000), 0, NONE, 1000, true)]).toEqual([null, null, null])
  })
})

describe('chapters that are read downwards', () => {
  const marks = animeMarks(THREE), at = (mark: AnimeMark | undefined): string | undefined => mark?.at
  it('have it in the line behind the chapter', () => {
    const { above, over } = animeInStrip(marks, '64', '63', false)
    expect([at(above), at(over)]).toEqual(['63', undefined])
    expect(animeInStrip(marks, '63', '62', false)).toEqual({})
    expect(animeInStrip(marks, '1', undefined, true)).toEqual({})
  })
  it('have it over its page where they are pages; the pieces of a strip are none', () => {
    expect([at(animeInStrip(marks, '181', '180', false).over), at(animeInStrip(marks, '182', '181', false).above)]).toEqual(['181', undefined])
    expect([at(animeInStrip(marks, '181', '180', true).over), at(animeInStrip(marks, '182', '181', true).above)]).toEqual([undefined, '181'])
  })
})

/* ---------- a list ---------- */

describe('the list of chapters in the reader', () => {
  it('leaves the rows in place until the next visit when the answer comes late', async () => {
    const chapters = ['1', '2'].map((id) => ({ id, label: id, read: false }))
    const props = { chapters, current: '2', previous: '1', next: null, left: null, onOpen() {}, onClose() {} }
    const anime = animeMarks(stopAt(1))
    type Panel = (input: typeof props & { anime: typeof anime }) => ReactElement
    const { ChapterPanel } = await vi.importActual<{ ChapterPanel: Panel }>('../src/renderer/src/reader/ChapterPanel')
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
    // Draw the same panel twice, before and after the answer.
    function Waiting() {
      const [ready, setReady] = useState(false)
      const panel = ChapterPanel({ ...props, anime: ready ? anime : animeMarks(null) })
      if (!ready) { clock.mockReturnValue(1000); setReady(true) }
      return panel
    }
    try {
      expect(renderToStaticMarkup(createElement(Waiting))).not.toContain('anime-line')
      expect(renderToStaticMarkup(createElement(ChapterPanel, { ...props, anime }))).toContain('anime-line')
    } finally { clock.mockRestore() }
  })
})

describe('the list of chapters on the page of a site', () => {
  const own = range(1, 60).filter((n) => n !== 40).map((number): SourceChapter => ({ url: String(number), title: `${number} - The name of ${number}`, number, dateText: null }))
  function facts(read: number | undefined, stop: AnimeStop) {
    const line = lineOf(own), series = { title: 'x', chapters: own.map(({ number, url }): Chapter => ({ key: String(number), number: number!, label: `Chapter ${number}`, file: url, variants: [], pageCount: 20 })) }
    const standing = read === undefined ? null : standingOf({ series, progress: { chapterKey: String(read), page: 20, variant: null, updatedAt: 1 }, read: new Set(range(1, read).map(String)) }, line)
    return { line: readUpTo(line, standing?.place ?? null), standing, anime: animeMarks(stop) }
  }
  const shown = (rows: ListRow[]): string => rows.map((row) => (row.kind === 'place' ? '|' : row.kind === 'anime' ? `<${row.mark.isStop ? 'stops' : 'season'}>` : row.kind === 'volume' ? '[]' : row.kind === 'gap' ? `(${row.first})` : row.number)).join(' ')
  it('has a line behind the chapter, before the red one where both stand there', () => {
    expect(shown(rowsAround(facts(20, stopAt(18, 20)), null).rows)).toBe('18 <season> 19 20 <stops> | 21 22 23 24 25 26 27')
    expect(shown(rowsAround(facts(20, stopAt(18, 23)), null).rows)).toBe('18 <season> 19 20 | 21 22 23 <stops> 24 25 26 27')
  })
  it('keeps it behind that chapter with the newest first', () => {
    const rows = shown(allRows(facts(undefined, stopAt(30)), true))
    expect(rows).toContain('32 31 <stops> 30 29')
    expect(shown(allRows(facts(undefined, stopAt(30))))).toContain('29 30 <stops> 31 32')
  })
  it('has it at the very end, before what is missing, and not among what was looked for', () => {
    expect(shown(allRows(facts(undefined, stopAt(60)))).endsWith('59 60 <stops>')).toBe(true)
    expect(shown(allRows(facts(undefined, stopAt(39))))).toContain('39 <stops> (40) 41')
    expect(shown(rowsFound(facts(undefined, stopAt(30)), '30'))).toBe('30')
  })
  it('without an anime is what it was', () => expect(shown(rowsAround(facts(20, { ends: [] }), null).rows)).toBe('18 19 20 | 21 22 23 24 25 26 27'))
})

describe('after the anime', () => {
  const list = (...numbers: (number | null)[]) => numbers.map((number, index) => ({ id: number === null ? `extra ${index}` : String(number), number }))
  const whole = list(...range(1, 200)), index = (number: number): number => number - 1
  it('one goes on with the next chapter, or at the page it ends on', () => {
    expect(afterAnime(whole, animeMarks(stopAt(63, 181)), null)).toEqual({ id: '182', page: 1 })
    expect(afterAnime(whole, animeMarks(THREE), null)).toEqual({ id: '181', page: 14 })
    expect(afterAnime(list(...range(1, 181), 181.5, 182), animeMarks(stopAt(181)), null)).toEqual({ id: '181.5', page: 1 })
    expect(afterAnime(list(...range(1, 181), null, 182), animeMarks(stopAt(181)), null)).toEqual({ id: '182', page: 1 })
  })
  it('is for whoever has not come so far', () => {
    const marks = animeMarks(stopAt(63, 181))
    expect([index(1), index(180)].map((reached) => afterAnime(whole, marks, reached)?.id)).toEqual(['182', '182'])
    expect([index(181), index(182), index(200)].map((reached) => afterAnime(whole, marks, reached))).toEqual([null, null, null])
  })
  it('is nothing where nothing follows, the next chapter is missing, or the anime goes on', () => {
    expect(afterAnime(list(...range(1, 181)), animeMarks(stopAt(181)), null)).toBeNull()
    expect(afterAnime(list(...range(1, 181), 190), animeMarks(stopAt(181)), null)).toBeNull()
    expect(afterAnime(whole, animeMarks(goesOn(stopAt(63, 181))), null)).toBeNull()
    expect(afterAnime(whole, animeMarks({ ends: [{ chapter: 63, at: '63' }, { chapter: 300 }] }), null)).toBeNull()
    expect(afterAnime(whole, animeMarks(null), null)).toBeNull()
  })
})

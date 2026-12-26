/** In which chapter of a list the ends of an anime stand. A wrong place is worse than none. */
import { describe, expect, it } from 'vitest'
import { standIn, type NamedChapter } from '../src/shared/anime-places'
import type { AnimeStop } from '../src/shared/anime-stop'

const STOP: AnimeStop = { ends: [{ chapter: 63, name: 'Season 1' }, { chapter: 137, name: 'Season 2' }, { chapter: 181, page: 14, name: 'Season 3' }] }
/** A webtoon whose entry counts by its own seasons. */
const BY_SEASON: AnimeStop = { ends: [{ season: 1, chapter: 78, name: 'Season 1' }, { season: 2, chapter: 110, name: 'Season 2' }] }
const chapter = (number: number | null, words = `Chapter ${number}`, id = words): NamedChapter => ({ id, number, words })
const run = (from: number, to: number, words = (number: number): string => `Chapter ${number}`): NamedChapter[] => Array.from({ length: to - from + 1 }, (_, index) => chapter(from + index, words(from + index)))
const places = (stop: AnimeStop, chapters: NamedChapter[], title?: string): (string | null)[] => standIn(stop, chapters, title).ends.map(({ at }) => at ?? null)

describe('the place of an end in a list', () => {
  it('is the chapter with its number', () => {
    expect(places(STOP, run(1, 271))).toEqual(['Chapter 63', 'Chapter 137', 'Chapter 181'])
    expect(standIn(STOP, run(1, 271)).ends[2]).toEqual({ chapter: 181, page: 14, name: 'Season 3', at: 'Chapter 181' })
  })
  it('is nowhere when the list does not have that chapter, and no other end takes its place', () => {
    const stop = standIn(STOP, [...run(1, 100), ...run(120, 150)])
    expect(stop.ends.map(({ at }) => at)).toEqual(['Chapter 63', 'Chapter 137', undefined])
    // It still is the last one: whoever draws the list must not call another one so.
    expect(stop.ends.at(-1)?.chapter).toBe(181)
    expect(places(STOP, run(1, 180))).toEqual(['Chapter 63', 'Chapter 137', null])
    expect(places(STOP, [])).toEqual([null, null, null])
    // The same for an anime that goes on, nobody knows how far.
    expect(standIn({ ends: [...STOP.ends, { chapter: Infinity }] }, run(1, 271)).ends.at(-1)).toEqual({ chapter: Infinity })
  })
  it('is behind the last piece of a chapter that is there in pieces, and forgets the page', () => {
    const pieces = [...run(1, 180), chapter(181.1), chapter(181.2), chapter(181.5, 'Extra'), ...run(182, 200)]
    expect(standIn(STOP, pieces).ends[2]).toEqual({ chapter: 181, name: 'Season 3', at: 'Chapter 181.2' })
    // An extra alone is not that chapter.
    expect(places(STOP, [...run(1, 180), chapter(181.5), ...run(182, 200)])).toEqual(['Chapter 63', 'Chapter 137', null])
  })
  it('is the last of several translations of one chapter, and extras without a number do not matter', () => {
    const list = [...run(1, 63), chapter(63, 'Chapter 63 (another group)'), chapter(null, 'Special'), ...run(64, 200)]
    expect(places(STOP, list)).toEqual(['Chapter 63 (another group)', 'Chapter 137', 'Chapter 181'])
  })
  it('is nowhere on a shelf of whole volumes: volume 63 is not chapter 63', () =>
    expect(places(STOP, run(1, 200, (number) => `Volume ${number}`))).toEqual([null, null, null]))
})

describe('a list that counts anew', () => {
  const seasons = [...run(0, 78, (number) => `S1 - Chapter ${number}`), ...run(1, 337, (number) => `S2 - Chapter ${number}`), ...run(1, 230, (number) => `S3 - Chapter ${number}`)]
  it('has a place where both say the season', () => {
    expect(places(BY_SEASON, seasons)).toEqual(['S1 - Chapter 78', 'S2 - Chapter 110'])
    expect(places(BY_SEASON, seasons.slice(0, 79 + 100))).toEqual(['S1 - Chapter 78', null])
  })
  it('has none for an end whose season nobody says', () => {
    expect(places(STOP, seasons)).toEqual([null, null, null])
    // The numbers fall, or many of them are there twice, and no word says why.
    expect(places(STOP, [...run(1, 200), ...run(1, 200, (number) => `Part two ${number}`)])).toEqual([null, null, null])
    expect(places(STOP, run(1, 200).flatMap((one) => [one, chapter(one.number, `Another ${one.number}`)]))).toEqual([null, null, null])
  })
  it('has only the first season where the list goes on without a break', () => expect(places(BY_SEASON, run(0, 600))).toEqual(['Chapter 78', null]))
  it('has only its own season where the site keeps each by itself', () => {
    expect(places(BY_SEASON, run(1, 337), 'Tower of God S2')).toEqual([null, 'Chapter 110'])
    expect(places(BY_SEASON, run(1, 230), 'Tower of God Season 3')).toEqual([null, null])
    expect(places(STOP, run(1, 200), 'A Work S2')).toEqual([null, null, null])
  })
})

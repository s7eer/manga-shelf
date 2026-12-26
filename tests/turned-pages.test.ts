import { describe, expect, it } from 'vitest'
import { hasCutScans } from '../src/shared/spreads'
import { pairFacts, withFacts } from '../src/shared/page-facts'
import { allTurned, asTurn, isAcross, readTurned, seenFacts, seenSides, seenWide, turnAt, turnBox, turnBoxBack, turnSize, withTurn, type Turn } from '../src/shared/turned-pages'
import { isLineAt, keptLine, linesAsKept, linesAsSeen } from '../src/renderer/src/translate/turned-lines'
import { planMove } from '../src/shared/move-work'
import type { Box } from '../src/shared/translate'
import type { Chapter, Library, Series } from '../src/shared/types'

const TURNS: Turn[] = [0, 1, 2, 3]
const chapter = (more: Partial<Chapter>): Chapter => ({ key: '4', number: 4, label: 'Chapter 4', file: 'Chapter 4', kind: 'images', variants: [], ...more })
const near = (one: Box, two: Box): void => one.forEach((part, at) => expect(part).toBeCloseTo(two[at], 12))

describe('sizes and places on a turned page', () => {
  it('a page on its side is as wide as it was tall', () => {
    expect(TURNS.map((turn) => turnSize({ width: 700, height: 1000 }, turn))).toEqual([{ width: 700, height: 1000 }, { width: 1000, height: 700 }, { width: 700, height: 1000 }, { width: 1000, height: 700 }])
    expect(TURNS.map(isAcross)).toEqual([false, true, false, true])
  })
  it('the upper left corner goes round to the right', () => {
    const corner: Box = [0, 0, 0.1, 0.2]
    near(turnBox(corner, 0), [0, 0, 0.1, 0.2])
    near(turnBox(corner, 1), [0.8, 0, 1, 0.1])
    near(turnBox(corner, 2), [0.9, 0.8, 1, 1])
    near(turnBox(corner, 3), [0, 0.9, 0.2, 1])
  })
  it('there and back is the same place, and four quarters are none', () => {
    const box: Box = [0.13, 0.27, 0.41, 0.33]
    for (const turn of TURNS) {
      near(turnBoxBack(turnBox(box, turn), turn), box)
      near(turnBox(turnBoxBack(box, turn), turn), box)
      const [l, t, r, b] = turnBox(box, turn)
      expect(r > l && b > t).toBe(true)
    }
    let round = box
    for (let count = 0; count < 4; count++) round = turnBox(round, 1)
    near(round, box)
    expect([asTurn(-1), asTurn(4), asTurn(5), asTurn(-6)]).toEqual([3, 0, 1, 2])
  })
})

describe('the kept value', () => {
  it('is one digit for each page, and nothing while no page is turned', () => {
    expect(withTurn(undefined, 5, 2, 1)).toBe('01000')
    expect(withTurn('01000', 5, 5, 3)).toBe('01003')
    expect(withTurn('01000', 5, 2, 0)).toBe('')
    expect([allTurned(4, 2), allTurned(4, 0)]).toEqual(['2222', ''])
    // One page of a chapter that is turned as a whole.
    expect(withTurn('2222', 4, 1, 0)).toBe('0222')
    expect([1, 2, 3, 9].map((page) => turnAt('013', page))).toEqual([0, 1, 3, 0])
    expect(turnAt(undefined, 1)).toBe(0)
  })
  it('a damaged one means "not turned"', () => {
    expect([undefined, null, 7, '', '0000', '01x0', '4000', '-100', ['1'], '01\n'].map((raw) => readTurned(raw, 4))).toEqual(Array(10).fill(undefined))
    expect(readTurned('0100', 4)).toBe('0100')
    expect(readTurned('0100', 5)).toBeUndefined()
    expect(withTurn('0100', 5, 1, 2)).toBe('20000')
  })
  it('stays with the chapter as long as it has as many pages', () => {
    const known = withFacts(chapter({ pageCount: 4, widePages: [2], sides: 'L-RL' }), { pageCount: 4, turned: '0020' })
    expect(known).toMatchObject({ pageCount: 4, widePages: [2], sides: 'L-RL', turned: '0020' })
    expect(withFacts(known, { pageCount: 4 })).toBe(known)
    expect(pairFacts(known)).toEqual({ sides: 'L-RL', turned: '0020' })
    expect('turned' in withFacts(known, { turned: '' })).toBe(false)
    expect('turned' in withFacts(known, { pageCount: 5 })).toBe(false)
    expect('turned' in withFacts(known, { turned: '01' })).toBe(false)
    // Carried along without a number of pages, it is looked at when that is known.
    expect(withFacts(chapter({ turned: '0020' }), { pageCount: 4 }).turned).toBe('0020')
    expect('turned' in withFacts(chapter({ turned: '0020' }), { pageCount: 6 })).toBe(false)
  })
})

describe('what is known of a chapter, as its pages are seen', () => {
  it('a tall page on its side is wide, and a wide scan becomes a page', () => {
    expect([...seenWide(new Set([3]), '10103')].sort()).toEqual([1, 5])
    expect([...seenWide(new Set([3]), '02200')]).toEqual([3])
    const wide = new Set([3])
    expect(seenWide(wide, undefined)).toBe(wide)
    // A square one is wide neither way.
    expect([...seenWide(new Set(), '1000', () => ({ width: 1000, height: 1000 }))]).toEqual([])
  })
  it('upside down the margins say the opposite, and on its side nothing', () => {
    expect(seenSides('LR-?LR', '222201')).toBe('RL-?L-')
    expect(seenSides('LR', undefined)).toBe('LR')
  })
  it('the facts themselves stay as they are', () => {
    const facts = { pageCount: 3, widePages: [2], sides: 'L-R', turned: '012' }
    expect(seenFacts(facts)).toEqual({ ...facts, widePages: [], sides: 'L-L' })
    expect(facts.widePages).toEqual([2])
    const plain = { pageCount: 3, widePages: [2], sides: 'L-R' }
    expect(seenFacts(plain)).toBe(plain)
    const other = { ...plain, turned: '01' }
    expect(seenFacts(other)).toBe(other)
  })
  it('a chapter that lay upside down does not tell the others that their fold is cut off', () => {
    // Of pages that count back from the double page and on from it, the right ones first.
    const upright = { pageCount: 7, widePages: [4], sides: 'LRL-RLR' }, asInFile = { ...upright, sides: 'RLR-LRL' }
    expect(hasCutScans([upright], true)).toBe(false)
    expect(hasCutScans([asInFile], true)).toBe(true)
    expect(hasCutScans([seenFacts({ ...asInFile, turned: '2222222' })], true)).toBe(false)
  })
})

describe('the lines of a translation', () => {
  const kept = [{ text: 'one', box: [0.1, 0.1, 0.30000000000000004, 0.2] as Box }, { text: 'two', box: [0.5, 0.7, 0.9, 0.8] as Box, mended: true as const }]
  it('are seen from top to bottom, and know the line they came from', () => {
    expect(linesAsSeen(kept, 0)).toBe(kept)
    const seen = linesAsSeen(kept, 2)
    expect(seen.map(({ text }) => text)).toEqual(['two', 'one'])
    expect(seen[0].mended).toBe(true)
    // The same list again: another one would be lettered again.
    expect(linesAsSeen(kept, 2)).toBe(seen)
    expect(linesAsSeen(kept, 1)).not.toBe(seen)
    expect(keptLine(seen[1])).toBe(kept[0])
    expect(isLineAt(seen[1], kept[0].box)).toBe(true)
    expect(isLineAt(seen[0], kept[0].box)).toBe(false)
    expect(keptLine(kept[0])).toBe(kept[0])
  })
  it('go back to their places in the file', () => {
    for (const turn of TURNS) linesAsKept(kept.map((line) => ({ ...line, box: turnBox(line.box, turn) })), turn).forEach((line, at) => near(line.box, kept[at].box))
  })
})

describe('a work that goes to another site', () => {
  const [from, to] = ['https://one.example/work', 'https://two.example/work']
  const series = (chapters: Chapter[]): Series => ({
    id: 'work', title: 'Work', rootPath: from, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters,
    web: { sourceId: 'one', url: from, thumbnail: null } as unknown as Series['web']
  })
  const library = (chapters: Chapter[]): Library => ({ version: 1, series: [series(chapters)], progress: {}, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 } } as unknown as Library)
  const there = (number: number) => ({ url: `${to}/${number}`, number, title: '', date: null })
  const moved = (pages: Record<string, number>) => planMove(library([1, 2, 3].map((number) => chapter({ key: String(number), number, label: `Chapter ${number}`, file: `${from}/${number}`, kind: undefined, pageCount: 4, ...(number === 2 ? { turned: '2222' } : {}) }))),
    { from, to: { sourceId: 'two', url: to, title: 'Work', chapters: [3, 2, 1].map(there) } as never, pages })!.series.chapters.map((entry) => entry.turned)
  it('takes its turned pages along, unless the chapter has another number of pages there', () => {
    expect(moved({ [`${to}/2`]: 4 })).toEqual([undefined, '2222', undefined])
    expect(moved({})).toEqual([undefined, '2222', undefined])
    expect(moved({ [`${to}/2`]: 5 })).toEqual([undefined, undefined, undefined])
  })
})

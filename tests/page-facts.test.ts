import { describe, expect, it } from 'vitest'
import { pairFacts, stillHolds, withFacts, withKnownFacts } from '../src/shared/page-facts'
import type { Chapter } from '../src/shared/types'

const chapter = (more: Partial<Chapter>): Chapter => ({ key: '4', number: 4, label: 'Chapter 4', file: 'Chapter 4', kind: 'images', variants: [], ...more })
const page = { width: 700, height: 1000 }
const joined = { width: 1400, height: 1000 }

describe('what was counted, and the file as it is now', () => {
  it('holds while the file has as many pages as then', () => {
    expect(stillHolds({ pageCount: 3, widePages: [2] }, 3)).toBe(true)
    expect(stillHolds({ pageCount: 3, widePages: [2] }, 3, [page, joined, page])).toBe(true)
  })
  it('does not hold when pages came or went: a folder that was still being filled, another file of the same name', () => {
    expect(stillHolds({ pageCount: 4, widePages: [] }, 20)).toBe(false)
    expect(stillHolds({ pageCount: 9, widePages: [] }, 4)).toBe(false)
  })
  it('does not hold when as many pages have other shapes', () => {
    expect(stillHolds({ pageCount: 3, widePages: [] }, 3, [page, joined, page])).toBe(false)
    expect(stillHolds({ pageCount: 3, widePages: [2] }, 3, [page, page, page])).toBe(false)
  })
  it('a page whose size cannot be read proves nothing', () => {
    expect(stillHolds({ pageCount: 3, widePages: [2] }, 3, [page, {}, page])).toBe(true)
  })
  it('nothing holds that was never counted to its end', () => {
    expect(stillHolds({}, 3)).toBe(false)
    expect(stillHolds({ pageCount: 3 }, 3)).toBe(false)
  })
})

describe('keeping what was counted', () => {
  it('is the same chapter when all of it was known', () => {
    const known = chapter({ pageCount: 3, widePages: [2] })
    expect(withFacts(known, { pageCount: 3 })).toBe(known)
    expect(withFacts(known, { pageCount: 3, widePages: [2] })).toBe(known)
    expect(withFacts(known, {})).toBe(known)
  })
  it('puts in what is new', () => {
    expect(withFacts(chapter({}), { pageCount: 3 })).toMatchObject({ key: '4', pageCount: 3 })
    expect(withFacts(chapter({ pageCount: 3 }), { widePages: [2] })).toMatchObject({ pageCount: 3, widePages: [2] })
  })
  it('another number of pages: which of them are wide is not known any more', () => {
    const now = withFacts(chapter({ pageCount: 4, widePages: [2] }), { pageCount: 20 })
    expect(now.pageCount).toBe(20)
    expect('widePages' in now).toBe(false)
    expect(withFacts(chapter({ pageCount: 4, widePages: [2] }), { pageCount: 20, widePages: [7] })).toMatchObject({ pageCount: 20, widePages: [7] })
  })
  it('how the pages lie goes along with them, and is gone with them', () => {
    const known = withFacts(chapter({ pageCount: 4, widePages: [] }), { sides: 'LRL-', pairedFrom: [1] })
    expect(known).toMatchObject({ pageCount: 4, widePages: [], sides: 'LRL-', pairedFrom: [1] })
    expect(withFacts(known, { pageCount: 4, sides: 'LRL-' })).toBe(known)
    expect(withFacts(known, { widePages: [2] })).toMatchObject({ widePages: [2], sides: 'LRL-', pairedFrom: [1] })
    const back = withFacts(known, { pairedFrom: [] })
    expect('pairedFrom' in back).toBe(false)
    expect(back.sides).toBe('LRL-')
    expect(withFacts(back, { pairedFrom: [] })).toBe(back)
    const other = withFacts(known, { pageCount: 5 })
    expect(['widePages', 'sides', 'pairedFrom'].filter((name) => name in other)).toEqual([])
    expect(pairFacts({ pageCount: 4, sides: '', pairedFrom: [] })).toEqual({})
  })
})

describe('what is known of the same pages in another place', () => {
  const known = { pageCount: 3, widePages: [2], sides: 'rlr', pairedFrom: [2], turned: '010' }
  it('comes along whole where nothing was counted yet', () => {
    expect(withKnownFacts(chapter({}), known)).toEqual(chapter(known))
  })
  it('adds only what somebody shifted or turned, and only for as many pages', () => {
    expect(withKnownFacts(chapter({ pageCount: 3 }), known)).toEqual(chapter({ pageCount: 3, pairedFrom: [2], turned: '010' }))
    const other = chapter({ pageCount: 4 }), own = chapter({ pageCount: 3, pairedFrom: [3], turned: '200' })
    expect(withKnownFacts(other, known)).toBe(other)
    expect(withKnownFacts(own, known)).toBe(own)
  })
  it('is the same chapter when there is nothing to add', () => {
    const file = chapter({ pageCount: 3 })
    expect(withKnownFacts(file, undefined)).toBe(file)
    expect(withKnownFacts(file, { turned: '010' })).toBe(file)
    expect(withKnownFacts(file, { pageCount: 3 })).toBe(file)
  })
})

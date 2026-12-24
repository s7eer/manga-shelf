import { describe, expect, it } from 'vitest'
import { STRIP_WIDTH, pageView, readWorkView, stripFromShapes } from '../src/shared/work-view'
import type { ReaderPrefs } from '../src/shared/types'

const shapes = (...lengths: number[]) => lengths.map((length) => ({ width: 100, height: length * 100 }))
const all: ReaderPrefs = { mode: 'spread', fit: 'original', zoom: 1.19 }

describe('the view of a work', () => {
  it('starts from the setting for all works', () => {
    expect(pageView(undefined, all, false)).toEqual({ mode: 'spread', fit: 'original', zoom: 1.19, strip: false, stripWidth: STRIP_WIDTH })
  })
  it('a strip opens as one by itself, whatever the setting for all is', () => {
    expect(pageView(undefined, all, true)).toMatchObject({ mode: 'vertical', strip: true, stripWidth: 800 })
  })
  it('what was chosen for the work is stronger than what it looks like', () => {
    expect(pageView({ mode: 'spread' }, all, true).mode).toBe('spread')
    expect(pageView({ strip: false }, all, true)).toMatchObject({ mode: 'spread', strip: false })
    expect(pageView({ strip: true }, all, false)).toMatchObject({ mode: 'vertical', strip: true })
    expect(pageView({ zoom: 2 }, all, false)).toMatchObject({ mode: 'spread', fit: 'original', zoom: 2 })
  })
})

describe('reading a view from a saved library', () => {
  it('keeps what it knows and drops the rest', () => {
    expect(readWorkView({ mode: 'vertical', fit: 'width', zoom: 1.5, strip: true, stripWidth: 900, more: 1 }))
      .toEqual({ mode: 'vertical', fit: 'width', zoom: 1.5, strip: true, stripWidth: 900 })
    expect(readWorkView({ mode: 'webtoon', fit: 'cover', zoom: 90, strip: 'yes', stripWidth: 'wide' })).toBeUndefined()
    expect(readWorkView({ mode: 'spread', zoom: Number.NaN, stripWidth: 99_999 })).toEqual({ mode: 'spread', stripWidth: 4000 })
    for (const none of [undefined, null, 'spread', 3, []]) expect(readWorkView(none)).toBeUndefined()
  })
})

describe('telling a strip from pages by the shapes of the pictures', () => {
  it('needs a few of them', () => {
    expect(stripFromShapes([])).toBeNull()
    expect(stripFromShapes([undefined, undefined, undefined, undefined])).toBeNull()
    expect(stripFromShapes([...shapes(2.4), undefined, undefined, undefined])).toBeNull()
    expect(stripFromShapes(shapes(2.6))).toBe(true)
  })
  it('one endless picture is enough', () => {
    expect(stripFromShapes([...shapes(48), undefined, undefined, undefined, undefined, undefined])).toBe(true)
  })
  it('pieces of different length are a strip', () => {
    expect(stripFromShapes(shapes(3.75, 1.75, 3.1, 0.75, 2.1, 3.6, 1.1, 2.75))).toBe(true)
    expect(stripFromShapes(shapes(11.2, 11.2, 5))).toBe(true)
  })
  it('one tall page does not make a manga a strip (JoJo part 8, chapter 51 has one of 557 x 1400)', () => {
    expect(stripFromShapes(shapes(1.45, 1.45, 1.45, 2.51, 1.45, 1.45, 0.72, 1.45, 1.45, 1.45))).toBe(false)
    expect(stripFromShapes(shapes(2.3, 1.45, 1.45))).toBe(false)
    expect(stripFromShapes(shapes(...Array(18).fill(1.45), 7.5))).toBe(false)
  })
  it('one tall picture among the first few is looked past: a chapter often begins with the notice of a group', () => {
    const notice = shapes(2.99, 1.45, 1.45)
    expect(stripFromShapes([...notice, undefined, undefined, undefined, undefined])).toBeNull()
    expect(stripFromShapes([...notice, ...shapes(1.45, 1.45, 1.45), undefined])).toBe(false)
    expect(stripFromShapes([...notice, ...shapes(3.2), undefined, undefined])).toBe(true)
    // A chapter that has no more pictures than these is judged by them.
    expect(stripFromShapes(shapes(2.99, 1.2))).toBe(true)
  })
  it('pieces of 800 x 1280 look like pages: there the kind of the work has to say it', () => {
    expect(stripFromShapes(shapes(1.6, 1.6, 1.6, 1.6))).toBe(false)
  })
})

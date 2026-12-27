import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OpenBookStore } from '../src/main/open-book'
import { OPEN_BOOK_MAX_BYTES, isBookAt, openBookKeyFor, readOpenBook } from '../src/shared/open-book'
import { pageBelow, placeOf, type Shape } from '../src/renderer/src/home/page-below'

const pages = { key: 'chapter 3, page 10', latest: new Uint8Array([1, 2, 3]), earlier: new Uint8Array([4, 5]), next: new Uint8Array([6]) }

describe('the open book on Home', () => {
  let directory: string
  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'manga-open-book-')) })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))

  it('keeps the pages of each work, one file for each', async () => {
    const store = new OpenBookStore(directory)
    expect(await store.load('usogui')).toBeNull()
    await store.save('usogui', pages)
    await store.save('usogui', { ...pages, key: 'chapter 3, page 1', earlier: null, next: null })
    await store.save('../../berserk', pages)
    expect(await store.load('usogui')).toEqual({ key: 'chapter 3, page 1', latest: pages.latest, earlier: null, next: null })
    expect(await store.load('../../berserk')).toEqual(pages)
    expect(readdirSync(directory)).toHaveLength(2)
  })
  it('keeps only the works read last', async () => {
    const store = new OpenBookStore(directory)
    for (let n = 0; n < 26; n++) await store.save(`work ${n}`, pages)
    expect(readdirSync(directory)).toHaveLength(24)
    expect(await store.load('work 25')).toEqual(pages)
  })
  it('is known by the page it shows, however that was lettered', () => {
    const at = ['c4', 'https://a.test/4'] as const, key = openBookKeyFor(...at, 4, true, null, 'words')
    expect(isBookAt(key, ...at, 4)).toBe(true)
    // Kept by a version that lettered otherwise.
    expect(isBookAt(key.replace(/^\[\d+/, '[1'), ...at, 4)).toBe(true)
    expect([isBookAt(openBookKeyFor(...at, 40, true), ...at, 4), isBookAt(key, 'c5', at[1], 4), isBookAt(key, at[0], 'https://a.test/5', 4)]).toEqual([false, false, false])
  })
  it('refuses what is not a page, and survives a damaged file', async () => {
    const store = new OpenBookStore(directory)
    await expect(store.save('a', { ...pages, latest: null })).rejects.toThrow()
    await expect(store.save('', pages)).rejects.toThrow()
    expect(readOpenBook({ ...pages, latest: new Uint8Array(OPEN_BOOK_MAX_BYTES + 1) })).toBeNull()
    expect(readOpenBook({ ...pages, earlier: 'x' })).toBeNull()
    expect(readOpenBook({ ...pages, next: 'x' })).toBeNull()
    // Kept by a version that had no next page.
    expect(readOpenBook({ key: 'k', latest: pages.latest, earlier: null })).toEqual({ key: 'k', latest: pages.latest, earlier: null, next: null })
    await store.save('a', pages)
    writeFileSync(join(directory, readdirSync(directory)[0]), '{"key"')
    expect(await store.load('a')).toBeNull()
  })
})

describe('the page under the one that lifts', () => {
  const PLAIN: Shape = { width: 1000, height: 1500 }
  const DOUBLE: Shape = { width: 2000, height: 1500 }
  const strip = (pages: number): Shape => ({ width: 800, height: 1200 * pages })
  /** The page below, for a chapter of plain pages with a few of another shape. */
  const below = (page: number, { others = {}, ...open }: { others?: Record<number, Shape>; count?: number; rtl?: boolean; facing?: boolean } = {}) =>
    pageBelow({ page, count: 20, rtl: true, facing: true, ...open }, async (number) => others[number] ?? PLAIN)

  it('is the one a turn in the reader uncovers: the next page is on the back of the leaf', async () => {
    expect(await below(6)).toEqual({ page: 8, part: 'whole' })
    expect(await below(6, { rtl: false })).toEqual({ page: 8, part: 'whole' })
  })
  it('is the very next page when pages are read one at a time', async () => expect(await below(6, { facing: false })).toEqual({ page: 7, part: 'whole' }))
  it('is the half of a double page that lies on that side', async () => {
    expect(await below(6, { others: { 7: DOUBLE } })).toEqual({ page: 7, part: 'left' })
    expect(await below(6, { others: { 7: DOUBLE }, rtl: false })).toEqual({ page: 7, part: 'right' })
  })
  it('is the next page when that one stands alone', async () => {
    expect(await below(6, { others: { 8: DOUBLE } })).toEqual({ page: 7, part: 'whole' })
    expect(await below(19)).toEqual({ page: 20, part: 'whole' })
  })
  it('goes on down a strip, then to the next one', async () => {
    expect(await below(2, { others: { 2: strip(5) } })).toEqual({ page: 2, part: 'third' })
    expect(await below(2, { others: { 2: strip(2), 3: strip(5) } })).toEqual({ page: 3, part: 'first' })
  })
  it('is left to the next chapter at the end', async () => expect(await below(20)).toBeNull())
})

describe('a part of a page', () => {
  it('is half of a double page, or a stretch of a strip as high as a book page', () => {
    expect(placeOf('whole', { width: 800, height: 1200 })).toEqual([0, 0, 1, 1])
    expect(placeOf('left', { width: 1600, height: 1200 })).toEqual([0, 0, 0.5, 1])
    expect(placeOf('right', { width: 1600, height: 1200 })).toEqual([0.5, 0, 1, 1])
    expect(placeOf('first', { width: 800, height: 12000 })).toEqual([0, 0, 1, 0.1])
    expect(placeOf('second', { width: 800, height: 12000 })).toEqual([0, 0.1, 1, 0.2])
  })
  it('never ends below the page', () => {
    expect(placeOf('third', { width: 800, height: 3000 })).toEqual([0, 0.6, 1, 1])
    expect(placeOf('third', { width: 800, height: 1000 })).toEqual([0, 0, 1, 1])
  })
})

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OpenBookStore } from '../src/main/open-book'
import { OPEN_BOOK_MAX_BYTES, readOpenBook } from '../src/shared/open-book'

const pages = { key: 'chapter 3, page 10', latest: new Uint8Array([1, 2, 3]), earlier: new Uint8Array([4, 5]) }

describe('the open book on Home', () => {
  let directory: string
  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'manga-open-book-')) })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))

  it('keeps the pages of each work, one file for each', async () => {
    const store = new OpenBookStore(directory)
    expect(await store.load('usogui')).toBeNull()
    await store.save('usogui', pages)
    await store.save('usogui', { ...pages, key: 'chapter 3, page 1', earlier: null })
    await store.save('../../berserk', pages)
    expect(await store.load('usogui')).toEqual({ key: 'chapter 3, page 1', latest: pages.latest, earlier: null })
    expect(await store.load('../../berserk')).toEqual(pages)
    expect(readdirSync(directory)).toHaveLength(2)
  })
  it('keeps only the works read last', async () => {
    const store = new OpenBookStore(directory)
    for (let n = 0; n < 14; n++) await store.save(`work ${n}`, pages)
    expect(readdirSync(directory)).toHaveLength(12)
    expect(await store.load('work 13')).toEqual(pages)
  })
  it('refuses what is not a page, and survives a damaged file', async () => {
    const store = new OpenBookStore(directory)
    await expect(store.save('a', { ...pages, latest: null })).rejects.toThrow()
    await expect(store.save('', pages)).rejects.toThrow()
    expect(readOpenBook({ ...pages, latest: new Uint8Array(OPEN_BOOK_MAX_BYTES + 1) })).toBeNull()
    expect(readOpenBook({ ...pages, earlier: 'x' })).toBeNull()
    await store.save('a', pages)
    writeFileSync(join(directory, readdirSync(directory)[0]), '{"key"')
    expect(await store.load('a')).toBeNull()
  })
})

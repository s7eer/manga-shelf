import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { holdsWorks, isLeftOver, isThere } from '../src/main/download-place'
import type { Chapter, Series } from '../src/shared/types'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const folder = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-place-')); dirs.push(dir); return dir }

const chapter = (more: Partial<Chapter> = {}): Chapter => ({ key: '1', number: 1, label: 'Chapter 1', file: 'https://site.test/work/1', kind: 'images', variants: [], ...more })
const work = (rootPath: string, chapters: Chapter[], more: Partial<Series> = {}): { series: Series[] } => ({
  series: [{ id: 'a', title: 'Work', rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters, addedAt: 1, ...more }]
})
const ofSite = { web: { sourceId: 'hazelwood' as const, url: 'https://site.test/work', thumbnail: null, shelved: true, checkedAt: 1 } }

describe('the folder downloads went to before', () => {
  it('holds a work whose folder, chapter or enlarged pages lie in it', () => {
    expect(holdsWorks(work('E:\\Saved\\Work', [chapter()]), 'E:\\Saved')).toBe(true)
    expect(holdsWorks(work('E:/saved/', [chapter()]), 'E:\\Saved')).toBe(true)
    expect(holdsWorks(work('https://site.test/work', [chapter({ absolutePath: 'E:\\Saved\\Work\\Chapter 1' })], ofSite), 'E:\\Saved')).toBe(true)
    expect(holdsWorks(work('D:\\Manga\\Work', [chapter({ variants: [{ name: 'upscaled', file: 'Chapter 1', kind: 'images', absolutePath: 'E:\\Saved\\Work\\Chapter 1' }] })]), 'E:\\Saved')).toBe(true)
    expect(holdsWorks(work('D:\\Manga\\Work', [chapter()], { away: [chapter({ absolutePath: 'E:\\Saved\\Work\\Chapter 9' })] }), 'E:\\Saved')).toBe(true)
  })
  it('holds nothing of a work that lies beside it, or is only read on its site', () => {
    expect(holdsWorks(work('E:\\Saved too\\Work', [chapter()]), 'E:\\Saved')).toBe(false)
    expect(holdsWorks(work('https://site.test/work', [chapter()], ofSite), 'E:\\Saved')).toBe(false)
  })
  it('is left over only when it is gone and nothing lay in it', async () => {
    const there = folder(), gone = join(there, 'gone')
    expect([await isThere(there), await isThere(gone)]).toEqual([true, false])
    expect(await isLeftOver(there, { series: [] })).toBe(false)
    expect(await isLeftOver(gone, { series: [] })).toBe(true)
    expect(await isLeftOver(gone, work(join(gone, 'Work'), [chapter()]))).toBe(false)
    mkdirSync(gone)
    expect(await isLeftOver(gone, { series: [] })).toBe(false)
  })
})

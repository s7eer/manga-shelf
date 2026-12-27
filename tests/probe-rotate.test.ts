import { describe, expect, it } from 'vitest'
import { CarriedFields } from '../src/main/library-carry'
import { normalizeLibrary } from '../src/main/library-store'
import { planMove } from '../src/shared/move-work'
import { readTurned, withTurn, allTurned } from '../src/shared/turned-pages'
import { webChapters } from '../src/shared/web-series'
import { emptyLibrary, type Chapter, type Library, type Series } from '../src/shared/types'

const chapter = (extra: Partial<Chapter> = {}): Chapter => ({ key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', kind: 'zip', variants: [], ...extra })
const work = (id: string, chapters: Chapter[], extra: Partial<Series> = {}): Series => ({
  id, title: 'Road', rootPath: `D:\\Manga\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters, ...extra
})
const library = (series: Series[]): Library => ({ ...emptyLibrary(), series })
const there = (site: string, n: number) => ({ url: `https://${site}.test/c/${n}/`, title: `Chapter ${n}`, number: n, dateText: null })

describe('turned pages kept through tools', () => {
  it('survive an older version that never knew the field and saved the library', () => {
    const raw = JSON.parse(JSON.stringify({
      version: 1, seriesCount: 1,
      series: [work('road', [chapter({ pageCount: 4, widePages: [], turned: '2200', variants: [{ name: 'Color', file: 'Color.cbz', kind: 'zip', pageCount: 4, turned: '0100' }] })])]
    }))
    const report = { warnings: [] as string[], became: new Map<object, object>() }
    const older = normalizeLibrary(raw, report)
    delete older.series[0].chapters[0].turned
    delete older.series[0].chapters[0].variants[0].turned
    const carried = new CarriedFields(raw, older, report.became)
    carried.putBack(older)
    expect(older.series[0].chapters[0].turned).toBe('2200')
    expect(older.series[0].chapters[0].variants[0].turned).toBe('0100')
  })

  it('are read only as digits for as many pages, up to the field limit', () => {
    expect(readTurned('0'.repeat(20000) + '1', 20001)).toBeUndefined()
    expect(readTurned('1'.repeat(20000), 20000)).toBe('1'.repeat(20000))
    expect([readTurned(' 1000', 4), readTurned('1000 ', 4), readTurned('0000', 4)]).toEqual([undefined, undefined, undefined])
    expect(withTurn('', 3, 2, 1)).toBe('010')
    expect(withTurn('010', 3, 2, 0)).toBe('')
    expect(allTurned(0, 2)).toBe('')
  })

  it('follow the twin at the other site where it has them for the same pages', () => {
    const OLD = 'https://old.test/manga/road/', NEW = 'https://new.test/series/road/'
    const to = { sourceId: 'new', url: NEW, title: 'Road', thumbnail: null, latestChapter: null, description: null, author: null, artist: null, genres: [], status: 'ongoing' as const }
    const old = work('road', [{ ...chapter({ key: '1', file: `https://old.test/c/1/`, kind: undefined, pageCount: 4, turned: '2200' }) }], {
      web: { sourceId: 'old', url: OLD, thumbnail: null, shelved: true, checkedAt: 1 }
    })
    const plan = (twinTurned: string | undefined, pages: number) => {
      const twin = work('twin', webChapters([there('new', 1)]).map((c) => ({ ...c, pageCount: 4, ...(twinTurned ? { turned: twinTurned } : {}) })), {
        id: 'twin', web: { sourceId: 'new', url: NEW, thumbnail: null, shelved: true, checkedAt: 2 }
      })
      return planMove(library([old, twin]), { from: OLD, to: { ...to, chapters: [there('new', 1)] }, pages: { 'https://new.test/c/1/': pages } })!.series.chapters.find((c) => c.file === 'https://new.test/c/1/')!
    }
    expect(plan('3300', 4).turned).toBe('3300')
    expect(plan(undefined, 4).turned).toBe('2200')
    expect(plan('3300', 5)).not.toHaveProperty('turned')
  })

  it('carries turned pages of the old site to a chapter the new site already saved on disk', () => {
    const OLD = 'https://old.test/manga/road/', NEW = 'https://new.test/series/road/'
    const old = work('road', [{ ...chapter({ key: '1', file: `https://old.test/c/1/`, kind: undefined, pageCount: 4, turned: '2200' }) }], {
      web: { sourceId: 'old', url: OLD, thumbnail: null, shelved: true, checkedAt: 1 }
    })
    const to = { sourceId: 'new', url: NEW, title: 'Road', thumbnail: null, latestChapter: null, description: null, author: null, artist: null, genres: [], status: 'ongoing' as const }
    const plan = (twinTurned?: string) => {
      const twin = work('twin', webChapters([there('new', 1)]).map((c) => ({ ...c, absolutePath: 'E:\\dl\\1', kind: 'images' as const, pageCount: 4, ...(twinTurned ? { turned: twinTurned } : {}) })), {
        id: 'twin', web: { sourceId: 'new', url: NEW, thumbnail: null, shelved: true, checkedAt: 2 }
      })
      return planMove(library([old, twin]), { from: OLD, to: { ...to, chapters: [there('new', 1)] }, pages: { 'https://new.test/c/1/': 4 } })!.series.chapters.find((c) => c.file === 'https://new.test/c/1/')!
    }
    expect(plan()).toMatchObject({ absolutePath: 'E:\\dl\\1', turned: '2200' })
    expect(plan('3300').turned).toBe('3300')
  })
})

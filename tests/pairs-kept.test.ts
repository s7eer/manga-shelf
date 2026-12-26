/** What was seen of the margins of a chapter's pages, and where somebody shifted its pairs or turned its pages, belongs to the file: it goes along with it, and not to another one. */
import { describe, expect, it } from 'vitest'
import { joinLibraries } from '../src/main/backup/join-library'
import { normalizeLibrary, prepareLibraryForSave } from '../src/main/library-store'
import { grown, toOpened } from '../src/renderer/src/opened/opened-work'
import { moveOut, placeDownloads } from '../src/shared/download-import'
import { noteOf, openedKey, readOpenedPlace, recall, type GivenWork } from '../src/shared/opened'
import type { SourceChapter } from '../src/shared/sources'
import { emptyLibrary, type Chapter, type Library, type Series } from '../src/shared/types'
import { withUpscaledVariant } from '../src/shared/variants'
import { mergeWebChapters } from '../src/shared/web-series'

const PAIRS = { sides: '-RLRL-', pairedFrom: [1], turned: '000200' }
const chapter = (number: number, extra: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, kind: 'zip', variants: [], ...extra })
const seen = (number: number, extra: Partial<Chapter> = {}): Chapter => chapter(number, { pageCount: 6, widePages: [], ...PAIRS, ...extra })
const work = (id: string, chapters: Chapter[], extra: Partial<Series> = {}): Series => ({ id, title: 'Silver Road', rootPath: `D:\\Manga\\${id}`, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters, ...extra })
const library = (series: Series[]): Library => ({ ...emptyLibrary(), series })

describe('how the pages of a chapter lie', () => {
  it('is read from the library file and written into it', () => {
    const edition = { name: 'Color', file: 'color', kind: 'images' as const, pageCount: 6, widePages: [], ...PAIRS }
    const own = library([work('road', [seen(1, { variants: [edition] }), chapter(2)])])
    const [first, second] = normalizeLibrary(JSON.parse(JSON.stringify(prepareLibraryForSave(own)))).series[0].chapters
    expect(first).toMatchObject({ ...PAIRS, variants: [edition] })
    expect('sides' in second || 'pairedFrom' in second).toBe(false)
    const damaged = normalizeLibrary(library([work('road', [chapter(1, { sides: 'RLX' as string, pairedFrom: ['1', 2] as unknown as number[], turned: '0004' })])])).series[0].chapters[0]
    expect(damaged.sides).toBeUndefined()
    expect(damaged.pairedFrom ?? [2]).toEqual([2])
    expect('turned' in damaged).toBe(false)
  })

  it('comes back with a backup, where the pages are the same', () => {
    const join = (own: Chapter) => joinLibraries(library([work('road', [own])]), library([work('road', [seen(1)])]), { lost: new Set<string>(), now: 1 }).library.series[0].chapters[0]
    expect(join(chapter(1))).toMatchObject({ pageCount: 6, ...PAIRS })
    expect(join(chapter(1, { pageCount: 6, widePages: [] })).pairedFrom).toEqual([1])
    expect(join(chapter(1, { pageCount: 7, widePages: [] })).pairedFrom).toBeUndefined()
    expect(join(seen(1, { pairedFrom: [2] })).pairedFrom).toEqual([2])
    expect([join(chapter(1, { pageCount: 6 })), join(chapter(1, { pageCount: 7 })), join(seen(1, { turned: '100000' }))].map(({ turned }) => turned)).toEqual(['000200', undefined, '100000'])
  })

  it('stays when a site lists its chapters anew, unless the chapter has another address', () => {
    const listed = (url: string): SourceChapter => ({ url, title: 'Chapter 1', number: 1, dateText: null })
    const known = seen(1, { kind: undefined, file: 'https://site.test/1/' })
    expect(mergeWebChapters([known], [listed('https://site.test/1/')]).chapters[0]).toMatchObject(PAIRS)
    const other = mergeWebChapters([known], [listed('https://site.test/one/')]).chapters[0]
    expect('sides' in other || 'pairedFrom' in other).toBe(false)
  })

  it('goes along when a download becomes a work of its own, and not to another file', () => {
    const path = 'F:\\Downloads\\Road\\Chapter 1'
    const from = library([work('from', [seen(1, { absolutePath: path })]), work('to', [chapter(1, { absolutePath: path })])])
    expect(moveOut(from, 'from', 'to', () => true).series[1].chapters[0]).toMatchObject(PAIRS)
    const gone = 'd:\\manga\\road\\chapter 1.cbz'
    const { chapters, replaced } = placeDownloads(work('road', [seen(1)]), [{ name: 'Chapter 1', path, kind: 'images', number: 1, key: '1', label: 'Chapter 1' }], new Set([gone]))
    expect(replaced).toBe(1)
    expect('sides' in chapters[0] || 'pairedFrom' in chapters[0]).toBe(false)
  })

  it('is the same in a larger copy of the same pages', () => {
    expect(withUpscaledVariant(seen(1), 'D:\\Up\\1').variants[0]).toMatchObject({ pageCount: 6, ...PAIRS })
    expect('sides' in withUpscaledVariant(seen(1), 'D:\\Up\\1', 7).variants[0]).toBe(false)
  })

  it('is remembered of a file that is only opened', () => {
    const opened = { ...recall(work('road', [seen(1)]), []), progress: { chapterKey: '1', page: 3, variant: null, updatedAt: 1 } }
    const place = readOpenedPlace(JSON.parse(JSON.stringify(noteOf(opened, '1', 5))))!
    expect(place).toMatchObject({ pages: 6, pairedFrom: [1], turned: '000200' })
    expect(recall(work('road', [chapter(1)]), [place]).series.chapters[0]).toMatchObject({ pageCount: 6, pairedFrom: [1], turned: '000200' })
    // The place moves on into the next chapter: what is known of this one stays.
    const later = noteOf({ ...opened, progress: { chapterKey: '2', page: 1, variant: null, updatedAt: 2 }, files: new Map([[openedKey(place.path), place]]) }, '1', 6)
    expect(later).toMatchObject({ pages: 6, pairedFrom: [1], turned: '000200' })
    const given: GivenWork = { scan: { rootPath: 'D:\\Manga\\road', folderName: 'Silver Road', suggestedVolumeMap: null, chapters: [chapter(1), chapter(2)] }, given: [], around: 'own', places: [] }
    const work1 = toOpened({ ...given, scan: { ...given.scan, chapters: [seen(1)] } })
    expect(grown({ ...work1, series: { ...work1.series, chapters: [seen(1)] } }, given).series.chapters[0]).toMatchObject(PAIRS)
  })
})

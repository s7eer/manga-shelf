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

  it('also brings back a turned edition, where it lies at the same file and has the same pages', () => {
    const edition = { name: 'Color', file: 'Chapter 1 color.cbz', kind: 'zip' as const }
    const join = (own: Chapter['variants'][number], saved = { pageCount: 6, widePages: [2], sides: '-RLRL-', pairedFrom: [1], turned: '000200' }, ownFile = edition.file) => joinLibraries(
      library([work('road', [chapter(1, { pageCount: 6, widePages: [], variants: [{ ...edition, ...own, file: ownFile }] })])]),
      library([work('road', [chapter(1, { pageCount: 6, widePages: [], variants: [{ ...edition, ...saved }] })])]),
      { lost: new Set<string>(), now: 1 }
    ).library.series[0].chapters[0].variants[0]
    expect(join(edition)).toMatchObject({ pageCount: 6, widePages: [2], sides: '-RLRL-', pairedFrom: [1], turned: '000200' })
    expect(join({ ...edition, pageCount: 6 })).toMatchObject({ pairedFrom: [1], turned: '000200' })
    expect(join({ ...edition, pageCount: 7 })).not.toHaveProperty('turned')
    expect(join(edition, { pageCount: 6, widePages: [2], sides: '-RLRL-', pairedFrom: [1], turned: '100000' })).toMatchObject({ turned: '100000' })
    // The same name at another file is another edition.
    expect(join(edition, undefined, 'other.cbz')).not.toHaveProperty('turned')
  })

  it('stays when a site lists its chapters anew, unless the chapter has another address', () => {
    const listed = (url: string): SourceChapter => ({ url, title: 'Chapter 1', number: 1, dateText: null })
    const known = seen(1, { kind: undefined, file: 'https://site.test/1/' })
    expect(mergeWebChapters([known], [listed('https://site.test/1/')]).chapters[0]).toMatchObject(PAIRS)
    const other = mergeWebChapters([known], [listed('https://site.test/one/')]).chapters[0]
    expect('sides' in other || 'pairedFrom' in other).toBe(false)
  })

  it('keeps what was turned of a chapter that comes back from away', () => {
    const listed = (url: string): SourceChapter => ({ url, title: 'Chapter 1', number: 1, dateText: null })
    const away = seen(1, { kind: undefined, file: 'https://site.test/1/' })
    const back = mergeWebChapters([], [listed('https://site.test/1/')], { waiting: [away] }).chapters[0]
    expect(back.key).toBe('1')
    expect(back).toMatchObject({ pageCount: 6, widePages: [], ...PAIRS })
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

  it('sometimes moves an edition to the work it becomes, and not to another file', () => {
    const path = 'F:\\Downloads\\Road\\Chapter 1'
    const leaving = chapter(1, { pageCount: 6, widePages: [], variants: [{ name: 'Color', file: 'Color.cbz', kind: 'zip', pageCount: 6, turned: '000200', pairedFrom: [1] }] })
    const receiving = chapter(1, { pageCount: 6, widePages: [], variants: [{ name: 'Color', file: 'Color.cbz', kind: 'zip' }] })
    leaving.absolutePath = path
    receiving.absolutePath = path
    const from = library([work('from', [leaving]), work('to', [receiving])])
    const moved = moveOut(from, 'from', 'to', () => true).series[1].chapters[0]
    expect(moved.variants[0]).toMatchObject({ pageCount: 6, turned: '000200', pairedFrom: [1] })
    const other = chapter(1, { pageCount: 6, widePages: [], variants: [{ name: 'Color', file: 'Other.cbz', kind: 'zip' }] })
    other.absolutePath = path
    const unchanged = moveOut(library([work('from', [leaving]), work('to', [other])]), 'from', 'to', () => true).series[1].chapters[0]
    expect(unchanged.variants[0]).not.toHaveProperty('turned')
  })

  it('is the same in a larger copy of the same pages', () => {
    expect(withUpscaledVariant(seen(1), 'D:\\Up\\1').variants[0]).toMatchObject({ pageCount: 6, ...PAIRS })
    expect('sides' in withUpscaledVariant(seen(1), 'D:\\Up\\1', 7).variants[0]).toBe(false)
  })

  it('remembers an opened file that is only opened', () => {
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

  it('keeps the facts of an edition when more files of an opened work arrive', () => {
    const edition = { name: 'Color', file: 'Chapter 1 color.cbz', kind: 'zip' as const, pageCount: 4, turned: '2200', pairedFrom: [1] }
    const opened = {
      series: work('opened:x', [chapter(1, { variants: [edition] })]),
      read: [], bookmarks: [], files: new Map()
    }
    const given: GivenWork = {
      scan: {
        rootPath: 'D:\\Manga\\road', folderName: 'Road', suggestedVolumeMap: null,
        chapters: [
          { key: '1', number: 1, label: 'Chapter 1', file: 'Chapter 1.cbz', variants: [{ name: 'Color', file: 'Chapter 1 color.cbz', kind: 'zip' }] },
          { key: '2', number: 2, label: 'Chapter 2', file: 'Chapter 2.cbz', variants: [] }
        ]
      },
      given: [], around: 'own', places: []
    }
    const next = grown(opened, given)
    expect(next.series.chapters[0].variants[0]).toMatchObject({ pageCount: 4, turned: '2200', pairedFrom: [1] })
  })

  it('remembers an edition that is only opened on the edition, not on the main file', () => {
    const edition = { name: 'Color', file: 'Chapter 1 color.cbz', kind: 'zip' as const, pageCount: 4, turned: '2200' }
    const series = work('road', [chapter(1, { variants: [edition] })])
    const opened = {
      series, read: [], bookmarks: [], files: new Map(),
      progress: { chapterKey: '1', page: 2, variant: 'Color', updatedAt: 1 }
    }
    const place = noteOf(opened, '1', 5)!
    expect(place).toMatchObject({ variant: 'Color', pages: 4, turned: '2200' })
    const plain = { ...edition, pageCount: undefined, turned: undefined }
    const back = recall(work('road', [chapter(1, { variants: [plain] })]), [place]).series.chapters[0]
    expect(back.turned).toBeUndefined()
    expect(back.variants[0]).toMatchObject({ pageCount: 4, turned: '2200' })
  })
})

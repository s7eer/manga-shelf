/** What belongs to a chapter waits while its file is gone: a folder that is copied back fills file by file. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { inspectStoredLibrary, LibraryStore, prepareLibraryForSave } from '../src/main/library-store'
import { MOST_AWAY, rememberAway } from '../src/shared/away-chapters'
import { keepChapterKeys } from '../src/shared/chapter-list'
import { nextUp } from '../src/shared/next-up'
import { withChapters } from '../src/shared/news'
import { parseChapterFiles } from '../src/shared/scan-rules'
import { emptyLibrary, type Chapter, type Series } from '../src/shared/types'
import { mergeVariantLists } from '../src/shared/variants'

const ROOT = 'F:\\Manga\\Mine'
const enlarged = (key: string) => ({ name: 'upscaled', file: `Chapter ${key}`, kind: 'images' as const, absolutePath: `D:\\Enlarged\\${key}`, pageCount: 20 })
const chapter = (key: string, file: string): Chapter => ({ key, number: Number(key), label: `Chapter ${key}`, file, kind: 'zip', variants: [enlarged(key)], pageCount: 20, widePages: [3] })
const series = (chapters: Chapter[], extra: Partial<Series> = {}): Series => ({
  id: 's1', title: 'Mine', rootPath: ROOT, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters, ...extra
})
/** A look at the folder, as the library takes it in (mergeChapters in state/library.tsx). */
const look = (before: Series, files: string[]): Series => rememberAway(before, (known) => {
  const byKey = new Map(known.chapters.map((entry) => [entry.key, entry]))
  return withChapters(known, keepChapterKeys(known.chapters, parseChapterFiles(files, 'Mine'), ROOT).map((found): Chapter => {
    const old = byKey.get(found.key)
    return { ...found, pageCount: old?.pageCount, widePages: old?.widePages, variants: mergeVariantLists(found.variants, old?.variants) }
  }))
})
const enlargedIn = (entry: Series): string[] => entry.chapters.filter((item) => item.variants.length).map((item) => item.key)

describe('a folder that is copied back', () => {
  const files = ['ch1.cbz', 'ch2.cbz', 'Mine 100 - 003.cbz', 'ch4.cbz', 'ch5.cbz']
  // The third got its key from an earlier version, which read its name wrongly. The place and the marks hang on it.
  const whole = series(['1', '2', '100', '4', '5'].map((key, index) => chapter(key, files[index])))

  it('gives every chapter back what belongs to it, whichever file comes first', () => {
    for (const order of [[0, 1, 2, 3, 4], [4, 2, 0, 3, 1]]) {
      let now = whole
      for (let count = 1; count <= 5; count++) {
        now = look(now, order.slice(0, count).map((index) => files[index]))
        expect(now.chapters).toHaveLength(count)
        expect(enlargedIn(now)).toHaveLength(count)
        expect(now.away?.length ?? 0).toBe(5 - count)
      }
      expect(now.chapters.map((entry) => [entry.key, entry.pageCount, entry.widePages, entry.variants[0].absolutePath]).sort())
        .toEqual(whole.chapters.map((entry) => [entry.key, 20, [3], `D:\\Enlarged\\${entry.key}`]).sort())
      expect(now).not.toHaveProperty('away')
    }
  })
  it('brings back what was there, no news', () => {
    expect(look(look(whole, files.slice(0, 1)), files)).not.toHaveProperty('newChapters')
    expect(look(look(whole, files.slice(0, 1)), [...files, 'ch6.cbz']).newChapters).toEqual(['6'])
  })
  it('may take until after the next start', () => {
    const half = look(whole, files.slice(0, 2))
    const read = inspectStoredLibrary(JSON.parse(JSON.stringify({ ...prepareLibraryForSave({ ...emptyLibrary(), series: [half] }), seriesCount: 1 })))
    if (!read.ok) throw new Error(read.reason)
    expect(read.value.library.series[0].away?.map((entry) => entry.key)).toEqual(['100', '4', '5'])
    expect(enlargedIn(look(read.value.library.series[0], files))).toHaveLength(5)
  })
})

describe('what a later version added to a chapter', () => {
  it('waits with it, also through a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'manga-away-'))
    try {
      const file = join(dir, 'library.json')
      const two = [chapter('1', 'ch1.cbz'), { ...chapter('2', 'ch2.cbz'), season: 4 }]
      writeFileSync(file, JSON.stringify({ ...emptyLibrary(), series: [series(two)], seriesCount: 1 }))
      for (const files of [['ch1.cbz'], ['ch1.cbz', 'ch2.cbz']]) {
        const store = new LibraryStore(dir)
        const { library } = store.load()
        await store.save({ ...library, series: [look(library.series[0], files)] })
      }
      expect(JSON.parse(readFileSync(file, 'utf8')).series[0].chapters[1]).toMatchObject({ key: '2', season: 4, variants: [enlarged('2')] })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

it.each(['Volume', 'Season'])('keeps the place when chapter numbers restart in each %s and names change', (unit) => {
  const files = (zero: string) => [1, 2].flatMap((n) => [1, 2].map((ch) => `${unit} ${n === 2 ? zero : ''}${n}\\Chapter ${n === 2 ? zero : ''}${ch}.cbz`))
  const before = series(parseChapterFiles(files(''), 'Mine') as Chapter[])
  const key = `${unit} 2/Chapter 1`
  const after = look(before, files('0'))
  expect(after.chapters.map((chapter) => chapter.key)).toEqual(before.chapters.map((chapter) => chapter.key))
  expect(after.newChapters).toBeUndefined()
  expect(after.away).toBeUndefined()
  expect(nextUp(after, { chapterKey: key, page: 4, variant: null, updatedAt: 1 }, new Set([key])))
    .toMatchObject({ step: 'resume', chapter: { key }, page: 4 })
})

describe('a chapter that is gone', () => {
  const two = series([chapter('1', 'ch1.cbz'), chapter('2', 'ch2.cbz')])

  it('is no chapter of the work, and what belongs to it goes to the next file with its number', () => {
    const gone = look(two, ['ch1.cbz'])
    expect(gone.chapters.map((entry) => entry.key)).toEqual(['1'])
    expect(look(gone, ['ch1.cbz'])).toEqual(gone)
    const back = look(gone, ['ch1.cbz', 'Chapter 002 (better scan).cbz'])
    expect(back.chapters[1]).toMatchObject({ key: '2', file: 'Chapter 002 (better scan).cbz', variants: [enlarged('2')] })
    expect(back).not.toHaveProperty('away')
  })
  it('gives it to a download with its number, which stays when the file returns too', () => {
    const gone = look(two, ['ch1.cbz'])
    const download: Chapter = { key: '2', number: 2, label: 'Chapter 2', file: 'Chapter 2.cbz', kind: 'zip', absolutePath: 'E:\\Downloads\\Mine\\Chapter 2.cbz', variants: [] }
    const seen = rememberAway({ ...gone, chapters: [...gone.chapters, download] }, (known) => known)
    expect(seen.chapters.map((entry) => [entry.key, entry.variants.map((variant) => variant.name)])).toEqual([['1', ['upscaled']], ['2', ['upscaled']]])
    expect(seen).not.toHaveProperty('away')
  })
  it('does not wait when it lies in another folder; a part of a book does, for the book may come back too', () => {
    const others = series([chapter('1', 'ch1.cbz'), { ...chapter('v1-1', 'Book.epub#c1'), kind: 'text' }, { ...chapter('3', 'ch3.cbz'), absolutePath: 'E:\\ch3.cbz' }])
    expect(rememberAway(others, (known) => ({ ...known, chapters: known.chapters.slice(0, 1) })).away?.map(({ key }) => key)).toEqual(['v1-1'])
  })
  it('waits with at most a few thousand others, the last ones first', () => {
    const many = series(Array.from({ length: MOST_AWAY + 5 }, (_, index) => ({ ...chapter(String(index + 1), `ch${index + 1}.cbz`), variants: [] })), { away: [chapter('9999', 'ch9999.cbz')] })
    const { away } = rememberAway(many, (known) => ({ ...known, chapters: [] }))
    expect(away).toHaveLength(MOST_AWAY)
    expect(away!.some((entry) => entry.key === '9999')).toBe(false)
  })
})

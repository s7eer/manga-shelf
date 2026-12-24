import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { scanChosen } from '../src/main/add-files'
import { DownloadWatcher } from '../src/main/download-watch'
import { keepChapterKeys, withMoreChapters } from '../src/shared/chapter-list'
import { asOneScan, filesOfWork, isLoose, looseSource } from '../src/shared/loose-files'
import type { Chapter, ScanResult, Series } from '../src/shared/types'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-loose-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const noCovers = { importBytes: async () => '' }
const work = (scan: ScanResult): Series => ({
  id: 'x', title: scan.folderName, rootPath: scan.rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
  chapters: scan.chapters as Chapter[], downloadSource: looseSource(scan)
})
const words = (count: number): string => Array.from({ length: count }, (_, i) => `Chapter ${i + 1}\n\n${`Some words of chapter ${i + 1}. `.repeat(40)}\n\n`).join('')

it('a work of chosen files is looked at again without the rest of its folder', async () => {
  const at = join(dir, 'Downloads')
  mkdirSync(at)
  for (const name of ['One Piece 1100.cbz', 'One Piece 1101.cbr', 'Naruto 700.cbz', 'homework 3.pdf']) writeFileSync(join(at, name), 'x')
  const [scan] = await scanChosen([join(at, 'One Piece 1100.cbz'), join(at, 'One Piece 1101.cbr')], noCovers)
  const series = work(scan)
  expect(isLoose(series)).toBe(true)
  expect(filesOfWork(series)).toEqual([join(at, 'One Piece 1100.cbz'), join(at, 'One Piece 1101.cbr')])
  const again = asOneScan(series, await scanChosen(filesOfWork(series), noCovers))
  expect(again?.chapters.map((chapter) => chapter.number)).toEqual([1100, 1101])

  // Another edition of them can lie in a folder of its own, as for every work.
  mkdirSync(join(dir, 'Colour'))
  for (const name of ['Chapter 1100.cbr', 'Chapter 5.cbz']) writeFileSync(join(dir, 'Colour', name), 'x')
  const [coloured] = await scanChosen(filesOfWork(series), noCovers, [{ name: 'Color', path: join(dir, 'Colour') }])
  expect(coloured.chapters.map((chapter) => chapter.variants)).toEqual([[{ name: 'Color', file: 'Chapter 1100.cbr', kind: 'zip', absolutePath: join(dir, 'Colour', 'Chapter 1100.cbr') }], []])

  // Files of another name that joined it later come along.
  const [naruto] = await scanChosen([join(at, 'Naruto 700.cbz')], noCovers)
  const both = { ...series, chapters: withMoreChapters(series, naruto).scan.chapters as Chapter[] }
  expect(asOneScan(both, await scanChosen(filesOfWork(both), noCovers))?.chapters.map((chapter) => chapter.number)).toEqual([700, 1100, 1101])

  // Moved to another folder, where other things lie as well.
  const moved = join(dir, 'Manga here')
  renameSync(at, moved)
  expect(asOneScan(both, await scanChosen(filesOfWork(both), noCovers))).toBeNull()
  const found = asOneScan(both, await scanChosen(filesOfWork(both, `${moved}\\`), noCovers))!
  expect(found.rootPath).toBe(moved)
  expect(keepChapterKeys(both.chapters, found.chapters).map((chapter) => [chapter.key, chapter.absolutePath])).toEqual([
    ['700', join(moved, 'Naruto 700.cbz')], ['1100', join(moved, 'One Piece 1100.cbz')], ['1101', join(moved, 'One Piece 1101.cbr')]
  ])
})

it('a book that grew has its new chapters, and the ones before are known as they were', async () => {
  const path = join(dir, 'Long story.txt')
  writeFileSync(path, words(3))
  const [scan] = await scanChosen([path], noCovers)
  const series = work(scan)
  writeFileSync(path, words(5))
  const again = asOneScan(series, await scanChosen(filesOfWork(series), noCovers))!
  const keys = keepChapterKeys(series.chapters, again.chapters).map((chapter) => chapter.key)
  expect(keys).toHaveLength(5)
  expect(keys.slice(0, 3)).toEqual(series.chapters.map((chapter) => chapter.key))
})

it('two Arabic titles that end in the same number are two series, also when one is looked at again', async () => {
  const at = join(dir, 'flat downloads')
  mkdirSync(at)
  for (const name of ['هجوم العمالقة 2 - الفصل 1.cbz', 'هجوم العمالقة 2 - الفصل 2.cbz', 'قاتل الشياطين 2 - الفصل 1.cbz']) writeFileSync(join(at, name), 'x')
  const watcher = new DownloadWatcher({ getFolders: () => [], onSeries: () => {} })
  const found = async (name: string): Promise<string[]> => (await watcher.scanSource({ folder: at, layout: 'flat', name })).map((chapter) => chapter.name)
  expect(await found('هجوم العمالقة 2')).toEqual(['هجوم العمالقة 2 - الفصل 1.cbz', 'هجوم العمالقة 2 - الفصل 2.cbz'])
  expect(await found('قاتل الشياطين 2')).toEqual(['قاتل الشياطين 2 - الفصل 1.cbz'])
})

it('a folder is no such work', () => {
  expect(looseSource({ rootPath: 'F:\\Berserk', folderName: 'Berserk', chapters: [], suggestedVolumeMap: null })).toBeUndefined()
  expect(isLoose({ downloadSource: { folder: 'F:\\Downloads', layout: 'series', name: 'Berserk' } })).toBe(false)
  expect(isLoose({})).toBe(false)
})

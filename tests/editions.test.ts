import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  applyEditionVariants,
  DEFAULT_EDITION_NAME,
  defaultEditionName,
  editionEntryKey,
  editionKeys,
  findEditionEntry,
  normalizeEditionFolders,
  type EditionEntry
} from '../src/shared/editions'
import { parseChapterEntries } from '../src/shared/scan-rules'
import { scanEditionFolder, scanFolder } from '../src/main/scanner'
import type { ScannedChapter } from '../src/shared/types'
import { makePng } from './fixtures'

const chapters = (...keys: string[]): ScannedChapter[] => keys.map((key) => ({
  key,
  number: Number(key),
  label: `Chapter ${key}`,
  file: `ch${key}.pdf`,
  variants: []
}))

const entries = (...names: string[]): EditionEntry[] => names.map((name) => ({
  name,
  kind: /\.pdf$/i.test(name) ? 'pdf' : /\.(?:cbz|zip)$/i.test(name) ? 'zip' : 'images'
}))

describe('edition matching', () => {
  it('reads chapter keys from folder and file names', () => {
    expect(editionEntryKey('ch1')).toBe('1')
    expect(editionEntryKey('ch31.5')).toBe('31.5')
    expect(editionEntryKey('ch7.cbz')).toBe('7')
    expect(editionEntryKey('CH12.PDF')).toBe('12')
    expect(editionEntryKey('ch12-color.pdf')).toBe('12')
    expect(editionEntryKey('ch12.cbr')).toBe('12')
    expect(editionEntryKey('notes.txt')).toBeNull()
  })

  it('reads the names of other programs, unless it is in doubt which chapter they mean', () => {
    expect(['Chapter 3', 'Vol. 2 Ch. 12.5.cb7', 'الفصل ١٢.cbz'].map(editionEntryKey)).toEqual(['3', '12.5', '12'])
    expect(['Season 2 Chapter 3', 'Chapter 12 Part 2', 'Page 12', '12.cbz'].map(editionEntryKey)).toEqual([null, null, null, null])
    expect(findEditionEntry('1', entries('Chapter 1.cbz', 'ch1.cbz'))?.name).toBe('ch1.cbz')
  })

  it('prefers an exact name, then PDF, ZIP and images', () => {
    expect(findEditionEntry('1', entries('ch1', 'ch1.pdf', 'ch1.cbz'))?.name).toBe('ch1.pdf')
    expect(findEditionEntry('1', entries('ch1', 'ch1.cbz'))?.name).toBe('ch1.cbz')
    expect(findEditionEntry('1', entries('ch1-color.pdf', 'ch1'))?.name).toBe('ch1')
    expect(findEditionEntry('2', entries('ch1.pdf', 'ch3.pdf'))).toBeNull()
  })

  it('reads names that are only numbers, or a title with a number, beside the others in the folder, as the library itself does', () => {
    const keys = (...names: string[]): (string | null)[] => editionKeys(entries(...names))
    expect(keys('001.cbz', '002.cbz', '010.5.cbz', '020.cbz')).toEqual(['1', '2', '10.5', '20'])
    expect(keys('7 Seeds 1.cbz', '7 Seeds 2.cbz', '7 Seeds 12.cbz')).toEqual(['1', '2', '12'])
    expect(keys('One Piece 12 (Color).cbz', 'One Piece 13 (Color).cbz')).toEqual(['12', '13'])
    // A whole volume, an extra and a cover are no chapters.
    expect(keys('Naruto v02.cbz', 'Special 3.cbz', '005.cbz', '006.cbz', 'Color.cbz')).toEqual([null, null, '5', '6', null])
    const chapters = ['1', '2', '3'].map((key) => ({ key, number: Number(key), label: `Chapter ${key}`, file: `ch${key}.cbz`, kind: 'zip' as const, variants: [] }))
    const coloured = applyEditionVariants(chapters, [{ name: 'Colour', path: 'E:\\Colour', entries: entries('001.cbz', '002.cbz') }])
    expect(coloured.map(({ variants }) => variants.map(({ absolutePath }) => absolutePath))).toEqual([['E:\\Colour\\001.cbz'], ['E:\\Colour\\002.cbz'], []])
  })

  it('adds a variant only where a chapter matches, with absolute paths and kinds', () => {
    const result = applyEditionVariants(chapters('1', '2', '31.5'), [
      { name: 'Color', path: 'D:\\Editions\\Color', entries: entries('ch1', 'ch31.5.cbz') }
    ])
    expect(result[0].variants).toEqual([{
      name: 'Color',
      file: 'ch1',
      kind: 'images',
      absolutePath: 'D:\\Editions\\Color\\ch1'
    }])
    expect(result[1].variants).toEqual([])
    expect(result[2].variants[0]).toMatchObject({ name: 'Color', file: 'ch31.5.cbz', kind: 'zip' })
  })

  it('replaces a same-named variant and keeps other editions intact', () => {
    const base = chapters('1')
    base[0].variants = [
      { name: 'color', file: 'ch1-color.pdf' },
      { name: 'Upscaled', file: 'Chapter 1', kind: 'images', absolutePath: 'E:\\Upscaled\\Chapter 1' }
    ]
    const result = applyEditionVariants(base, [
      { name: 'Color', path: 'D:\\Colour', entries: entries('ch1.pdf') }
    ])
    expect(result[0].variants.map((variant) => variant.name)).toEqual(['Upscaled', 'Color'])
    expect(result[0].variants[1]).toMatchObject({ kind: 'pdf', absolutePath: 'D:\\Colour\\ch1.pdf' })
  })

  it('leaves chapters untouched when an edition has no matching files', () => {
    const input = chapters('1', '2')
    expect(applyEditionVariants(input, [{ name: 'Color', path: 'D:\\Empty', entries: [] }])).toBe(input)
  })
})

describe('edition settings', () => {
  it('drops malformed and duplicate edition folders', () => {
    const normalized = normalizeEditionFolders([
      { name: 'Color', path: 'D:\\Color' },
      { name: '  Color  ', path: 'd:\\color  ' },
      { name: '', path: 'D:\\NoName' },
      { name: 'No path', path: 7 },
      null,
      'junk',
      { name: 'Colour 2', path: 'D:\\Colour 2' }
    ])
    expect(normalized).toEqual([
      { name: 'Color', path: 'D:\\Color' },
      { name: 'Colour 2', path: 'D:\\Colour 2' }
    ])
    expect(normalizeEditionFolders({ name: 'Color' })).toEqual([])
  })

  it('offers Color then numbered Color labels', () => {
    expect(defaultEditionName([])).toBe(DEFAULT_EDITION_NAME)
    expect(defaultEditionName([{ name: 'Color' }])).toBe('Color 2')
    expect(defaultEditionName([{ name: 'color' }, { name: 'Color 2' }])).toBe('Color 3')
  })
})

describe('edition folder scanning', () => {
  const dir = mkdtempSync(join(tmpdir(), 'manga-editions-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('finds chapter folders and files, and ignores non-chapters and empty folders', async () => {
    const edition = join(dir, 'Colour Edition')
    mkdirSync(join(edition, 'ch1'), { recursive: true })
    writeFileSync(join(edition, 'ch1', '1.png'), makePng(40, 60))
    writeFileSync(join(edition, 'ch1', '2.png'), makePng(40, 60, [20, 90, 200]))
    mkdirSync(join(edition, 'ch2'))
    writeFileSync(join(edition, 'ch2', 'notes.txt'), 'not a page')
    writeFileSync(join(edition, 'ch31.5.cbz'), Buffer.from('placeholder'))
    writeFileSync(join(edition, 'ch4.pdf'), Buffer.from('placeholder'))
    writeFileSync(join(edition, 'cover.jpg'), makePng(40, 60))

    const scan = await scanEditionFolder(edition)
    expect(scan.exists).toBe(true)
    expect(scan.entries.map((entry) => `${entry.name}:${entry.kind}`).sort()).toEqual([
      'ch1:images',
      'ch31.5.cbz:zip',
      'ch4.pdf:pdf'
    ].sort())
  })

  it('reports a missing folder instead of throwing', async () => {
    const missing = join(dir, 'disconnected drive')
    const scan = await scanEditionFolder(missing)
    expect(scan.exists).toBe(false)
    expect(scan.entries).toEqual([])
  })

  it('adds edition variants while scanning a series and leaves both folders untouched', async () => {
    const series = join(dir, 'Series')
    const edition = join(dir, 'Edition')
    mkdirSync(join(series, 'Chapter 1'), { recursive: true })
    writeFileSync(join(series, 'Chapter 1', '1.png'), makePng(40, 60))
    writeFileSync(join(series, 'ch2.pdf'), Buffer.from('pdf placeholder'))
    mkdirSync(join(edition, 'ch1'), { recursive: true })
    writeFileSync(join(edition, 'ch1', '1.png'), makePng(40, 60, [10, 200, 40]))
    writeFileSync(join(edition, 'ch2.cbz'), Buffer.from('archive placeholder'))

    const snapshot = (folder: string) => {
      const rows: string[] = []
      const walk = (current: string) => {
        for (const name of readdirSync(current).sort()) {
          const full = join(current, name)
          const stat = statSync(full)
          rows.push(`${full.slice(folder.length)}|${stat.size}|${stat.mtimeMs}|${stat.isDirectory()}`)
          if (stat.isDirectory()) walk(full)
        }
      }
      walk(folder)
      return rows.join('\n')
    }
    const before = `${snapshot(series)}\n${snapshot(edition)}`

    const scan = await scanFolder(series, [{ name: 'Color', path: edition }])
    expect(scan.chapters.map((chapter) => chapter.key)).toEqual(['1', '2'])
    expect(scan.chapters[0].variants).toEqual([{
      name: 'Color',
      file: 'ch1',
      kind: 'images',
      absolutePath: join(edition, 'ch1')
    }])
    expect(scan.chapters[1].variants[0]).toMatchObject({ name: 'Color', file: 'ch2.cbz', kind: 'zip' })

    // A missing edition folder simply contributes nothing.
    const missingScan = await scanFolder(series, [{ name: 'Color', path: join(dir, 'gone') }])
    expect(missingScan.chapters.every((chapter) => chapter.variants.length === 0)).toBe(true)
    expect(`${snapshot(series)}\n${snapshot(edition)}`).toBe(before)
  })
})

describe('edition variants on parsed chapters', () => {
  it('matches a chapter whose main file has a suffix', () => {
    const parsed = parseChapterEntries([{ name: 'ch37-color.pdf', kind: 'pdf' }])
    expect(parsed[0].key).toBe('37')
    const result = applyEditionVariants(parsed, [{ name: 'Colour', path: 'D:\\Colour', entries: entries('ch37.cbz') }])
    expect(result[0].variants.map((variant) => variant.name)).toEqual(['Colour'])
    expect(result[0].variants[0]).toMatchObject({ kind: 'zip', absolutePath: 'D:\\Colour\\ch37.cbz' })
  })
})

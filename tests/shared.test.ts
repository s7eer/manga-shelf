import { existsSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseChapterFiles } from '../src/shared/scan-rules'
import { buildVolumes, chapterRangeLabel, seriesVolumes } from '../src/shared/volumes'
import { buildSteps, stepCounter, stepIndexForPage } from '../src/shared/spreads'
import { knownVolumeMap } from '../src/shared/known-series'
import type { Chapter } from '../src/shared/types'

const REAL = 'D:\\Manga\\TokyoGhoulRe'
const fakeListing = [
  ...Array.from({ length: 179 }, (_, i) => `ch${i + 1}.pdf`),
  'ch31.5.pdf',
  'ch37-color.pdf'
].reverse()

const toChapters = (names: string[]): Chapter[] => parseChapterFiles(names).map((c) => ({ ...c }))

describe('scanner rules', () => {
  for (const [name, listing] of [
    ['synthetic listing', fakeListing],
    ...(existsSync(REAL) ? [['real folder', readdirSync(REAL)] as const] : [])
  ] as const) {
    it(`parses the Tokyo Ghoul:re ${name}`, () => {
      const chapters = parseChapterFiles([...listing])
      expect(chapters).toHaveLength(180)
      const keys = chapters.map((c) => c.key)
      expect(keys.slice(0, 3)).toEqual(['1', '2', '3'])
      expect(keys.indexOf('31.5')).toBe(keys.indexOf('31') + 1)
      expect(keys.indexOf('32')).toBe(keys.indexOf('31.5') + 1)
      expect(keys[keys.length - 1]).toBe('179')
      const ch37 = chapters.find((c) => c.key === '37')!
      expect(ch37.file).toBe('ch37.pdf')
      expect(ch37.variants).toEqual([{ name: 'color', file: 'ch37-color.pdf' }])
      expect(keys.filter((k) => k === '37')).toHaveLength(1)
    })
  }

  it('falls back to the first number, then natural sort', () => {
    const chapters = parseChapterFiles(['Episode 10.pdf', 'Episode 2.pdf', 'extra.pdf', 'Episode 1.pdf', 'notes.txt'])
    expect(chapters.map((c) => c.file)).toEqual(['Episode 1.pdf', 'Episode 2.pdf', 'Episode 10.pdf', 'extra.pdf'])
    expect(chapters[3].label).toBe('extra')
  })
})

describe('volumes', () => {
  const chapters = toChapters(fakeListing)
  const map = knownVolumeMap('TokyoGhoulRe')!

  it('knows the default map and nothing else', () => {
    expect(map.reduce((a, b) => a + b, 0)).toBe(179)
    expect(knownVolumeMap('Tokyo Ghoul:re')).toEqual(map)
    expect(knownVolumeMap('Some Other Manga')).toBeNull()
  })

  it('groups Tokyo Ghoul:re into 16 volumes', () => {
    const volumes = buildVolumes(chapters, map)
    expect(volumes).toHaveLength(16)
    expect(chapterRangeLabel(volumes[0])).toBe('Chapters 1\u201310')
    expect(chapterRangeLabel(volumes[1])).toBe('Chapters 11\u201322')
    expect(chapterRangeLabel(volumes[2])).toBe('Chapters 23\u201334')
    expect(volumes[2].chapters.map((c) => c.key)).toContain('31.5')
    expect(chapterRangeLabel(volumes[3])).toBe('Chapters 35\u201345')
    expect(volumes[3].chapters.map((c) => c.key)).toContain('37')
    expect(chapterRangeLabel(volumes[15])).toBe('Chapters 168\u2013179')
  })

  it('groups by ten without a map', () => {
    const volumes = buildVolumes(chapters, null)
    expect(volumes).toHaveLength(18)
    expect(volumes[3].chapters.map((c) => c.key)).toContain('31.5')
  })
})

describe('files that are whole volumes', () => {
  const shelf = (names: string[], extra = {}) => seriesVolumes({ chapters: toChapters(names), ...extra }).map((volume) => `${volume.number}: ${volume.chapters.map((c) => c.label).join(', ')}`)

  it('stand on the shelf under their own numbers', () => {
    const names = ['Berserk v03 (Digital).cbz', 'Berserk v04.cbr', 'Berserk v10.cbz']
    expect(shelf(names)).toEqual(['3: Volume 3', '4: Volume 4', '10: Volume 10'])
    // A split found online counts chapters: it says nothing here. One the reader typed is theirs.
    expect(shelf(names, { volumeMap: [2, 5], volumeMapSource: 'mangadex' })).toEqual(['3: Volume 3', '4: Volume 4', '10: Volume 10'])
    expect(shelf(names, { volumeMap: [2, 5], volumeMapSource: 'manual' })).toEqual(['1: Volume 3, Volume 4', '2: Volume 10'])
    expect(chapterRangeLabel(seriesVolumes({ chapters: toChapters(names) })[0])).toBe('The whole volume')
  })

  it('are followed by loose chapters, and keep extras and second copies beside them', () => {
    const chapters = Array.from({ length: 12 }, (_, i) => `Chapter ${365 + i}.cbz`)
    expect(shelf(['Berserk v01.cbz', 'Berserk v02.cbz', '[B] Berserk v02.cbz', ...chapters])).toEqual([
      '1: Volume 1', '2: Volume 2, Berserk v02', `3: ${chapters.slice(0, 10).map((name) => name.slice(0, -4)).join(', ')}`, '4: Chapter 375, Chapter 376'
    ])
    expect(shelf(['Volume 1.cbz', 'Volume 2.cbz', 'Artbook.cbz'])).toEqual(['1: Volume 1', '2: Volume 2, Artbook'])
  })
})

describe('spreads', () => {
  const pages = (steps: ReturnType<typeof buildSteps>) => steps.map((s) => (s.end ? [...s.pages, 'E'] : s.pages))

  it('pairs pages and ends with an end card', () => {
    expect(pages(buildSteps(5, [], { mode: 'spread', offset: false }))).toEqual([[1, 2], [3, 4], [5, 'E']])
    expect(pages(buildSteps(4, [], { mode: 'spread', offset: false }))).toEqual([[1, 2], [3, 4], ['E']])
  })

  it('shows wide pages alone and restarts pairing after them (ch1)', () => {
    const steps = buildSteps(43, [5, 7, 40], { mode: 'spread', offset: false })
    expect(pages(steps).slice(0, 6)).toEqual([[1, 2], [3, 4], [5], [6], [7], [8, 9]])
    expect(steps.find((s) => s.pages.includes(40))!.pages).toEqual([40])
    expect(pages(steps).slice(-2)).toEqual([[41, 42], [43, 'E']])
  })

  it('handles ch179 wide pages and the offset toggle', () => {
    const steps = buildSteps(40, [12, 27, 32], { mode: 'spread', offset: false })
    for (const wide of [12, 27, 32]) expect(steps.find((s) => s.pages.includes(wide))!.pages).toEqual([wide])
    const offset = buildSteps(6, [], { mode: 'spread', offset: true })
    expect(pages(offset)).toEqual([[1], [2, 3], [4, 5], [6, 'E']])
  })

  it('finds the step for a page and labels it', () => {
    const steps = buildSteps(19, [], { mode: 'spread', offset: false })
    const index = stepIndexForPage(steps, 6)
    expect(steps[index].pages).toEqual([5, 6])
    expect(stepCounter(steps[index], 19)).toBe('Pages 5\u20136 of 19')
    expect(pages(buildSteps(2, [], { mode: 'single', offset: false }))).toEqual([[1], [2], ['E']])
  })
})

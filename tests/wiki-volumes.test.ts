import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { countChapters, parseVolumeSplit, parseWikiVolumes, rankChapterPages, readVolumeList } from '../src/shared/wiki-volumes'

const fixture = (name: string) => readFileSync(resolve(import.meta.dirname, 'fixtures/wikipedia', name), 'utf8')
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

describe('Wikipedia volume split', () => {
  it('reads the printed Tokyo Ghoul:re split from its section of the shared page', () => {
    expect(parseVolumeSplit(fixture('tokyo-ghoul-chapters.wiki'), 'Tokyo Ghoul:re'))
      .toEqual([10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12])
    // A folder-style title matches the same section.
    expect(parseVolumeSplit(fixture('tokyo-ghoul-chapters.wiki'), 'TokyoGhoulRe')).toHaveLength(16)
  })

  it('picks the original series section for its own title', () => {
    const split = parseVolumeSplit(fixture('tokyo-ghoul-chapters.wiki'), 'Tokyo Ghoul')
    expect(split).toHaveLength(14)
    expect(sum(split!)).toBe(143)
  })

  it('parses the live page as fetched (typos like "||" and "{{ Numbered list" included)', () => {
    const volumes = parseWikiVolumes(fixture('tokyo-ghoul-chapters.live-2026-11-22.wiki'), 'Tokyo Ghoul:re')!
    expect(volumes.map((v) => v.volume)).toEqual([...Array(16)].map((_, i) => i + 1))
    // The live page numbers :re chapters 1–179 across 16 volumes, with extras (32.1, 31.5) skipped.
    expect(sum(volumes.map((v) => v.chapters))).toBe(179)
    expect(volumes[0].chapters).toBe(9)
  })

  it('counts bullet lists, skips fractional chapters, extras, comments and the summary', () => {
    expect(parseVolumeSplit(fixture('bullet-list.wiki'), 'Example Quest')).toEqual([3, 4])
  })

  it('says what a list is called: by its heading when that is a name, else by its page', () => {
    const called = (title: string, page = 'List of Tokyo Ghoul chapters') => readVolumeList(fixture('tokyo-ghoul-chapters.wiki'), title, page)?.names
    expect(called('Tokyo Ghoul:re')).toEqual(['Tokyo Ghoul:re'])
    expect(called('Tokyo Ghoul')).toEqual(['Tokyo Ghoul'])
    // Another work of the same world has no list there: what comes is its parent's, and is called that.
    expect(called('Tokyo Ghoul Jack')).toEqual(['Tokyo Ghoul'])
    const parts = ['Part I', 'Part II'].map((part, index) => `== ${part} ==\n{{Graphic novel list|VolumeNumber=${index + 1}|ChapterList={{Numbered list|start=1|a|b}}}}`).join('\n')
    expect(readVolumeList(parts, 'Naruto', 'List of Naruto chapters (Part I)')).toEqual({ volumeMap: [2, 2], names: ['Naruto', 'Part I', 'Part II'] })
    expect(readVolumeList(parts, 'Naruto Gaiden', 'List of Naruto chapters')?.names).not.toContain('Naruto Gaiden')
  })

  it('returns null when no chapter lists exist', () => {
    expect(parseVolumeSplit(fixture('no-chapters.wiki'), 'Example Novel')).toBeNull()
    expect(parseVolumeSplit('', 'Anything')).toBeNull()
    expect(parseVolumeSplit('{{Graphic novel list|VolumeNumber=1|ChapterList={{Numbered list|start=1|a|b', 'x')).toBeNull()
  })

  it('returns null when volumes skip a number', () => {
    const text = [1, 3].map((n) => `{{Graphic novel list|VolumeNumber=${n}|ChapterList={{Numbered list|start=1|a|b}}}}`).join('\n')
    expect(parseVolumeSplit(text, 'x')).toBeNull()
  })

  it('counts numbered list items', () => {
    expect(countChapters('{{Numbered list|start=10\n|{{nihongo|"A"|あ|A}}\n||[[B|b]]\n|C}}\n*10.5. Extra')).toBe(3)
  })

  it('ranks candidate pages', () => {
    const titles = ['Tokyo Ghoul', 'List of Tokyo Ghoul chapters', 'Tokyo Ghoul:re (TV series)', 'List of Tokyo Ghoul episodes']
    expect(rankChapterPages(titles, 'Tokyo Ghoul:re')).toEqual(['List of Tokyo Ghoul chapters'])
    expect(rankChapterPages(['One Piece', 'List of One Piece manga volumes'], 'One Piece')).toEqual(['List of One Piece manga volumes', 'One Piece'])
    expect(rankChapterPages(['List of Naruto chapters'], 'Bleach')).toEqual([])
  })
})

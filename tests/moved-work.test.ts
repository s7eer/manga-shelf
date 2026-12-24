/** A folder is shown for a work whose own is not there: does it look like the right one? */
import { describe, expect, it } from 'vitest'
import { moveDoubts } from '../src/shared/moved-work'
import { parseChapterFiles } from '../src/shared/scan-rules'
import type { Chapter, ScanResult, Series } from '../src/shared/types'

const files = (from: number, to: number, name = (n: number) => `Chapter ${n}.cbz`): string[] => Array.from({ length: to - from + 1 }, (_, index) => name(from + index))
const scan = (rootPath: string, names: string[]): ScanResult => {
  const folderName = rootPath.split('\\').pop()!
  return { rootPath, folderName, chapters: parseChapterFiles(names, folderName), suggestedVolumeMap: null }
}
const work = (title: string, rootPath: string, names: string[], more: Partial<Series> = {}): Series => ({
  id: title, title, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: scan(rootPath, names).chapters as Chapter[], ...more
})
const road = work('Silver Road', 'Q:\\Manga\\Silver Road', files(1, 30))
const gate = work('Copper Gate', 'D:\\Manga\\Copper Gate', files(1, 6))

describe('another folder for a work', () => {
  it('is taken without a word when it is the same one in another place', () => {
    expect(moveDoubts(road, scan('E:\\Old drive\\Silver Road', files(1, 30)), [road, gate])).toBeNull()
    // Two chapters are missing, two are new, and the files have other names now.
    expect(moveDoubts(road, scan('E:\\silver_road', files(3, 32, (n) => `[Group] Silver Road - c${String(n).padStart(3, '0')}.cbz`)), [road, gate])).toBeNull()
    // The name of the folder says more than the title.
    const arabic = work('طريق الفضة', 'Q:\\Manga\\Silver Road', files(1, 30))
    expect(moveDoubts(arabic, scan('E:\\Silver Road (Arabic)', files(1, 30)), [arabic])).toBeNull()
  })
  it('is doubted when it belongs to another work, holds little of this one, or is called like none', () => {
    expect(moveDoubts(road, scan('d:\\manga\\copper gate', files(1, 6)), [road, gate])).toEqual({ ofWork: 'Copper Gate', found: { there: 6, of: 30 } })
    expect(moveDoubts(road, scan('E:\\Silver Road', files(1, 12)), [road, gate])).toEqual({ found: { there: 12, of: 30 } })
    expect(moveDoubts(road, scan('E:\\Paper Moon', files(1, 200)), [road, gate])).toEqual({ called: 'Paper Moon' })
  })
  it('knows the work by its other names', () => {
    const named = { ...road, aliases: ['Paper Moon'] }
    expect(moveDoubts(named, scan('E:\\Paper Moon', files(1, 30)), [named])).toBeNull()
  })
  it('chapters that lie elsewhere are not expected there, and those that were gone before are not either', () => {
    const [first, ...others] = road.chapters
    const mixed = { ...road, chapters: [first, ...others.map((chapter) => ({ ...chapter, absolutePath: `X:\\Downloads\\${chapter.file}` }))], away: gate.chapters }
    expect(moveDoubts(mixed, scan('E:\\Silver Road', files(1, 1)), [mixed])).toBeNull()
  })
  it('single files are looked for by name: only how many are there counts', () => {
    const loose = work('One shot', 'Q:\\Downloads', ['One shot.cbz'], { downloadSource: { folder: 'Q:\\Downloads', layout: 'flat', name: 'One shot' } })
    expect(moveDoubts(loose, { ...scan('E:\\Things', ['One shot.cbz']), loose: true }, [loose, { ...gate, rootPath: 'E:\\Things' }])).toBeNull()
  })
  it('the folder it has already is no other one', () => {
    expect(moveDoubts(road, scan('q:\\manga\\silver road', files(1, 2)), [road])).toBeNull()
  })
})

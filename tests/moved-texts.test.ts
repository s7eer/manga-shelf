/** What was translated of a novel goes along when its chapters lie in other files. */
import { describe, expect, it } from 'vitest'
import { movedTexts } from '../src/shared/moved-texts'
import type { Chapter, Series } from '../src/shared/types'

const chapter = (key: string, file: string, extra: Partial<Chapter> = {}): Chapter => ({ key, number: 1, label: key, file, kind: 'text', variants: [], ...extra })
const novel = (rootPath: string, chapters: Chapter[], extra: Partial<Series> = {}): Series => ({ id: 'n', title: 'N', rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters, ...extra })
const two = [chapter('a', 'Sea.txt#c1'), chapter('b', 'Sea.txt#c2')]

describe('the places of translated chapters', () => {
  it('change with the folder, with the name of the file, and back again', () => {
    const [before, moved] = [novel('C:\\Desktop\\Sea', two), novel('D:\\Books\\Sea', two)]
    const there = [['file:c:/desktop/sea/sea.txt#c1', 'file:d:/books/sea/sea.txt#c1', false], ['file:c:/desktop/sea/sea.txt#c2', 'file:d:/books/sea/sea.txt#c2', false]]
    expect(movedTexts([before], [moved])).toEqual(there)
    expect(movedTexts([moved], [before])).toEqual(there.map(([from, to]) => [to, from, false]))
    // Renamed, or a longer edition from elsewhere.
    expect(movedTexts([before], [novel('C:\\Desktop\\Sea', [chapter('a', 'Sea c9.txt#c1', { absolutePath: 'E:\\Downloads\\Sea c9.txt' }), chapter('z', 'Sea c9.txt#c9')])])).toEqual([['file:c:/desktop/sea/sea.txt#c1', 'file:e:/downloads/sea c9.txt#c1', false]])
    // It was away in between.
    expect(movedTexts([novel('C:\\Desktop\\Sea', [], { away: two })], [novel('C:\\Desktop\\Sea', [chapter('b', 'Sea (1).txt#c2')])])).toEqual([['file:c:/desktop/sea/sea.txt#c2', 'file:c:/desktop/sea/sea (1).txt#c2', false]])
  })
  it('stay with a work that still reads the same file', () => {
    const other = { ...novel('C:\\Desktop\\Sea', two), id: 'other' }
    expect(movedTexts([novel('C:\\Desktop\\Sea', two), other], [novel('D:\\Sea', two), other]).map(([, , copy]) => copy)).toEqual([true, true])
  })
  it('are not looked for where nothing moved, in comics and in works of a site', () => {
    const same = novel('C:\\Sea', two)
    const list = [same]
    expect(movedTexts(list, list)).toEqual([])
    expect(movedTexts([same], [{ ...same, title: 'Another name' }])).toEqual([])
    expect(movedTexts([], [same])).toEqual([])
    const comic = [chapter('1', 'ch1.cbz', { kind: 'zip' })]
    expect(movedTexts([novel('C:\\M', comic)], [novel('D:\\M', comic)])).toEqual([])
    const web = { sourceId: 'larkspur' as const, url: 'https://larkspur.example/series/x/', thumbnail: null, shelved: true, checkedAt: 1 }
    expect(movedTexts([novel('x', [chapter('1', 'https://larkspur.example/?p=1')], { web })], [novel('x', [chapter('1', 'https://larkspur.example/?p=2')], { web })])).toEqual([])
  })
})

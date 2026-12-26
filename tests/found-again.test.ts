/** A work's files were moved, and somebody adds them again: they are the work itself, and no second work or extra version of files that are gone. */
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fileStates } from '../src/main/files-gone'
import { keepChapterKeys, withMoreChapters } from '../src/shared/chapter-list'
import { findAgain, isAgain, lostOf, NOTHING_LOST, pathsOfWork, type FileState, type LostFiles } from '../src/shared/found-again'
import { looseSource } from '../src/shared/loose-files'
import { otherPlaces, placedAt, placesInside } from '../src/shared/moved-work'
import { parseChapterFiles } from '../src/shared/scan-rules'
import type { Chapter, ScanResult, Series } from '../src/shared/types'

const files = (from: number, to: number, name = (n: number) => `Chapter ${n}.cbz`): string[] => Array.from({ length: to - from + 1 }, (_, index) => name(from + index))
const scan = (rootPath: string, names: string[], more: Partial<ScanResult> = {}): ScanResult => {
  const folderName = rootPath.split('\\').pop()!
  return { rootPath, folderName, chapters: parseChapterFiles(names, folderName), suggestedVolumeMap: null, ...more }
}
/** Files that were chosen one by one: each says where it is. */
const chosen = (rootPath: string, title: string, names: string[]): ScanResult => {
  const found = scan(rootPath, names, { folderName: title, loose: true })
  return { ...found, chapters: found.chapters.map((chapter) => ({ ...chapter, absolutePath: `${rootPath}\\${chapter.file}` })) }
}
const work = (title: string, from: ScanResult, more: Partial<Series> = {}): Series => ({
  id: title, title, rootPath: from.rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: from.chapters as Chapter[],
  ...(from.loose ? { downloadSource: looseSource(from) } : {}), ...more
})
const lost = (series: Series, state: FileState = 'gone'): LostFiles => lostOf(series, pathsOfWork(series).map(() => state))
/** Which work each scan is, when these works have lost all their files. "part of" one: only some of its chapters lie there now. */
const pairs = (scans: ScanResult[], works: Series[], gone: Series[] = works, state: FileState = 'gone'): (string | null)[] => said(scans, findAgain(scans, works, new Map(gone.map((series) => [series.id, lost(series, state)]))))
const said = (scans: ScanResult[], found: ReturnType<typeof findAgain>): (string | null)[] => scans.map((one) => { const again = found.get(one); return again ? `${again.whole ? '' : 'part of '}${again.series.id}` : null })
/** The same for one work that has lost only the chapters with these numbers. */
const without = (series: Series, keys: string[], one: ScanResult, state: FileState = 'gone'): string | null =>
  said([one], findAgain([one], [series], new Map([[series.id, lostOf(series, pathsOfWork(series).map(({ key }) => (keys.includes(key) ? state : 'there')))]])))[0]
const numbers = (from: number, to: number): string[] => files(from, to, String)

/** A novel in one file that was chosen by itself. */
const novel = (rootPath: string, file: string, labels: string[]): ScanResult => ({
  rootPath, folderName: file.replace(/\.\w+$/, ''), loose: true, suggestedKind: 'novel', suggestedVolumeMap: null,
  chapters: labels.map((label, index) => ({ key: `${file.length}-${index}`, number: index + 1, label, file: `${file}#${index}`, absolutePath: `${rootPath}\\${file}`, kind: 'text' as const, variants: [] }))
})
const nights = (count: number, of = (n: number) => `Chapter ${n}: Night ${n} of the harbour`): string[] => Array.from({ length: count }, (_, index) => of(index + 1))

const road = work('Silver Road', scan('D:\\Manga\\Silver Road', files(1, 12)))
const gate = work('Copper Gate', scan('D:\\Manga\\Copper Gate', files(1, 12)))

describe('which work it is', () => {
  it('says the name together with the chapters: a whole folder that was moved is found work by work', () => {
    const scans = ['Copper Gate', 'Silver Road', 'Paper Moon'].map((name) => scan(`E:\\New\\Manga\\${name}`, files(1, 12)))
    expect(pairs(scans, [road, gate])).toEqual(['Copper Gate', 'Silver Road', null])
  })
  it('is never a work whose files are there: that is a second copy', () => {
    const copy = scan('E:\\Manga\\Silver Road', files(1, 12))
    expect(pairs([copy], [road, gate], [gate])).toEqual([null])
    // The first six were read and deleted; the copy has everything.
    expect(without(road, numbers(1, 6), copy)).toBeNull()
  })
  it('knows the chapters whatever their files are called now, and one that was left behind is no reason against it', () => {
    expect(pairs([scan('E:\\Manga\\Silver Road', files(2, 14, (n) => `Silver Road - c${String(n).padStart(3, '0')}.cbz`))], [road])).toEqual(['Silver Road'])
    // The chapter that was open could be copied but not deleted; or not even copied, and then the others are read from there.
    expect(without(road, numbers(1, 11), scan('E:\\Manga\\Silver Road', files(1, 12)))).toBe('Silver Road')
    expect(without(road, numbers(1, 11), scan('E:\\Manga\\Silver Road', files(1, 11)))).toBe('part of Silver Road')
  })
  it('a novel is known by its chapters, whatever its only file is called now', () => {
    const harbour = work('Night Harbour', novel('D:\\Down', 'Night Harbour.txt', nights(40)), { workKind: { kind: 'novel', from: 'file' } })
    expect(pairs([novel('D:\\Down', 'Night Harbour - Somebody.txt', nights(40)), novel('D:\\Down', 'Paper Moon.txt', nights(40, (n) => `Chapter ${n}: Moon ${n}`))], [harbour])).toEqual(['Night Harbour', null])
    expect(pairs([novel('E:\\Books', 'harbour final v2.txt', nights(55))], [harbour])).toEqual(['Night Harbour'])
    // Its file is still there: another copy, and nothing was lost.
    expect(pairs([novel('E:\\Books', 'harbour final v2.txt', nights(55))], [harbour], [])).toEqual([null])
  })
  it('a part of the work is the work when its folder is gone, and only a part when its drive is unplugged or the rest is still there', () => {
    const some = scan('E:\\Manga\\Silver Road', files(3, 7))
    expect(pairs([some], [road])).toEqual(['Silver Road'])
    expect(pairs([some], [road], [road], 'away')).toEqual(['part of Silver Road'])
    // It is being moved this very moment, chapter by chapter.
    expect(without(road, numbers(3, 7), some)).toBe('part of Silver Road')
    // Not a chapter in common: later ones, or something else of that name.
    expect(pairs([scan('E:\\Manga\\Silver Road', files(13, 20))], [road])).toEqual([null])
  })
  it('so are chapters of its second folder, when that one was moved', () => {
    const more = scan('E:\\More\\Silver Road', files(13, 20))
    const both = { ...road, folders: [more.rootPath], chapters: [...road.chapters, ...more.chapters.map((chapter) => ({ ...chapter, absolutePath: `${more.rootPath}\\${chapter.file}` }))] as Chapter[] }
    const moved = scan('E:\\Library\\Silver Road', files(13, 21))
    expect(without(both, numbers(13, 20), moved)).toBe('part of Silver Road')
    expect(without(both, numbers(13, 19), moved)).toBeNull()
    // Its first folder is gone, and these are the chapters of the second, where they always were.
    expect(isAgain(both, more, lostOf(both, pathsOfWork(both).map(({ key }) => (Number(key) > 12 ? 'there' : 'gone'))))).toBeNull()
  })
  it('and chapters that have left its list since they were moved', () => {
    const rest = { ...road, chapters: road.chapters.slice(0, 6), away: road.chapters.slice(6) }
    expect(without(rest, numbers(7, 12), scan('E:\\Inbox\\Silver Road', files(7, 12)))).toBe('part of Silver Road')
    expect(without(rest, numbers(7, 12), scan('E:\\Inbox\\Silver Road', files(6, 12)))).toBeNull()
    expect(lostOf(rest, pathsOfWork(rest).map(({ key }) => (Number(key) > 6 ? 'gone' : 'there')))).toMatchObject({ all: false })
  })
  it('goes by the name of its folder, its title and its other names', () => {
    const arabic = { ...road, title: 'طريق الفضة' }
    expect(pairs([scan('E:\\Silver Road', files(1, 12))], [arabic])).toEqual(['Silver Road'])
    expect(pairs([scan('E:\\silver_road', files(1, 12))], [{ ...road, rootPath: 'D:\\x' }])).toEqual(['Silver Road'])
    expect(pairs([scan('E:\\Sword of Silver', files(1, 12))], [{ ...road, aliases: ['Sword of Silver'] }])).toEqual(['Silver Road'])
  })
  it('a folder that was renamed where it lies is known by a part of its name; elsewhere that is another edition', () => {
    const renamed = 'Silver Road (Arabic)'
    expect(pairs([scan(`D:\\Manga\\${renamed}`, files(1, 12))], [road])).toEqual(['Silver Road'])
    expect(pairs([scan(`E:\\Manga\\${renamed}`, files(1, 12))], [road])).toEqual([null])
    // Its drive is only unplugged: nobody has renamed anything on it.
    expect(pairs([scan(`D:\\Manga\\${renamed}`, files(1, 12))], [road], [road], 'away')).toEqual([null])
    // The person deleted one work and put another one of the same length beside it.
    expect(pairs([scan('D:\\Manga\\Paper Moon', files(1, 12))], [road])).toEqual([null])
    // Or its sequel, which is called alike and is longer. A new chapter or two came to a work that was renamed as well.
    expect(pairs([scan('D:\\Manga\\Silver Road Returns', files(1, 20))], [road])).toEqual([null])
    expect(pairs([scan('D:\\Manga\\Silver Road Returns', files(1, 14))], [road])).toEqual(['Silver Road'])
  })
  it('"Arabic" is the name of no work: the folder around it counts', () => {
    const [berserk, naruto] = ['Berserk', 'Naruto'].map((name) => work(`${name} (Arabic)`, scan(`D:\\Manga\\${name}\\Arabic`, files(1, 12))))
    const found = (name: string): ScanResult => scan(`E:\\Manga\\${name}\\Arabic`, files(1, 12), { folderName: `${name} (Arabic)` })
    expect(pairs([found('Naruto'), found('Berserk'), found('Bleach')], [berserk, naruto])).toEqual(['Naruto (Arabic)', 'Berserk (Arabic)', null])
    expect(pairs([found('Berserk')], [{ ...berserk, title: 'بيرسيرك' }, naruto])).toEqual(['Berserk (Arabic)'])
  })
  it('each once: of two folders the one that holds more, of two works the one whose folder is called the same', () => {
    expect(pairs([scan('E:\\A\\Silver Road', files(1, 11)), scan('E:\\B\\Silver Road', files(1, 12))], [road])).toEqual([null, 'Silver Road'])
    const english = work('Naruto', scan('D:\\Naruto EN', files(1, 12)), { id: 'en' }), other = work('Naruto', scan('D:\\Naruto AR', files(1, 12)), { id: 'ar' })
    expect(pairs([scan('E:\\Naruto AR', files(1, 12))], [english, other])).toEqual(['ar'])
  })
  it('a manga is no novel of the same name, and what is read on a site has no files', () => {
    const novel = scan('E:\\Silver Road', files(1, 12), { suggestedKind: 'novel' })
    expect(pairs([novel], [road])).toEqual([null])
    const web = { ...road, rootPath: 'https://site.example/silver-road', web: { sourceId: 'inkwell', url: 'https://site.example/silver-road', thumbnail: null, shelved: true, checkedAt: 1 } } as Series
    expect([pathsOfWork(web), pairs([scan('E:\\Silver Road', files(1, 12))], [web])]).toEqual([[], [null]])
  })
  it('files that were chosen one by one are found in a folder, and the other way round', () => {
    const loose = work('One Piece', chosen('D:\\Downloads', 'One Piece', files(1, 5, (n) => `One Piece ${n}.cbz`)))
    expect(pairs([scan('E:\\Manga\\One Piece', files(1, 5))], [loose])).toEqual(['One Piece'])
    expect(pairs([chosen('E:\\Things', 'Silver Road', files(1, 12, (n) => `Silver Road ${n}.cbz`))], [road])).toEqual(['Silver Road'])
  })
  it('its own folder with other files in it was not moved: a look at that folder says what they are', () => {
    const renamed = scan(road.rootPath, files(1, 12, (n) => `Road ${n}.cbz`))
    expect(isAgain(road, renamed, lost(road))).toBeNull()
    expect(isAgain(road, { ...renamed, rootPath: 'E:\\dl\\Something else' }, lost(road))).toMatchObject({ whole: true })
    expect(isAgain(road, scan('E:\\Silver Road', files(1, 12)), NOTHING_LOST)).toBeNull()
    // Single files share their folder with others, so new names in the same folder are the same work.
    const loose = work('One Piece', chosen('D:\\Downloads', 'One Piece', files(1, 5, (n) => `One Piece ${n}.cbz`)))
    expect(isAgain(loose, chosen('D:\\Downloads', 'One Piece', files(1, 5, (n) => `One Piece - c00${n}.cbz`)), lost(loose))).toMatchObject({ whole: true })
  })
  it('two thousand works beside five hundred folders are compared at once', () => {
    const works = Array.from({ length: 2000 }, (_, n) => work(`Work ${n}`, scan(`D:\\Manga\\Work ${n}`, files(1, 3))))
    const scans = Array.from({ length: 500 }, (_, n) => scan(`E:\\Manga\\Work ${n * 3}`, files(1, 3)))
    const states = new Map(works.map((series) => [series.id, lost(series)]))
    const start = performance.now()
    expect(findAgain(scans, works, states).size).toBe(500)
    expect(performance.now() - start).toBeLessThan(1500)
  })
})

describe('where a work lies after that', () => {
  it('chosen files that are a folder now are watched like every folder, and files out of a folder are only these files', () => {
    const loose = work('One Piece', chosen('D:\\Downloads', 'One Piece', files(1, 5)))
    expect(placedAt(loose, scan('E:\\Manga\\One Piece', files(1, 5)))).toEqual({ rootPath: 'E:\\Manga\\One Piece', downloadSource: undefined })
    expect(placedAt(road, chosen('E:\\Things', 'Silver Road', files(1, 12)))).toEqual({ rootPath: 'E:\\Things', downloadSource: { folder: 'E:\\Things', layout: 'flat', name: 'Silver Road' } })
    expect(placedAt(loose, chosen('E:\\Things', 'OP', files(1, 5))).downloadSource).toEqual({ folder: 'E:\\Things', layout: 'flat', name: 'One Piece' })
  })
  it('one out of a download folder belongs to that folder only as long as it lies in it', () => {
    const source = { folder: 'D:\\Downloads', layout: 'series' as const, name: 'Silver Road' }
    const downloaded = { ...road, rootPath: 'D:\\Downloads\\Silver Road', downloadSource: source }
    expect(placedAt(downloaded, scan('E:\\Manga\\Silver Road', files(1, 12))).downloadSource).toBeUndefined()
    expect(placedAt(downloaded, scan('D:\\Downloads\\Read\\Silver Road', files(1, 12))).downloadSource).toEqual(source)
  })
  it('a named edition folder inside it goes along', () => {
    const coloured = { ...road, editions: [{ name: 'Colour', path: 'D:\\Manga\\Silver Road\\Farbe' }, { name: 'Raw', path: 'D:\\Raws\\Silver Road' }] }
    expect(placedAt(coloured, scan('E:\\Silver Road', files(1, 12))).editions).toEqual([{ name: 'Colour', path: 'E:\\Silver Road\\Farbe' }, { name: 'Raw', path: 'D:\\Raws\\Silver Road' }])
  })
  it('is looked for in a folder that is shown for it, when that is the one around all works', () => {
    expect(placesInside({ rootPath: 'D:\\Old\\Manga\\Silver Road', title: 'طريق الفضة' }, 'E:\\')).toEqual(['E:\\Silver Road', 'E:\\Manga\\Silver Road', 'E:\\Old\\Manga\\Silver Road', 'E:\\طريق الفضة'])
    expect(placesInside({ rootPath: '\\\\nas\\Manga\\Silver Road\\', title: 'Silver Road' }, 'E:\\New')).toEqual(['E:\\New\\Silver Road', 'E:\\New\\Manga\\Silver Road'])
  })
  it('leads to the others that lay beside it: the folder around them first, then those further up', () => {
    const [one, moved] = ['D:\\Old\\Manga\\Silver Road', 'E:\\New\\Manga\\Silver Road']
    expect(otherPlaces('D:\\Old\\Manga\\Copper Gate', one, moved)).toEqual(['E:\\New\\Manga\\Copper Gate'])
    expect(otherPlaces('D:\\Old\\Webtoons\\Tower', one, moved)).toEqual(['E:\\New\\Webtoons\\Tower', 'E:\\New\\Manga\\Tower'])
    // This one was renamed; the others keep their names.
    expect(otherPlaces('D:\\Manga\\Copper Gate', 'D:\\Manga\\Road', 'E:\\Comics\\Silver Road')).toEqual(['E:\\Comics\\Copper Gate'])
    // From quite another place: only a folder of its name beside the new one is worth a look.
    expect(otherPlaces('F:\\Else\\Copper Gate', one, moved)).toEqual(['E:\\New\\Manga\\Copper Gate'])
    expect(otherPlaces('D:\\Copper Gate', 'D:\\Silver Road', 'E:\\Silver Road')).toEqual(['E:\\Copper Gate'])
  })
})

describe('more files for a work that has lost some of its own', () => {
  const goneIn = (series: Series, keys: string[]): ReadonlySet<string> => lostOf(series, pathsOfWork(series).map(({ key }) => (keys.includes(key) ? 'gone' : 'there'))).paths

  it('take the place of those that are gone, under the same key; the others get another version', () => {
    const loose = work('One Piece', chosen('D:\\Downloads', 'One Piece', files(1, 4, (n) => `One Piece ${n}.cbz`)))
    const more = scan('E:\\Manga\\One Piece', files(2, 5, (n) => `OP ${n}.pdf`))
    const joined = withMoreChapters(loose, more, goneIn(loose, ['2', '3']))
    expect([joined.added, joined.editions, joined.replaced]).toEqual([1, 1, 2])
    expect(joined.scan.chapters.map(({ key, file, kind, absolutePath, variants }) => [key, file, kind, absolutePath, variants.length])).toEqual([
      ['1', 'One Piece 1.cbz', 'zip', 'D:\\Downloads\\One Piece 1.cbz', 0],
      ['2', 'OP 2.pdf', undefined, 'E:\\Manga\\One Piece\\OP 2.pdf', 0],
      ['3', 'OP 3.pdf', undefined, 'E:\\Manga\\One Piece\\OP 3.pdf', 0],
      ['4', 'One Piece 4.cbz', 'zip', 'D:\\Downloads\\One Piece 4.cbz', 1],
      ['5', 'OP 5.pdf', undefined, 'E:\\Manga\\One Piece\\OP 5.pdf', 0]
    ])
  })
  it('keep the extra versions the chapter had, but not one of the very same name whose file is gone', () => {
    const colour = (n: number) => ({ name: 'Colour', file: `ch${n}.cbz`, kind: 'zip' as const, absolutePath: `D:\\Colour\\ch${n}.cbz` })
    const series = { ...road, chapters: road.chapters.slice(0, 2).map((chapter, index) => ({ ...chapter, variants: [colour(index + 1)] })) }
    const gone = lostOf(series, pathsOfWork(series).map(({ path }) => (path.includes('Colour') ? 'gone' : 'there'))).paths
    const joined = withMoreChapters(series, scan('E:\\Colour', ['ch1.cbz']), gone)
    expect(joined.scan.chapters.map(({ variants }) => variants.map(({ absolutePath }) => absolutePath))).toEqual([['E:\\Colour\\ch1.cbz'], ['D:\\Colour\\ch2.cbz']])
  })
  it('and when the old files are back, they are the chapters again', () => {
    const joined = withMoreChapters(road, scan('C:\\Trip\\Silver Road', files(3, 4, (n) => `Road ${n}.cbz`)), lost(road).paths)
    const back = keepChapterKeys(joined.scan.chapters as Chapter[], scan(road.rootPath, files(1, 12)).chapters, road.rootPath)
    expect(back.map(({ key, file, variants }) => `${key}=${file}${variants.length ? `+${variants[0].absolutePath}` : ''}`).slice(1, 5)).toEqual([
      '2=Chapter 2.cbz', '3=Chapter 3.cbz+C:\\Trip\\Silver Road\\Road 3.cbz', '4=Chapter 4.cbz+C:\\Trip\\Silver Road\\Road 4.cbz', '5=Chapter 5.cbz'
    ])
  })
})

describe('on the disk', () => {
  let dir: string
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-gone-')) })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('every file says whether it is there, and a drive that is not connected says that', async () => {
    const at = join(dir, 'Work')
    mkdirSync(join(at, 'Volume 1', 'Chapter 3'), { recursive: true })
    for (const name of ['Chapter 1.cbz', 'Chapter 2.cbz']) writeFileSync(join(at, name), 'x')
    const asked = [join(at, 'chapter 1.CBZ'), join(at, 'Chapter 9.cbz'), join(at, 'Volume 1', 'Chapter 3'), join(dir, 'No such work', 'Chapter 1.cbz'), at]
    expect(await fileStates(asked)).toEqual(['there', 'gone', 'there', 'gone', 'there'])
    expect(await fileStates([join(at, 'Chapter 1.cbz'), 'Q:\\Manga\\Chapter 1.cbz'], { isThere: async (path) => !path.startsWith('Q:') })).toEqual(['there', 'away'])
    // A folder that may not be read is no folder that is gone.
    const refused = async (): Promise<string[]> => { throw Object.assign(new Error('no'), { code: 'EPERM' }) }
    expect(await fileStates([join(at, 'Chapter 1.cbz')], { list: refused })).toEqual(['there'])
  })
  it('a drive that sleeps is waited for, but not by somebody who looks at a dialog', async () => {
    const at = join(dir, 'Work', 'Chapter 1.cbz')
    const isThere = async (): Promise<boolean> => { await new Promise((done) => { setTimeout(done, 150) }); return true }
    expect([await fileStates([at], { isThere }), await fileStates([at], { isThere, patienceMs: 20 })]).toEqual([['there'], ['away']])
  })
  it('a work with chapters in many folders is asked about folder by folder, each once', async () => {
    const asked: string[] = []
    const list = async (folder: string): Promise<string[]> => { asked.push(folder); return ['1.cbz'] }
    await fileStates(Array.from({ length: 300 }, (_, n) => `D:\\Manga\\Volume ${n % 3}\\${n}.cbz`), { list, isThere: async () => true })
    expect(asked).toHaveLength(3)
  })
  it('what was moved is lost as a whole', async () => {
    const at = join(dir, 'Naruto')
    mkdirSync(at)
    for (const name of files(1, 3)) writeFileSync(join(at, name), 'x')
    const naruto = work('Naruto', scan(at, files(1, 3)))
    const look = async (): Promise<LostFiles> => lostOf(naruto, await fileStates(pathsOfWork(naruto).map(({ path }) => path)))
    expect(await look()).toMatchObject({ all: false, unplugged: false })
    renameSync(at, join(dir, 'Naruto (new)'))
    const now = await look()
    expect([now.all, now.unplugged, [...now.keys]]).toEqual([true, false, ['1', '2', '3']])
  })
})

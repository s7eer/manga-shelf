/** Where the manga of a backup lies on this PC: found by itself where that is certain, asked for once where it is not. */
import { describe, expect, it } from 'vitest'
import { findPlaces, type Disk } from '../src/main/backup/find-places'
import { foldersToShow, mainPlacesLost, placesIn, Settler } from '../src/main/backup/places'
import { emptyLibrary, type Chapter, type Library, type Progress, type Series } from '../src/shared/types'
import { disk } from './fake-disk'

const chapter = (number: number, extra: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `ch${number}.cbz`, kind: 'zip', variants: [], ...extra })
const work = (id: string, rootPath: string, chapters: Chapter[] = [1, 2, 3].map((number) => chapter(number)), extra: Partial<Series> = {}): Series => ({
  id, title: id, rootPath, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters, ...extra
})
const library = (...series: Series[]): Library => ({ ...emptyLibrary(), series })
/** A chapter as a downloader leaves it: the whole path is known. */
const downloaded = (root: string, count: number): Chapter[] => Array.from({ length: count }, (_, index) => chapter(index + 1, { file: `Chapter ${index + 1}`, kind: 'images', absolutePath: `${root}\\Chapter ${index + 1}` }))

const chaptersIn = (folder: string, count = 3): string[] => Array.from({ length: count }, (_, index) => `${folder}\\ch${index + 1}.cbz`)
const look = async (of: Library, on: Disk, options: { search?: string; near?: string[]; home?: string } = {}) => {
  const places = placesIn(of)
  const found = await findPlaces(places, { disk: on, home: 'C:\\Users\\me', ...options })
  return { places, found, here: Object.fromEntries(places.map((place) => [place.path, found.get(place) ?? null])) }
}

describe('what a library says of folders', () => {
  it('names the folder of every work, and those its other chapters lie in', () => {
    const places = placesIn(library(
      work('a', 'E:\\Manga\\A', downloaded('E:\\Manga\\A', 2)),
      work('b', 'E:\\Manga\\B', [chapter(1), chapter(2, { absolutePath: 'D:\\Downloads\\B\\ch2.cbz', file: 'ch2.cbz' }), chapter(3, { variants: [{ name: 'upscaled', file: 'ch3', kind: 'images', absolutePath: 'C:\\Up\\B\\ch3' }] })], { editions: [{ name: 'Color', path: 'E:\\Color\\B' }] }),
      work('site', 'https://hazelwood.example/manga/x/', [chapter(1, { file: 'https://hazelwood.example/manga/x/1/', kind: 'images', absolutePath: 'D:\\Downloads\\X\\Chapter 1' }), chapter(2, { file: 'https://hazelwood.example/manga/x/2/' })], { web: { sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/x/', thumbnail: null, shelved: true, checkedAt: 1 } }),
      work('loose', 'D:\\Files', [chapter(1, { file: 'Z 1.cbz', absolutePath: 'D:\\Files\\Z 1.cbz' })], { downloadSource: { folder: 'D:\\Files', layout: 'flat', name: 'Z' } }),
      work('novel', 'E:\\Books\\N', [chapter(1, { kind: 'text', file: 'N v01.epub#c1' }), chapter(2, { kind: 'text', file: 'N v01.epub#c2' })])
    ))
    expect(places.map(({ path, works, files, extra }) => [path, works.join(), files.join(), !!extra])).toEqual([
      ['E:\\Manga\\A', 'a', 'Chapter 1,Chapter 2', false], ['E:\\Manga\\B', 'b', 'ch1.cbz,ch3.cbz', false], ['D:\\Downloads\\B', 'b', 'ch2.cbz', false],
      ['C:\\Up\\B', 'b', 'ch3', true], ['E:\\Color\\B', 'b', '', true], ['D:\\Downloads\\X', 'site', 'Chapter 1', false], ['D:\\Files', 'loose', 'Z 1.cbz', false], ['E:\\Books\\N', 'novel', 'N v01.epub', false]
    ])
  })
})

describe('a work that lies in two folders', () => {
  const second = 'F:\\More\\Silver Road 2'
  const road = work('road', 'E:\\Manga\\Silver Road', [chapter(1), chapter(2), chapter(3, { file: 'ch3.cbz', absolutePath: `${second}\\ch3.cbz` }), chapter(4, { file: 'ch4.cbz', absolutePath: `${second}\\Volume 2\\ch4.cbz` })], { folders: [second] })

  it('names both, with what lies in each', () => {
    expect(placesIn(library(road)).map(({ path, files, extra }) => [path, files.join(), !!extra])).toEqual([['E:\\Manga\\Silver Road', 'ch1.cbz,ch2.cbz', false], [second, 'ch3.cbz,Volume 2\\ch4.cbz', false]])
  })
  it('has both where they are now', async () => {
    const { places, found } = await look(library(road), disk(['D:\\Manga\\Silver Road\\ch1.cbz', 'D:\\Manga\\Silver Road\\ch2.cbz', 'G:\\More\\Silver Road 2\\ch3.cbz', 'G:\\More\\Silver Road 2\\Volume 2\\ch4.cbz']))
    const [now] = new Settler(places, found).library(library(road)).series
    expect(now).toMatchObject({ rootPath: 'D:\\Manga\\Silver Road', folders: ['G:\\More\\Silver Road 2'] })
    expect(now.chapters.map(({ absolutePath }) => absolutePath)).toEqual([undefined, undefined, 'G:\\More\\Silver Road 2\\ch3.cbz', 'G:\\More\\Silver Road 2\\Volume 2\\ch4.cbz'])
  })
  it('keeps the way to the one that is not here', async () => {
    const { places, found } = await look(library(road), disk(['D:\\Manga\\Silver Road\\ch1.cbz', 'D:\\Manga\\Silver Road\\ch2.cbz']))
    expect(new Settler(places, found).library(library(road)).series[0]).toMatchObject({ rootPath: 'D:\\Manga\\Silver Road', folders: [second] })
    expect(foldersToShow(library(road), places, found).map(({ path, here }) => [path, here])).toEqual([['E:\\Manga\\Silver Road', 'D:\\Manga\\Silver Road'], [second, null]])
  })
})

describe('found by itself', () => {
  const shelf = library(work('Berserk', 'F:\\Manga\\Berserk'), work('Naruto', 'F:\\Manga\\Naruto'))

  it('where it always was', async () => {
    const { here, places, found } = await look(shelf, disk([...chaptersIn('F:\\Manga\\Berserk'), ...chaptersIn('F:\\Manga\\Naruto')]))
    expect(here).toEqual({ 'F:\\Manga\\Berserk': 'F:\\Manga\\Berserk', 'F:\\Manga\\Naruto': 'F:\\Manga\\Naruto' })
    expect(foldersToShow(shelf, places, found)).toEqual([])
  })

  it('under another letter of the drive', async () => {
    const { here, places, found } = await look(shelf, disk([...chaptersIn('C:\\Windows\\Berserk'), ...chaptersIn('G:\\Manga\\Berserk'), ...chaptersIn('G:\\Manga\\Naruto')]))
    expect(Object.values(here)).toEqual(['G:\\Manga\\Berserk', 'G:\\Manga\\Naruto'])
    expect(foldersToShow(shelf, places, found)).toEqual([{ path: 'F:\\Manga', works: ['Berserk', 'Naruto'], here: 'G:\\Manga' }])
  })

  it('in the folder of the new Windows user', async () => {
    const own = library(work('Berserk', 'C:\\Users\\name\\Downloads\\Manga\\Berserk'))
    expect(Object.values((await look(own, disk(chaptersIn('C:\\Users\\me\\Downloads\\Manga\\Berserk')))).here)).toEqual(['C:\\Users\\me\\Downloads\\Manga\\Berserk'])
  })

  it('beside works that are in the library here', async () => {
    expect(Object.values((await look(shelf, disk([...chaptersIn('D:\\Comics\\Berserk'), ...chaptersIn('D:\\Comics\\Naruto')]), { near: ['D:\\Comics\\Naruto'] })).here)).toEqual(['D:\\Comics\\Berserk', 'D:\\Comics\\Naruto'])
  })

  it('in a folder that is only called “Manga”, by files that say what they are', async () => {
    const loose = (id: string, file: string): Library => library(work(id, 'F:\\Manga', [chapter(1, { file, absolutePath: `F:\\Manga\\${file}` })], { downloadSource: { folder: 'F:\\Manga', layout: 'flat', name: id } }))
    const punch = loose('One Punch Man', 'One Punch Man Vol.1 [EN].cbz')
    expect(Object.values((await look(punch, disk(['G:\\Manga\\One Punch Man Vol.1 [EN].cbz']))).here)).toEqual(['G:\\Manga'])
    expect(Object.values((await look(punch, disk(['D:\\Old PC\\Manga\\One Punch Man Vol.1 [EN].cbz']), { search: 'D:\\Old PC' })).here)).toEqual(['D:\\Old PC\\Manga'])
    // A chapter 1 lies in many folders of that name.
    expect(Object.values((await look(loose('Berserk', 'ch1.cbz'), disk(['G:\\Manga\\ch1.cbz']))).here)).toEqual([null])
  })

  it('but not when only the name is the same', async () => {
    const { here } = await look(shelf, disk([...chaptersIn('F:\\Manga\\Naruto'), 'G:\\Manga\\Berserk\\cover.jpg', 'G:\\Manga\\Berserk\\Volume 1.pdf']))
    expect(here['F:\\Manga\\Berserk']).toBeNull()
  })

  it('and does not ask a thousand times for a folder that is not there', async () => {
    const many = library(...Array.from({ length: 1000 }, (_, index) => work(`w${index}`, `F:\\Manga\\w${index}`)))
    const on = disk(chaptersIn('C:\\Other'))
    await look(many, on)
    expect(on.asked.length).toBeLessThan(20)
  })
})

describe('shown once', () => {
  const shelf = library(
    work('Silver Road', 'E:\\My mangas\\Silver Road', downloaded('E:\\My mangas\\Silver Road', 4)), work('Harbour of Fog', 'E:\\My mangas\\Harbour of Fog', downloaded('E:\\My mangas\\Harbour of Fog', 4)),
    work('Paper Moon:re', 'F:\\Paper moon\\PaperMoonRe')
  )
  const moved = [
    ...[1, 2, 3, 4].flatMap((number) => ['Silver Road', 'Harbour of Fog'].map((name) => `D:\\Stuff\\Comics\\My mangas\\${name}\\Chapter ${number}\\1.jpg`)),
    ...chaptersIn('D:\\Stuff\\Comics\\Paper moon\\PaperMoonRe'), ...chaptersIn('D:\\Stuff\\Comics\\Other')
  ]

  it('says what it could not find, by the folder the person knows', async () => {
    const { places, found } = await look(shelf, disk(moved))
    expect(foldersToShow(shelf, places, found)).toEqual([
      { path: 'E:\\My mangas', works: ['Silver Road', 'Harbour of Fog'], here: null },
      { path: 'F:\\Paper moon\\PaperMoonRe', works: ['Paper Moon:re'], here: null }
    ])
    expect([...mainPlacesLost(shelf, places, found)]).toEqual(['Silver Road', 'Harbour of Fog', 'Paper Moon:re'])
  })

  it.each([
    ['the folder above all of them', 'D:\\Stuff\\Comics'], ['the drive', 'D:\\'], ['one of the folders', 'D:\\Stuff\\Comics\\My mangas'], ['the folder of one work', 'D:\\Stuff\\Comics\\My mangas\\Harbour of Fog']
  ])('finds every work, whichever folder is shown: %s', async (_what, search) => {
    const { here } = await look(shelf, disk(moved), { search })
    expect(here).toEqual({
      'E:\\My mangas\\Silver Road': 'D:\\Stuff\\Comics\\My mangas\\Silver Road', 'E:\\My mangas\\Harbour of Fog': 'D:\\Stuff\\Comics\\My mangas\\Harbour of Fog',
      'F:\\Paper moon\\PaperMoonRe': 'D:\\Stuff\\Comics\\Paper moon\\PaperMoonRe'
    })
  })

  it('takes a folder with another name when the person shows exactly it', async () => {
    const own = library(work('Paper Moon:re', 'F:\\Paper moon\\PaperMoonRe'))
    const on = disk([...chaptersIn('D:\\PM re'), ...chaptersIn('D:\\Other')])
    expect(Object.values((await look(own, on, { search: 'D:\\PM re' })).here)).toEqual(['D:\\PM re'])
    // Shown from above nothing says which of them it is.
    expect(Object.values((await look(own, on, { search: 'D:\\' })).here)).toEqual([null])
  })

  it('tells folders of one name by the folder around them', async () => {
    const own = library(work('Berserk', 'F:\\Manga\\Berserk\\Arabic'), work('Naruto', 'F:\\Manga\\Naruto\\Arabic'))
    const on = disk([...chaptersIn('D:\\M\\Naruto\\Arabic'), ...chaptersIn('D:\\M\\Berserk\\Arabic')])
    expect(Object.values((await look(own, on, { search: 'D:\\M' })).here)).toEqual(['D:\\M\\Berserk\\Arabic', 'D:\\M\\Naruto\\Arabic'])
    expect(Object.values((await look(own, disk(chaptersIn('D:\\M\\Arabic')), { search: 'D:\\M' })).here)).toEqual([null, null])
  })

  it('gives no folder to two works', async () => {
    const own = library(work('one', 'F:\\A\\Berserk'), work('two', 'F:\\B\\Berserk'))
    expect(Object.values((await look(own, disk(chaptersIn('D:\\Berserk')), { search: 'D:\\' })).here).filter(Boolean)).toHaveLength(1)
  })
})

describe('the library in its new place', () => {
  it('has every path that was found changed, and nothing else', async () => {
    const enlarged = (path: string) => ({ name: 'upscaled', file: 'Chapter 2', kind: 'images' as const, absolutePath: path })
    const root = 'E:\\My mangas\\Silver Road'
    const chapters = downloaded(root, 3)
    chapters[1].variants = [enlarged('C:\\Users\\name\\Manga Shelf Upscaled\\Silver Road\\Chapter 2')]
    chapters[2].variants = [enlarged('X:\\Gone\\Chapter 3')]
    const own: Library = {
      ...library(
        work('road', root, chapters, { title: 'Silver Road', downloadSource: { folder: 'E:\\My mangas', layout: 'series', name: 'Silver Road' }, preferredVariants: { 2: 'upscaled', 3: 'upscaled' }, away: [chapter(9)] }),
        work('gone', 'Z:\\Nowhere\\Gone'),
        work('site', 'https://hazelwood.example/manga/x/', [chapter(1, { file: 'https://hazelwood.example/manga/x/1/' })], { web: { sourceId: 'hazelwood', url: 'https://hazelwood.example/manga/x/', thumbnail: null, shelved: true, checkedAt: 1 } })
      ), progress: { road: { chapterKey: '3', page: 4, variant: 'upscaled', updatedAt: 1, other: { chapterKey: '3', page: 1, variant: 'upscaled' } } as Progress, gone: { chapterKey: '1', page: 2, variant: null, updatedAt: 1 } }
    }
    const on = disk([...[1, 2, 3].map((number) => `D:\\My mangas\\Silver Road\\Chapter ${number}\\1.jpg`), 'C:\\Users\\me\\Manga Shelf Upscaled\\Silver Road\\Chapter 2\\1.png', 'D:\\OneDrive\\x.txt'])
    const { places, found } = await look(own, on)
    const settler = new Settler(places, found)
    const [road, gone, site] = settler.library(own).series
    expect(road.rootPath).toBe('D:\\My mangas\\Silver Road')
    expect(road.downloadSource?.folder).toBe('D:\\My mangas')
    expect(road.chapters.map(({ absolutePath }) => absolutePath)).toEqual([1, 2, 3].map((number) => `D:\\My mangas\\Silver Road\\Chapter ${number}`))
    expect(road.chapters[1].variants[0].absolutePath).toBe('C:\\Users\\me\\Manga Shelf Upscaled\\Silver Road\\Chapter 2')
    // What was enlarged and is not on this PC stays in the list, but the pages that are here are opened.
    expect(road.chapters[2].variants[0].absolutePath).toBe('X:\\Gone\\Chapter 3')
    expect(road.preferredVariants).toEqual({ 2: 'upscaled' })
    expect(settler.library(own).progress.road).toMatchObject({ chapterKey: '3', page: 4, variant: null, other: { chapterKey: '3', page: 1, variant: null } })
    expect(gone).toBe(own.series[1])
    expect(site).toBe(own.series[2])
    expect([...settler.gone(own)]).toEqual(['X:\\Gone\\Chapter 3'])
    // Folders of the settings: only what follows from what was found, and is there.
    expect(await settler.folder('E:\\My mangas', on)).toBe('D:\\My mangas')
    expect(await settler.folder('E:\\My mangas\\New', on)).toBeNull()
    expect(await settler.folder('C:\\Users\\me\\Manga Shelf Upscaled', on)).toBe('C:\\Users\\me\\Manga Shelf Upscaled')
    expect(await settler.folder('Q:\\Backups', on)).toBeNull()
  })
})

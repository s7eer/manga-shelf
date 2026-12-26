import { describe, expect, it } from 'vitest'
import type { SourceChapter } from '../src/shared/sources'
import type { Series } from '../src/shared/types'
import { emptyLibrary } from '../src/shared/types'
import { normalizeLibrary, prepareLibraryForSave } from '../src/main/library-store'
import { buildNumberedVolumes, seriesVolumes, volumesWithoutCover } from '../src/shared/volumes'
import { chooseVolumeSplit } from '../src/shared/auto-lookup'
import { numberedSplit } from '../src/shared/volume-lists'
import { chapterListParts } from '../src/shared/wiki-volumes'
import { isOffHome, isShelved, lookupNumbers, lookupTitle, mergeWebChapters, nameFromUrl, sameChapters, webChapters, withoutComicFindings } from '../src/shared/web-series'

const chapter = (number: number | null, url = `https://site.test/c/${number}`, title = `${number}`): SourceChapter => ({ url, title, number, dateText: null })
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => chapter(from + index))
const series = (chapters: SourceChapter[], extra: Partial<Series> = {}): Series => ({
  id: 'one', title: 'One', rootPath: 'https://site.test/manga/one-piece/', volumeMap: null, spreadOffset: false, readingDirection: 'rtl',
  chapters: webChapters(chapters), addedAt: 1,
  web: { sourceId: 'hazelwood', url: 'https://site.test/manga/one-piece/', thumbnail: null, shelved: true, checkedAt: 5 }, ...extra
})

describe('chapters of a site', () => {
  it('become library chapters, oldest first, each number once, specials kept', () => {
    const list = webChapters([chapter(3), chapter(2, 'https://site.test/a'), chapter(2, 'https://site.test/b'), chapter(null, 'https://site.test/extra', 'Extra'), chapter(1)])
    expect(list.map((entry) => entry.label)).toEqual(['Chapter 1', 'Extra', 'Chapter 2', 'Chapter 3'])
    expect(new Set(list.map((entry) => entry.key)).size).toBe(4)
    expect(list[0].file).toBe('https://site.test/c/1')
  })
  it('are refreshed: page counts stay and new ones are named', () => {
    const old = webChapters(range(1, 3)).map((entry) => ({ ...entry, pageCount: 20 }))
    const merged = mergeWebChapters(old, range(1, 5))
    expect(merged.added).toEqual(['4', '5'])
    expect(merged.chapters.map((entry) => entry.pageCount)).toEqual([20, 20, 20, undefined, undefined])
    expect(mergeWebChapters([], range(1, 5)).added).toEqual([])
  })
  it('of a work that came back by its folders are filled in by its site, and none of them is news', () => {
    const notes = [chapter(5), chapter(null, 'https://site.test/extra', 'Side story'), chapter(2), chapter(1)]
    const onDisk = webChapters(notes).map((entry) => ({ ...entry, absolutePath: `F:\\Downloads\\One\\${entry.label}`, kind: 'images' as const }))
    const listed = [chapter(8), chapter(7), chapter(6), chapter(5), chapter(4), chapter(3), chapter(null, 'https://site.test/extra', 'Side story'), chapter(2), chapter(1)]
    const { chapters, added } = mergeWebChapters(onDisk, listed, { partial: true })
    expect(added).toEqual([])
    expect(chapters.map((entry) => [entry.label, !!entry.absolutePath])).toEqual([['Chapter 1', true], ['Chapter 2', true], ['Side story', true], ...[3, 4, 5, 6, 7, 8].map((number) => [`Chapter ${number}`, number === 5])])
    // Places and marks are kept by these.
    for (const old of onDisk) expect(chapters.find((entry) => entry.file === old.file)?.key).toBe(old.key)
    // From then on it is a work like any other.
    expect(mergeWebChapters(chapters, [chapter(9), ...listed]).added).toEqual(['9'])
  })
  it('survive a site in trouble', () => {
    const old = webChapters(range(1, 30))
    expect(mergeWebChapters(old, [])).toEqual({ chapters: old, added: [] })
    expect(mergeWebChapters(old, range(1, 3)).chapters).toBe(old)
  })
})

describe('a novel that was kept as a comic', () => {
  const listed = [chapter(2, undefined, 'الفصل 2: الجسر'), chapter(1, undefined, 'الفصل 1'), chapter(null, 'https://site.test/extra', 'قصة جانبية')]
  it('becomes text and keeps its keys, so nobody loses a place or a mark', () => {
    const old = webChapters(listed)
    const { chapters, added } = mergeWebChapters(old, listed, { novel: true })
    expect(chapters.map((entry) => [entry.key, entry.kind, entry.label])).toEqual([[old[0].key, 'text', 'قصة جانبية'], ['1', 'text', 'الفصل 1'], ['2', 'text', 'الفصل 2: الجسر']])
    expect(added).toEqual([])
    expect(sameChapters(old, chapters)).toBe(false)
    // Also where nothing but the kind has changed.
    expect(sameChapters(old, old.map((entry) => ({ ...entry, kind: 'text' as const })))).toBe(false)
    expect(sameChapters(old, old.map((entry) => ({ ...entry, kind: 'images' as const })))).toBe(true)
  })
  it('loses what was looked up for the comic of its name, and nothing that was chosen by hand', () => {
    const comic = series(listed, { volumeMap: [1, 1], volumeMapSource: 'site', volumesByNumber: true, customCovers: { 1: 'a.webp' }, aliases: ['One'], anilist: { id: 5 } as Series['anilist'] })
    const novel = withoutComicFindings(comic)
    expect(novel).toMatchObject({ volumeMap: null, customCovers: { 1: 'a.webp' }, aliases: ['One'] })
    for (const field of ['anilist', 'volumeMapSource', 'volumesByNumber']) expect(novel).not.toHaveProperty(field)
    expect(withoutComicFindings(series(listed, { volumeMap: [2], volumeMapSource: 'manual' })).volumeMap).toEqual([2])
    expect(withoutComicFindings(series(listed, { volumeMap: [2] })).volumeMap).toEqual([2])
  })
})

describe('volumes of a work with missing chapters', () => {
  it('follow the chapter numbers', () => {
    const volumes = buildNumberedVolumes(webChapters([...range(4, 5), ...range(9, 12), chapter(5.5)]), [3, 4, 4])
    expect(volumes.map((volume) => [volume.number, volume.chapters.map((entry) => entry.key)])).toEqual([[2, ['4', '5', '5.5']], [3, ['9', '10', '11']], [4, ['12']]])
  })
  it('go on in tens after the split, and keep a chapter 0 in the first volume without shifting the rest', () => {
    expect(buildNumberedVolumes(webChapters(range(596, 612)), null).map((volume) => volume.number)).toEqual([60, 61, 62])
    expect(buildNumberedVolumes(webChapters(range(0, 4)), [3]).map((volume) => volume.chapters.length)).toEqual([4, 1])
  })
  it('are used for web series only', () => {
    const web = series(range(11, 20), { customCovers: { 2: 'x.webp' } })
    expect(seriesVolumes(web).map((volume) => volume.number)).toEqual([2])
    expect(volumesWithoutCover(web)).toEqual([])
    expect(seriesVolumes({ ...web, web: undefined }).map((volume) => volume.number)).toEqual([1])
  })
})

describe('volume splits for a work read from a site', () => {
  const volume = (number: number, ...chapters: number[]) => ({ volume: number, chapters })
  it('count a prologue without whole chapters as 0 and give gaps to the volume before', () => {
    expect(numberedSplit([volume(1, 0.01, 0.02), volume(2, 0.03, 1, 2), volume(3, 5, 6)], 8)).toEqual([0, 4, 2])
    expect(buildNumberedVolumes(webChapters(range(1, 7)), [0, 4, 2]).map((entry) => [entry.number, entry.chapters.length])).toEqual([[2, 4], [3, 2], [4, 1]])
  })
  it('are refused when volumes are missing, disagree or know too little', () => {
    expect(numberedSplit([volume(1, 1, 2), volume(3, 5, 6)], 6)).toBeNull()
    expect(numberedSplit([volume(1, 1, 5), volume(2, 4, 9)], 9)).toBeNull()
    expect(numberedSplit([volume(1, 1, 8)], 400)).toBeNull()
  })
  it('may come from a Wikipedia list a little shorter or longer than the site', () => {
    const numbers = Array.from({ length: 100 }, (_, index) => index + 1)
    expect(chooseVolumeSplit(null, [45, 45], numbers, null, true, true)?.source).toBe('wikipedia')
    expect(chooseVolumeSplit(null, [45, 45], numbers)).toBeNull()
    expect(chooseVolumeSplit(null, [30, 30], numbers, null, true, true)).toBeNull()
  })
  it('follow a long Wikipedia list to its parts', () => {
    const page = "Intro {{:List of Bleach chapters (1–187)}} text {{:List of Bleach chapters (188–423)}} [[List of One Piece chapters (1–186)|x]]"
    expect(chapterListParts(page, 'List of Bleach chapters')).toEqual(['List of Bleach chapters (1–187)', 'List of Bleach chapters (188–423)'])
    expect(chapterListParts('[[List of One Piece chapters (1–186)|chapters 1 to 186]]', 'List of One Piece chapters')).toEqual(['List of One Piece chapters (1–186)'])
    expect(chapterListParts('{{Graphic novel list}} [[List of X chapters (1–2)|a]]', 'List of X chapters')).toEqual([])
  })
})

describe('looking a work up', () => {
  it('uses the name in the address when the title is Arabic', () => {
    expect(nameFromUrl('https://site.test/manga/one-piece/')).toBe('one piece')
    expect(nameFromUrl('https://inkwell.example/title/801513ba-a712-498c-8f57-cae55b38cc92')).toBeNull()
    expect(lookupTitle(series([], { title: 'ون بيس' }))).toBe('one piece')
    expect(lookupTitle(series([], { title: 'Berserk' }))).toBe('Berserk')
  })
  it('counts a list with gaps as complete up to its last chapter', () => {
    expect(lookupNumbers(series([...range(2, 3), chapter(6), chapter(6.5)]))).toEqual([1, 2, 3, 4, 5, 6])
    expect(lookupNumbers({ ...series(range(2, 3)), web: undefined })).toEqual([2, 3])
  })
})

describe('the library file', () => {
  it('keeps a web series through saving and loading', () => {
    const saved = JSON.parse(JSON.stringify(prepareLibraryForSave({ ...emptyLibrary(), series: [series([...range(1, 2), chapter(null, 'https://site.test/x', 'Extra')])] })))
    const [loaded] = normalizeLibrary(saved).series
    expect(loaded.web).toEqual({ sourceId: 'hazelwood', url: 'https://site.test/manga/one-piece/', thumbnail: null, shelved: true, checkedAt: 5 })
    expect(loaded.chapters).toHaveLength(3)
    expect(isShelved(loaded)).toBe(true)
    expect(isShelved({ web: { ...loaded.web!, shelved: false } })).toBe(false)
  })
  it('a work that was taken off Home stays in the library, and comes back once it is read on', () => {
    const web = { ...series([]).web!, shelved: false, offHomeAt: 500 }
    expect(normalizeLibrary({ version: 1, series: [series([], { web })] }).series[0].web).toEqual(web)
    expect(isOffHome({ web }, { updatedAt: 499 })).toBe(true)
    expect(isOffHome({ web }, undefined)).toBe(true)
    expect(isOffHome({ web }, { updatedAt: 501 })).toBe(false)
    // Read, or taken off, while the clock stood ahead: that time says nothing.
    const later = Date.now() + 3000 * 86_400_000
    expect(isOffHome({ web }, { updatedAt: later })).toBe(true)
    expect(isOffHome({ web: { ...web, offHomeAt: later } }, { updatedAt: 501 })).toBe(false)
    // On the shelf, or never taken off.
    expect(isOffHome({ web: { ...web, shelved: true } }, { updatedAt: 1 })).toBe(false)
    expect(isOffHome({ web: { ...web, offHomeAt: undefined } }, { updatedAt: 1 })).toBe(false)
    expect(isOffHome({}, { updatedAt: 1 })).toBe(false)
  })
  it('remembers that a work came back by its folders, until its site was asked', () => {
    const web = { ...series([]).web!, checkedAt: 0, partial: true as const }
    expect(normalizeLibrary({ version: 1, series: [series([], { web })] }).series[0].web).toEqual(web)
    expect(normalizeLibrary({ version: 1, series: [series([], { web: { ...web, partial: 'x' as never } })] }).series[0].web).not.toHaveProperty('partial')
  })
  it('drops an address that is not one', () => {
    expect(normalizeLibrary({ series: [{ ...series(range(1, 2)), web: { sourceId: 'hazelwood', url: 'C:\\x' } }] }).series[0].web).toBeUndefined()
  })
})

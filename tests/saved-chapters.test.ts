/**
 * Chapters somebody saved, on a drive that is not always there. The site may take them down meanwhile (that is why people
 * save them), the drive may be unplugged, the folder moved, or the app new on another PC: none of it may cost a chapter.
 */
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { driveNumber, withOtherLetter } from '../src/main/download-place'
import { Drives } from '../src/main/drives'
import { LookupError } from '../src/main/lookup'
import { NOTE, SavedChapters, type ChapterNote } from '../src/main/saved-chapters'
import { isSavedHere, withWorks, workFromNotes } from '../src/main/saved-works'
import { chapterFolderName } from '../src/main/source-downloads'
import { SourceService } from '../src/main/sources/service'
import type { DownloadChapter } from '../src/shared/download-folders'
import type { SourceChapter } from '../src/shared/sources'
import { savedStay } from '../src/renderer/src/library/work-facts'
import { emptyLibrary, type Chapter } from '../src/shared/types'
import { withMovedFolder } from '../src/shared/moved-downloads'
import { inStepWithDisk, mergeWebChapters, webChapters, withSavedChapters, withUnlisted } from '../src/shared/web-series'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const folder = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-saved-')); dirs.push(dir); return dir }

const WORK = 'https://site.test/work/a'
/** A chapter as the app saves it. */
function save(root: string, name: string, note: Partial<ChapterNote> = {}): { folder: string; chapterUrl: string } {
  const at = join(root, 'Silver Bravo', name)
  mkdirSync(at, { recursive: true })
  for (const page of ['001.jpg', '002.jpg']) writeFileSync(join(at, page), Buffer.from([0xff, 0xd8, 0xff, 1, 0xff, 0xd9]))
  const chapterUrl = note.chapterUrl ?? `${WORK}/${name.replace(/\D+/g, '')}`
  writeFileSync(join(at, NOTE), JSON.stringify({ version: 1, sourceId: 'hazelwood', workUrl: WORK, workTitle: 'Silver Bravo', chapterTitle: name, pages: ['https://img.test/1.jpg', 'https://img.test/2.jpg'], ...note, chapterUrl }))
  return { folder: at, chapterUrl }
}
const entry = (saved: { folder: string; chapterUrl: string }) => ({ sourceId: 'hazelwood' as const, workUrl: WORK, ...saved })

/** What the app calls the folder of an extra that came out after chapter 12. */
const EXTRA = chapterFolderName('Bonus Story', null, 20, 12)

describe('the list of saved chapters', () => {
  it('tells a chapter that was deleted from one whose drive or folder is away', async () => {
    const root = join(folder(), 'Downloads'), list = new SavedChapters(folder())
    const [one, two] = ['Chapter 1', 'Chapter 2'].map((name) => save(root, name))
    for (const saved of [one, two]) list.add(entry(saved))
    list.add(entry({ folder: 'Q:\\Manga\\Silver Bravo\\Chapter 3', chapterUrl: `${WORK}/3` }))
    rmSync(two.folder, { recursive: true })
    const states = async () => (await list.known()).map((saved) => [saved.chapterUrl.split('/').pop(), saved.away === true])
    // Of the second nothing is left. The third lies on a drive that is not plugged in.
    expect(await states()).toEqual([['1', false], ['3', true]])
    // The whole folder was moved, or its drive has another letter.
    renameSync(root, `${root} moved`)
    expect(await states()).toEqual([['1', true], ['2', true], ['3', true]])
    // What can be read now is only what is here.
    expect(await list.list(WORK)).toEqual([])
  })
  it('asks a computer on the network once, not once for every chapter, and none of them is read before it has answered', async () => {
    const asked: string[] = []
    const list = new SavedChapters(folder(), new Drives(async (root) => { asked.push(root); await new Promise((done) => setTimeout(done, 80)); return false }))
    for (let number = 1; number <= 200; number++) list.add(entry({ folder: `\\\\nas\\manga\\Silver Bravo\\Chapter ${number}`, chapterUrl: `${WORK}/${number}` }))
    expect((await list.known()).every((saved) => saved.away)).toBe(true)
    expect(await list.pages(`${WORK}/7`)).toBeNull()
    expect(asked).toEqual(['\\\\nas\\manga\\'])
  })
  it('says what a work is called and what is saved of it, by the notes in the folders', async () => {
    const root = folder(), list = new SavedChapters(folder())
    for (const saved of [save(root, 'Chapter 1'), save(root, 'Chapter 12 - The Bridge', { chapterTitle: '12 - The Bridge' }), save(root, EXTRA, { chapterTitle: 'Bonus Story', chapterUrl: `${WORK}/bonus` })]) list.add(entry(saved))
    list.add({ sourceId: 'hazelwood', workUrl: `${WORK}-other`, chapterUrl: `${WORK}-other/1`, folder: join(root, 'Silver Bravo', 'Chapter 1') + '-x' })
    expect(await workFromNotes(list, WORK)).toMatchObject({ sourceId: 'hazelwood', url: WORK, title: 'Silver Bravo', chapters: [
      // An extra has a number in its folder's name only, to stand after the chapter it came with.
      { url: `${WORK}/bonus`, title: 'Bonus Story', number: null, folder: join(root, 'Silver Bravo', EXTRA) },
      { url: `${WORK}/12`, title: '12 - The Bridge', number: 12, place: 12 }, { url: `${WORK}/1`, title: 'Chapter 1', number: 1, place: 1 }
    ] })
    expect(await workFromNotes(list, 'https://site.test/nothing')).toBeNull()
  })
})

describe('chapters found in a folder', () => {
  const found = (at: string): DownloadChapter => ({ name: at.split('\\').pop()!, path: at, kind: 'images', number: 1, key: '1', label: '1' })
  it('belong to the work their note names, also when the folder is a copy of the one that is known', async () => {
    const root = join(folder(), 'Downloads'), copy = join(folder(), 'Copy'), list = new SavedChapters(folder())
    const chapters = ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4', 'Chapter 5'].map((name) => save(root, name))
    for (const saved of chapters) list.add(entry(saved))
    cpSync(root, copy, { recursive: true })
    const again = await withWorks(list, chapters.map((saved) => found(saved.folder.replace(root, copy))))
    expect(again.map((chapter) => chapter.saved?.chapterUrl)).toEqual(chapters.map((saved) => saved.chapterUrl))
    // The first one goes on being the one that is read.
    expect((await list.list(WORK)).every((saved) => saved.folder!.startsWith(root))).toBe(true)
  })
  it('belong to the work of their note also when its site has another address now', async () => {
    const NOW = WORK.replace('site.test', 'new-site.test'), today = (_id: string, url: string): string => url.replace('https://site.test/', 'https://new-site.test/')
    const root = join(folder(), 'Downloads'), copy = join(folder(), 'Copy'), list = new SavedChapters(folder())
    const chapters = ['Chapter 1', 'Chapter 2'].map((name) => save(root, name))
    for (const saved of chapters) list.add(entry(saved))
    list.move('hazelwood', 'https://new-site.test', ['https://site.test'])
    list.today = today
    cpSync(root, copy, { recursive: true })
    const copies = chapters.map((saved) => found(saved.folder.replace(root, copy)))
    // A second copy of a chapter that is here, and one on a computer that never knew the old address.
    expect((await withWorks(list, copies)).map((chapter) => chapter.saved?.workUrl)).toEqual([NOW, NOW])
    expect((await list.list()).map((saved) => saved.folder!.startsWith(root))).toEqual([true, true])
    const other = new SavedChapters(folder())
    other.today = today
    expect((await withWorks(other, copies)).map((chapter) => [chapter.saved?.workUrl, chapter.saved?.chapterUrl])).toEqual([[NOW, `${NOW}/1`], [NOW, `${NOW}/2`]])
    expect(await other.pages(`${NOW}/2`)).toHaveLength(2)
    expect(await isSavedHere(new SavedChapters(folder()), copies[0].path, undefined, (work) => work === NOW)).toBe(false)
    const third = new SavedChapters(folder())
    third.today = today
    expect(await isSavedHere(third, copies[0].path, undefined, (work) => work === NOW)).toBe(true)
  })
  it('are not asked for a note one by one where none of the first has one', async () => {
    const root = folder(), asked: string[] = []
    const plain = Array.from({ length: 9 }, (_, index) => { const at = join(root, 'Work', `Chapter ${index}`); mkdirSync(at, { recursive: true }); return found(at) })
    const list = new SavedChapters(folder())
    const learn = list.learn.bind(list)
    list.learn = async (at) => { asked.push(at); return learn(at) }
    expect(await withWorks(list, plain)).toEqual(plain)
    expect(asked).toHaveLength(3)
  })
})

describe('a saved chapter whose drive takes its time', () => {
  /** The disk answers after `driveMs`, the site after `siteMs`, or it says after them that nobody is there. */
  const reader = (driveMs: number, site: boolean, siteMs = 0) => {
    const asked: string[] = []
    const connector = { info: { id: 'hazelwood', name: 'S', baseUrl: 'https://site.test', language: 'ar', hasSearch: true }, imageHostSuffixes: [], chapterPages: async (url: string) => { asked.push(url); await new Promise((done) => setTimeout(done, siteMs)); if (!site) throw new LookupError('offline'); return { chapterUrl: url, images: ['https://site.test/online.jpg'] } } }
    const saved = { pages: async () => { await new Promise((done) => setTimeout(done, driveMs)); return ['https://site.test/saved.jpg'] }, picture: async () => null, has: () => false, size: async () => null }
    return { asked, service: new SourceService({ connectors: [connector as never], saved, slowDriveMs: 60 }) }
  }
  const pages = async (at: ReturnType<typeof reader>) => { const from = Date.now(); const answer = await at.service.chapterPages('hazelwood', `${WORK}/1`); return { images: answer.ok ? answer.value.images : answer.error, ms: Date.now() - from } }
  it('is read from there when it answers, and nobody asks the site', async () => {
    const at = reader(5, true)
    expect((await pages(at)).images).toEqual(['https://site.test/saved.jpg'])
    expect(at.asked).toEqual([])
  })
  it('opens from its site while a computer on the network that is switched off is waited for', async () => {
    const { images, ms } = await pages(reader(5000, true))
    expect(images).toEqual(['https://site.test/online.jpg'])
    expect(ms).toBeLessThan(2000)
  })
  it('is waited for when the site does not answer either', async () => {
    expect((await pages(reader(400, false))).images).toEqual(['https://site.test/saved.jpg'])
  })
  it('opens as soon as the drive has woken up, however long the site keeps silent', async () => {
    for (const site of [true, false]) {
      const { images, ms } = await pages(reader(300, site, 3000))
      expect(images).toEqual(['https://site.test/saved.jpg'])
      expect(ms).toBeLessThan(2000)
    }
  })
})

it('what stays on the drive is said before their work leaves the library', () => {
  const chapters = webChapters(listed(...range(1, 40)))
  expect([savedStay({ chapters }), savedStay({ chapters: onDisk(chapters, [3]) }), savedStay({ chapters: onDisk(chapters, range(1, 30)) })])
    .toEqual(['', ' Its saved chapter stays in your download folder.', ' Its 30 saved chapters stay in your download folder.'])
})

describe('the folder for downloads at another place', () => {
  /** Two chapters in "Downloads", which is then moved as a whole, and one that joined a folder work and has no note. */
  function moved() {
    const parent = folder(), before = join(parent, 'Downloads'), now = join(parent, 'New drive', 'Manga'), list = new SavedChapters(folder())
    for (const name of ['Chapter 1', 'Chapter 2']) list.add(entry(save(before, name)))
    const joined = save(before, 'Chapter 7')
    rmSync(join(joined.folder, NOTE))
    list.add({ ...entry(joined), joined: true, better: join(before, 'better') })
    mkdirSync(join(parent, 'New drive'))
    renameSync(before, now)
    return { list, before, now, parent }
  }
  it('is found when its work is read on another site by now, and the notes in it still say the former one', async () => {
    const place = folder(), before = join(place, 'Downloads'), now = join(place, 'Moved'), list = new SavedChapters(folder())
    const { chapterUrl, folder: at } = save(before, 'Chapter 1')
    list.add(entry({ chapterUrl, folder: at }))
    list.moveTo({ sourceId: 'custom:new.test', url: 'https://new.test/a' }, [[chapterUrl, 'https://new.test/a/ch-1']])
    renameSync(before, now)
    expect(await list.isMoved(before, now)).toBe(true)
  })
  it('is known by the very same chapters in it, and nothing else is taken for it', async () => {
    const { list, before, now, parent } = moved()
    expect(await list.isMoved(before, now)).toBe(true)
    // Another folder the app saved chapters in: they are not the ones from there.
    const other = join(parent, 'Other')
    save(other, 'Chapter 1', { chapterUrl: `${WORK}-other/1` })
    expect(await list.isMoved(before, other)).toBe(false)
    expect(await list.isMoved(before, parent)).toBe(false)
    expect(await new SavedChapters(folder()).isMoved(before, now)).toBe(false)
  })
  it('takes the list along, also what has no note', async () => {
    const { list, before, now } = moved()
    expect(await list.follow(before, now)).toEqual([])
    expect((await list.list(WORK)).map((saved) => saved.folder)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 7'].map((name) => join(now, 'Silver Bravo', name)))
    expect(list.get(`${WORK}/7`)).toMatchObject({ joined: true, better: join(now, 'better') })
    expect(list.of(join(before, 'Silver Bravo', 'Chapter 1'))).toBeUndefined()
  })
  it('that is only a part of it leaves the rest where it was, for the day its drive is plugged in again', async () => {
    const { list, before, now } = moved()
    rmSync(join(now, 'Silver Bravo', 'Chapter 2'), { recursive: true })
    const left = join(before, 'Silver Bravo', 'Chapter 2')
    expect(await list.follow(before, now)).toEqual([left])
    expect(['1', '2', '7'].map((number) => list.get(`${WORK}/${number}`)?.folder)).toEqual([join(now, 'Silver Bravo', 'Chapter 1'), left, join(now, 'Silver Bravo', 'Chapter 7')])
    expect((await list.known(WORK)).map((saved) => saved.away)).toEqual([undefined, true, undefined])
  })
  it('is known by a chapter that joined a folder work, too, by the number of its pages', async () => {
    const parent = folder(), before = join(parent, 'Downloads'), now = join(parent, 'Manga'), list = new SavedChapters(folder())
    const joined = save(before, 'Chapter 7')
    rmSync(join(joined.folder, NOTE))
    list.add({ ...entry(joined), joined: true, pageCount: 2 })
    renameSync(before, now)
    expect(await list.isMoved(before, now)).toBe(true)
    // Another downloader may have saved the very same chapter: where nobody said that downloads go there, only a note counts.
    expect(await list.isMoved(before, now, true)).toBe(false)
    // The same names, and another chapter in them.
    writeFileSync(join(now, 'Silver Bravo', 'Chapter 7', '003.jpg'), 'x')
    expect(await list.isMoved(before, now)).toBe(false)
  })
  it('is found again when its drive has another letter, and no copy on another drive is taken for it', async () => {
    const numbers: Record<string, number> = { 'C:\\Manga': 11, 'D:\\Manga': 12, 'G:\\Manga': 7 }
    expect(await withOtherLetter('E:\\Manga', 7, async (at) => numbers[at] ?? null)).toBe('G:\\Manga')
    expect(await withOtherLetter('E:\\Manga', 8, async (at) => numbers[at] ?? null)).toBeNull()
    expect(await withOtherLetter('\\\\nas\\manga', 7, async () => 7)).toBeNull()
  })
  it('of a drive the number is the same in every folder, and what does not answer has none', async () => {
    const here = folder()
    expect(await driveNumber(here)).toBe(await driveNumber(tmpdir()))
    expect(await driveNumber(join(here, 'gone'))).toBeNull()
    expect(await driveNumber(here, 0, new Drives(() => new Promise(() => {})))).toBeNull()
  })
  it('works that were put into it one by one are found there once their old folders are gone', async () => {
    const parent = folder(), before = join(parent, 'Pictures'), now = join(parent, 'Manga'), list = new SavedChapters(folder())
    const noted = save(before, 'Chapter 1'), joined = join(before, 'Silver Delta', 'Chapter 7')
    list.add(entry(noted))
    cpSync(noted.folder, joined, { recursive: true })
    rmSync(join(joined, NOTE))
    list.add({ ...entry({ folder: joined, chapterUrl: `${WORK}-d/7` }), joined: true, pageCount: 2 })
    cpSync(before, now, { recursive: true })
    // Both are there: what is read goes on being read where it is.
    expect(await list.movedInto(now)).toEqual([])
    for (const work of ['Silver Bravo', 'Silver Delta']) rmSync(join(before, work), { recursive: true })
    const found = await list.movedInto(now)
    expect(found).toEqual(['Silver Bravo', 'Silver Delta'].map((work) => [join(before, work), join(now, work)]))
    for (const [from, to] of found) await list.follow(from, to)
    expect((await list.list()).map((saved) => saved.folder)).toEqual([join(now, 'Silver Bravo', 'Chapter 1'), join(now, 'Silver Delta', 'Chapter 7')])
    expect(await list.movedInto(now)).toEqual([])
  })
  it('takes the library along: chapters from sites, folder works in it, and enlarged pages', () => {
    const chapter = (key: string, more: Partial<Chapter> = {}): Chapter => ({ key, number: Number(key), label: `Chapter ${key}`, file: `${WORK}/${key}`, variants: [], ...more })
    const base = { volumeMap: null, spreadOffset: false, readingDirection: 'rtl' as const, addedAt: 1 }
    const library = { ...emptyLibrary(), series: [
      { ...base, id: 'web', title: 'Silver Bravo', rootPath: WORK, chapters: [chapter('1', { absolutePath: 'E:\\Manga\\Silver Bravo\\Chapter 1', variants: [{ name: 'upscaled', file: 'x', absolutePath: 'E:\\Manga\\better\\1' }] }), chapter('2')] },
      { ...base, id: 'folder', title: 'Old', rootPath: 'e:\\manga\\Old', chapters: [chapter('1')], downloadSource: { folder: 'E:\\Manga', layout: 'series' as const, name: 'Old' }, away: [chapter('9', { absolutePath: 'E:\\Manga\\Old\\Chapter 9' })] },
      { ...base, id: 'other', title: 'Other', rootPath: 'E:\\Manga too\\Other', chapters: [chapter('1')] }
    ] }
    const after = withMovedFolder(library, 'E:\\Manga', 'G:\\Saved')
    expect(after.series[0].chapters[0]).toMatchObject({ absolutePath: 'G:\\Saved\\Silver Bravo\\Chapter 1', variants: [{ absolutePath: 'G:\\Saved\\better\\1' }] })
    expect(after.series[1]).toMatchObject({ rootPath: 'G:\\Saved\\Old', downloadSource: { folder: 'G:\\Saved' }, away: [{ absolutePath: 'G:\\Saved\\Old\\Chapter 9' }] })
    expect(after.series[2]).toBe(library.series[2])
    expect(withMovedFolder(after, 'E:\\Manga', 'G:\\Saved')).toBe(after)
    // A drive itself can be the new place.
    const flat = { ...library, series: [{ ...library.series[1], rootPath: 'E:\\Manga' }] }
    expect(withMovedFolder(flat, 'E:\\Manga', 'G:\\').series[0]).toMatchObject({ rootPath: 'G:\\', downloadSource: { folder: 'G:\\' }, away: [{ absolutePath: 'G:\\Old\\Chapter 9' }] })
    // What was not brought along stays where it was.
    const part = withMovedFolder(library, 'E:\\Manga', 'G:\\Saved', ['E:\\Manga\\Silver Bravo\\Chapter 1', 'E:\\Manga\\Old'])
    expect(part.series[0].chapters[0]).toMatchObject({ absolutePath: 'E:\\Manga\\Silver Bravo\\Chapter 1', variants: [{ absolutePath: 'G:\\Saved\\better\\1' }] })
    expect(part.series[1]).toMatchObject({ rootPath: 'e:\\manga\\Old', downloadSource: { folder: 'E:\\Manga' }, away: [{ absolutePath: 'E:\\Manga\\Old\\Chapter 9' }] })
    // A second folder of a work goes along, or stays, with the chapters in it.
    const two = { ...library, series: [{ ...library.series[2], folders: ['E:\\Manga\\Other 2'], chapters: [chapter('1'), chapter('2', { absolutePath: 'E:\\Manga\\Other 2\\Volume 1\\Chapter 2' })] }] }
    expect(withMovedFolder(two, 'E:\\Manga', 'G:\\Saved').series[0]).toMatchObject({ rootPath: 'E:\\Manga too\\Other', folders: ['G:\\Saved\\Other 2'], chapters: [{}, { absolutePath: 'G:\\Saved\\Other 2\\Volume 1\\Chapter 2' }] })
    expect(withMovedFolder(two, 'E:\\Manga', 'G:\\Saved', ['E:\\Manga\\Other 2'])).toBe(two)
  })
})

const listed = (...numbers: number[]): SourceChapter[] => numbers.map((number) => ({ url: `${WORK}/${number}`, title: `Chapter ${number}`, number, dateText: null })).reverse()
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const place = (number: number | string): string => `E:\\Manga\\Silver Bravo\\Chapter ${number}`
const onDisk = (chapters: Chapter[], numbers: number[]): Chapter[] => chapters.map((chapter) => (numbers.includes(chapter.number) ? { ...chapter, absolutePath: place(chapter.number), kind: 'images' as const } : chapter))
const mine = (number: number | null, title = `Chapter ${number}`, more: { place?: number; url?: string } = {}) => ({ url: `${WORK}/${number ?? title}`, title, number, dateText: null, folder: place(number ?? title), place: number ?? 0, ...more })

describe('chapters the site took down', () => {
  it('stay in the library while they are saved, wherever their drive is', () => {
    const before = onDisk(webChapters(listed(...range(1, 10))), range(1, 10))
    const { chapters } = mergeWebChapters(before, listed(...range(5, 10)))
    expect(chapters.map((chapter) => chapter.key)).toEqual(range(1, 10).map(String))
  })
  it('keep their place in the library while their drive is away, and only then', () => {
    const before = onDisk(webChapters(listed(...range(1, 4))), [1, 2, 3])
    const saved = (number: number, away?: true) => ({ sourceId: 'hazelwood' as const, workUrl: WORK, chapterUrl: `${WORK}/${number}`, folder: place(number), ...(away ? { away } : {}) })
    expect(inStepWithDisk(before, [saved(1), saved(2, true), saved(3, true)])).toBe(before)
    // The folder of chapter 2 was deleted: it is read from its site again.
    expect(inStepWithDisk(before, [saved(1), saved(3, true)]).map((chapter) => chapter.absolutePath)).toEqual([place(1), undefined, place(3), undefined])
    expect(inStepWithDisk(before, [saved(1), saved(3)])[1]).not.toHaveProperty('kind')
  })
  it('of a novel stay as well, whose text the app keeps without a folder', () => {
    const before = webChapters(listed(...range(1, 6)), { novel: true }).map((chapter) => (chapter.number < 3 ? { ...chapter, kept: true as const } : chapter))
    const { chapters } = mergeWebChapters(before, listed(...range(3, 6)), { novel: true })
    expect(chapters.map((chapter) => [chapter.number, chapter.kept])).toEqual([[1, true], [2, true], [3, undefined], [4, undefined], [5, undefined], [6, undefined]])
    // The mark outlives a fresh list.
    expect(mergeWebChapters(before, listed(...range(1, 6)), { novel: true }).chapters.filter((chapter) => chapter.kept)).toHaveLength(2)
  })
  it('stand on the page of the work, too, where they can be read', () => {
    const library = { chapters: webChapters(listed(...range(1, 6))) }
    const site = listed(3, 4, 6, 7)
    const page = withUnlisted(site, library, new Set([1, 2, 5].map((number) => `${WORK}/${number}`)))
    expect(page.map((chapter) => chapter.number)).toEqual([7, 6, 5, 4, 3, 2, 1])
    // Not those that are not here, and the very same list where there is nothing to add.
    expect(withUnlisted(site, library, new Set([`${WORK}/1`])).map((chapter) => chapter.number)).toEqual([7, 6, 4, 3, 1])
    expect(withUnlisted(site, library, new Set())).toBe(site)
  })
  it('come back into a list that has lost them, in their place and with the key their marks go by', () => {
    const left = onDisk(webChapters(listed(...range(5, 10))), range(5, 10))
    const back = withSavedChapters(left, range(1, 10).map((number) => mine(number)))
    expect(back.map((chapter) => [chapter.key, chapter.label, chapter.absolutePath])).toEqual(range(1, 10).map((number) => [String(number), `Chapter ${number}`, place(number)]))
    // From the middle, with an extra after the chapter it came with.
    const holes = webChapters(listed(1, 2, 5, 6))
    expect(withSavedChapters(holes, [mine(3), mine(4), mine(null, 'Side story', { place: 3.2 })]).map((chapter) => chapter.label)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3', 'Side story', 'Chapter 4', 'Chapter 5', 'Chapter 6'])
  })
  it('do not stand beside the same chapter under a new address, and nothing changes without them', () => {
    const chapters = webChapters(listed(...range(1, 6)))
    expect(withSavedChapters(chapters, [mine(3), mine(4, 'Chapter 4', { url: `${WORK}/old-upload-4` })])).toBe(chapters)
    expect(withSavedChapters(chapters, [])).toBe(chapters)
  })
  it('find their season when the numbers begin anew', () => {
    const seasons = [...range(1, 4).map((number) => ({ season: 1, number })), ...range(1, 4).map((number) => ({ season: 2, number }))]
    const chapter = ({ season, number }: { season: number; number: number }): SourceChapter => ({ url: `${WORK}/s${season}-${number}`, title: `S${season} - Chapter ${number}`, number, dateText: null })
    const all = webChapters(seasons.map(chapter).reverse())
    const without = all.filter((entry) => entry.label !== 'S1 - Chapter 3')
    const back = withSavedChapters(without, [{ ...chapter({ season: 1, number: 3 }), folder: place('s1-3'), place: 3 }])
    expect(back.map((entry) => entry.label)).toEqual(all.map((entry) => entry.label))
  })
})

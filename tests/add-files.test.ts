import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { scanChosen } from '../src/main/add-files'
import { AutoImporter } from '../src/main/auto-import'
import { scanFolder } from '../src/main/scanner'
import type { ScanResult } from '../src/shared/types'
import { makePng, makeZip } from './fixtures'
import { epubFiles, story, type BookOptions } from './fixtures/books'

let dir: string
let count = 0
const stored: string[] = []
const covers = { importBytes: async (prefix: string, volume: number, bytes: Uint8Array) => { const name = `${prefix}_v${volume}_${bytes.length}.png`; stored.push(name); return name } }
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-add-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Files by their path; a name that ends in "/" is a folder with a picture in it. */
function lay(files: Record<string, Buffer | string> | string[]): string {
  const root = join(dir, `case-${++count}`)
  for (const [name, bytes] of Array.isArray(files) ? files.map((file) => [file, 'x'] as const) : Object.entries(files)) {
    const path = join(root, name.endsWith('/') ? `${name}001.png` : name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes)
  }
  return root
}
const book = (title: string, extra: Partial<BookOptions> = {}): Buffer => makeZip(epubFiles({
  title, pages: [1, 2, 3].map((n) => ({ file: `${n}.xhtml`, html: story(n) })), contents: [1, 2, 3].map((n) => [`Chapter ${n}`, `${n}.xhtml`]),
  cover: 'c.png', pictures: [{ file: 'c.png', data: makePng(30, 45) }], ...extra
}))
const says = (scans: ScanResult[]) => scans.map((scan) => [scan.folderName, scan.chapters.map((chapter) => chapter.label), scan.suggestedKind ?? 'comic'])

describe('chosen folders', () => {
  it('one series is one work; a folder of series gives each of them; a wrapper is looked through', async () => {
    const root = lay(['Berserk/ch1.cbz', 'Berserk/ch2.cbz', 'Naruto/Chapter 1/', 'Naruto/Chapter 2/', 'Novels/Overlord v01.txt'])
    writeFileSync(join(root, 'Novels', 'Overlord v01.txt'), 'words and words '.repeat(400))
    expect(says(await scanChosen([join(root, 'Berserk')], covers))).toEqual([['Berserk', ['Chapter 1', 'Chapter 2'], 'comic']])
    expect(says(await scanChosen([root], covers))).toEqual([['Berserk', ['Chapter 1', 'Chapter 2'], 'comic'], ['Naruto', ['Chapter 1', 'Chapter 2'], 'comic'], ['Overlord', ['The whole book'], 'novel']])
    const wrapped = lay(['Berserk (from the net)/Berserk/ch1.cbz', 'Berserk (from the net)/Berserk/ch2.cbz'])
    const [scan] = await scanChosen([join(wrapped, 'Berserk (from the net)')], covers)
    expect([scan.folderName, scan.rootPath, scan.chapters[0].file, scan.loose]).toEqual(['Berserk', join(wrapped, 'Berserk (from the net)', 'Berserk'), 'ch1.cbz', undefined])
  })

  it('a novel beside the manga of the same story is offered too', async () => {
    const root = lay({ 'Overlord/Chapter 1.cbz': 'x', 'Overlord/Chapter 2.cbz': 'x', 'Overlord/Overlord LN v01.epub': book('Overlord, Vol. 1'), 'Overlord/Overlord LN v02.epub': book('Overlord, Vol. 2'), 'Overlord/other.mobi': 'x' })
    const scans = await scanChosen([join(root, 'Overlord')], covers)
    expect(says(scans)).toEqual([['Overlord', ['Chapter 1', 'Chapter 2'], 'comic'], ['Overlord LN', Array(2).fill(['Chapter 1', 'Chapter 2', 'Chapter 3']).flat(), 'novel']])
    expect(scans.flatMap((scan) => scan.skipped ?? [])).toEqual(['other.mobi'])
    // Looked at alone, as after a change in it, the folder is the manga.
    expect((await scanFolder(join(root, 'Overlord'))).chapters).toHaveLength(2)
  })

  it('a library of Calibre: the number behind a title is its own, and the formats of one book are one', async () => {
    const root = lay({ 'Some Writer/The Quiet Sea (12)/The Quiet Sea - Some Writer.epub': book('The Quiet Sea'), 'Some Writer/The Quiet Sea (12)/The Quiet Sea - Some Writer.txt': [1, 2, 3].map((n) => `Chapter ${n}\n\n${story(n).replace(/<[^>]+>/g, '')}\n\n`).join(''), 'Some Writer/The Quiet Sea (12)/metadata.opf': '<package/>',
      'Some Writer/Storm Bell (3)/Storm Bell - Some Writer.epub': book('Storm Bell'), 'Another/Shadow Road (2016)/ch1.cbz': 'x', 'Another/Shadow Road (2016)/ch2.cbz': 'x' })
    const scans = await scanChosen([root], covers)
    expect(says(scans)).toEqual([['Shadow Road (2016)', ['Chapter 1', 'Chapter 2'], 'comic'], ['Storm Bell', ['Chapter 1', 'Chapter 2', 'Chapter 3'], 'novel'], ['The Quiet Sea', ['Chapter 1', 'Chapter 2', 'Chapter 3'], 'novel']])
    expect(scans[2].skipped).toEqual(['The Quiet Sea - Some Writer.txt'])
    // Chosen by hand, both of them.
    const both = await scanChosen(['epub', 'txt'].map((ending) => join(root, 'Some Writer', 'The Quiet Sea (12)', `The Quiet Sea - Some Writer.${ending}`)), covers)
    expect([both.length, both[0].chapters.length, both[0].skipped]).toEqual([1, 3, ['The Quiet Sea - Some Writer.txt']])
  })

  it('chapter folders go by the work in their names, as files do', async () => {
    const chapters = ['Berserk - Chapter 1/', 'Berserk - Chapter 2/', 'Berserk - Chapter 3.cbz', 'برج الإله الحلقة 1/', 'برج الإله الحلقة 2/', 'solo_leveling_v01_(2021)_(digital)/', 'Look Back/']
    const root = lay(chapters.map((name) => `مجلد جديد/${name}`))
    const scans = await scanChosen([join(root, 'مجلد جديد')], covers)
    expect(scans.map((scan) => [scan.folderName, scan.chapters.map((chapter) => chapter.kind)])).toEqual([
      ['Berserk', ['images', 'images', 'zip']], ['Look Back', ['images']], ['solo leveling', ['images']], ['برج الإله', ['images', 'images']]
    ])
    expect(scans[0].chapters[1]).toMatchObject({ number: 2, absolutePath: join(root, 'مجلد جديد', 'Berserk - Chapter 2') })
    // Several of them dropped on the window at once.
    const dropped = await scanChosen(['Berserk - Chapter 1', 'Berserk - Chapter 2', 'Look Back'].map((name) => join(root, 'مجلد جديد', name)), covers)
    expect(dropped.map((scan) => [scan.folderName, scan.chapters.length])).toEqual([['Look Back', 1], ['Berserk', 2]])
  })

  it('a folder that only says where or what it is takes the name its chapters say', async () => {
    const root = lay(['Downloads', 'Telegram Desktop', 'مانهوا مترجمة', 'Manga English'].flatMap((name) => [`${name}/Tower of God Ep 1/`, `${name}/Tower of God Ep 2/`]))
    for (const name of ['Downloads', 'Telegram Desktop', 'مانهوا مترجمة', 'Manga English']) expect(says(await scanChosen([join(root, name)], covers))).toEqual([['Tower of God', ['Chapter 1', 'Chapter 2'], 'comic']])
    // A name in other letters is a name.
    const named = lay(['برج الإله/Tower of God Ep 1/', 'برج الإله/Tower of God Ep 2/'])
    expect(says(await scanChosen([join(named, 'برج الإله')], covers))).toEqual([['برج الإله', ['Chapter 1', 'Chapter 2'], 'comic']])
  })

  it('a novel beside the comics of a folder further in is offered too', async () => {
    const root = lay({ 'Manga/Berserk/ch1.cbz': 'x', 'Manga/Telegram Desktop/Naruto 1.cbz': 'x', 'Manga/Telegram Desktop/Naruto 2.cbz': 'x', 'Manga/Telegram Desktop/The Quiet Sea.epub': book('The Quiet Sea') })
    const scans = await scanChosen([join(root, 'Manga')], covers)
    expect(says(scans)).toEqual([['Berserk', ['Chapter 1'], 'comic'], ['Naruto', ['Chapter 1', 'Chapter 2'], 'comic'], ['The Quiet Sea', ['Chapter 1', 'Chapter 2', 'Chapter 3'], 'novel']])
    expect(scans.flatMap((scan) => scan.skipped ?? [])).toEqual([])
  })

  it('says what is in a folder that has nothing to read', async () => {
    const [scan] = await scanChosen([lay(['a.mobi', 'b.azw3', 'Chapter 1.tar.gz', 'notes.html'])], covers)
    expect([scan.chapters.length, scan.skipped?.sort()]).toEqual([0, ['Chapter 1.tar.gz', 'a.mobi', 'b.azw3']])
  })
  it('counts the loose pictures it left beside chapters, and says nothing about empty folders', async () => {
    const root = lay(['Story/Chapter 1/', 'Story/Chapter 2/', 'Story/1.png', 'Story/2.png'])
    mkdirSync(join(root, 'Story', 'Empty Folder'), { recursive: true })
    const [scan] = await scanChosen([join(root, 'Story')], covers)
    expect([scan.folderName, scan.chapters.length, scan.picturesLeft]).toEqual(['Story', 2, 2])
    const many = lay(['Shelf/Alpha/ch1.cbz', 'Shelf/Beta/ch1.cbz', 'Shelf/one.png'])
    mkdirSync(join(many, 'Shelf', 'Nowhere'), { recursive: true })
    const scans = await scanChosen([join(many, 'Shelf')], covers)
    expect([scans.map((one) => one.folderName), scans.reduce((sum, one) => sum + (one.picturesLeft ?? 0), 0)]).toEqual([['Alpha', 'Beta'], 1])
  })
})

describe('the folder of a single chapter', () => {
  it.each([
    ['One Punch Man/Chapter 5', 'One Punch Man'], ['ون بيس/الفصل ١٢', 'ون بيس'], ['Berserk/12', 'Berserk'],
    // One further up, when the one above is only a place in it, too.
    ['One Punch Man/Volume 3/Chapter 5', 'One Punch Man'], ['One Punch Man/Season 2/Volume 3/Chapter 5', 'One Punch Man'], ['ون بيس/عربي/الفصل 5', 'ون بيس'], ['One Punch Man/Volume 3', 'One Punch Man'],
    // Its own name says what it is, or the one above says nothing.
    ['Manga/One Punch Man Chapter 5', 'One Punch Man'], ['Manga/[Team] Berserk v05', 'Berserk'], ['Downloads/Chapter 5', 'Chapter 5'], ['Oneshots/Look Back', 'Look Back'], ['Books/Chapter 5', 'Chapter 5'], ['Shonen/86/Chapter 5', '86'], ['الصور/الفصل 5', 'الفصل 5'], ['مانجا/المجلد 1/الفصل 5', 'الفصل 5']
  ])('%s is a chapter of %s', async (path, title) => {
    const root = lay([1, 2, 3].map((page) => `${path}/${page}.png`))
    const [scan] = await scanChosen([join(root, path)], covers)
    expect([scan.folderName, scan.rootPath, scan.chapters.length]).toEqual([title, join(root, path), 1])
  })
  it('and that of a volume with its chapters belongs to its work as well', async () => {
    const root = lay(['One Punch Man/Volume 3/Chapter 15/1.png', 'One Punch Man/Volume 3/Chapter 16/1.png', 'One Punch Man/Volume 4/Chapter 21/1.png'])
    const [scan] = await scanChosen([join(root, 'One Punch Man', 'Volume 3')], covers)
    expect([scan.folderName, scan.chapters.length]).toEqual(['One Punch Man', 2])
  })
})

describe('chosen files', () => {
  it('are works by their titles, and only these files', async () => {
    const root = lay(['One Piece 1100.cbz', 'One Piece 1101.cbr', 'Chapter 5.cbz', 'Chapter 6.pdf', 'invoice.pdf', 'song.mp3'])
    const scans = await scanChosen(['One Piece 1100.cbz', 'One Piece 1101.cbr', 'Chapter 5.cbz', 'Chapter 6.pdf', 'song.mp3', 'gone.cbz'].map((name) => join(root, name)), covers)
    expect(says(scans)).toEqual([['One Piece', ['Chapter 1100', 'Chapter 1101'], 'comic'], [`case-${count}`, ['Chapter 5', 'Chapter 6'], 'comic']])
    expect(scans.every((scan) => scan.loose && scan.rootPath === root)).toBe(true)
    expect(scans[0].chapters[0].absolutePath).toBe(join(root, 'One Piece 1100.cbz'))
    expect(scans[0].skipped).toEqual(['song.mp3'])
  })

  it('belong together when only the number in front differs, or the letters it is glued to are the same', async () => {
    const root = lay(['1 Departure.cbz', '2 Agent 47.cbz', '3 Room 101.cbz', 'JJK1.pdf', 'JJK2.pdf', 'JJK10.pdf'])
    const scans = await scanChosen(['1 Departure.cbz', '2 Agent 47.cbz', '3 Room 101.cbz', 'JJK1.pdf', 'JJK2.pdf', 'JJK10.pdf'].map((name) => join(root, name)), covers)
    expect(says(scans)).toEqual([[`case-${count}`, ['Chapter 1', 'Chapter 2', 'Chapter 3'], 'comic'], ['JJK', ['Chapter 1', 'Chapter 2', 'Chapter 10'], 'comic']])
  })

  it('books become a novel with a volume for each, their covers kept', async () => {
    const root = lay({ 'Overlord v01.epub': book('Overlord, Vol. 1 (light novel)'), 'Overlord v02.epub': book('Overlord 2'), '9781.epub': book('The Silver Road'), 'Note.txt': 'short' })
    const scans = await scanChosen(['Overlord v02.epub', 'Overlord v01.epub', '9781.epub', 'Note.txt'].map((name) => join(root, name)), covers)
    expect(scans.map((scan) => [scan.folderName, scan.chapters.length, scan.suggestedVolumeMap])).toEqual([['Overlord', 6, [3, 3]], ['The Silver Road', 3, null], ['Note', 1, null]])
    expect(scans[0].chapters[0]).toMatchObject({ kind: 'text', absolutePath: join(root, 'Overlord v01.epub'), number: 1 })
    expect(scans[0].chapters[0].file).toMatch(/^Overlord v01\.epub#[a-f0-9]{10}$/)
    expect(Object.keys(scans[0].covers ?? {})).toEqual(['1', '2'])
    expect(scans[2].covers).toBeUndefined()
    // Chosen once more, nothing is stored twice.
    const names = new Set(stored)
    await scanChosen([join(root, 'Overlord v01.epub'), join(root, 'Overlord v02.epub')], covers)
    expect(new Set(stored)).toEqual(names)
  })

  it('a few pages of a chapter mean its folder', async () => {
    const root = lay(['Some Chapter 7/', 'Some Chapter 7/002.png'])
    const [scan] = await scanChosen([join(root, 'Some Chapter 7', '001.png'), join(root, 'Some Chapter 7', '002.png')], covers)
    expect([scan.chapters.length, scan.chapters[0].kind, scan.chapters[0].absolutePath, scan.chapters[0].number]).toEqual([1, 'images', join(root, 'Some Chapter 7'), 7])
  })
})

it('auto-import brings every series of a folder that holds several, each once', async () => {
  const inbox = lay(['Inkwell (EN)/Naruto/Chapter 1.cbz', 'Inkwell (EN)/Bleach/Chapter 1.cbz', 'Berserk/Berserk/Chapter 1.cbz', 'Plain/Chapter 1.cbz'])
  const seen: string[] = []
  let known: string[] = []
  const importer = new AutoImporter({ isInLibrary: () => false, scan: (path) => scanChosen([path], covers), known: () => known, saveKnown: (names) => { known = names }, onImport: (scan) => seen.push(scan.folderName), debounceMs: 60_000, pollMs: 3_600_000 })
  importer.start(inbox)
  await importer.sweep()
  await importer.sweep()
  importer.stop()
  expect(seen.sort()).toEqual(['Berserk', 'Bleach', 'Naruto', 'Plain'])
})

it('auto-import takes chapter folders one by one, and each keeps its whole name', async () => {
  const inbox = lay(['Berserk - Chapter 1/', 'Berserk - Chapter 1/002.png', 'Berserk - Chapter 2/', 'Berserk - Chapter 2/002.png'])
  const seen: string[] = []
  let known: string[] = []
  const importer = new AutoImporter({ isInLibrary: () => false, scan: (path) => scanChosen([path], covers), known: () => known, saveKnown: (names) => { known = names }, onImport: (scan) => seen.push(scan.folderName), debounceMs: 60_000, pollMs: 3_600_000 })
  importer.start(inbox)
  await importer.sweep()
  await importer.sweep()
  importer.stop()
  expect(seen.sort()).toEqual(['Berserk - Chapter 1', 'Berserk - Chapter 2'])
})

it('auto-import waits until a folder of loose pictures stays the same', async () => {
  const inbox = lay(['Growing/cover.png'])
  const seen: string[] = []
  let known: string[] = []
  const importer = new AutoImporter({ isInLibrary: () => false, scan: scanFolder, known: () => known, saveKnown: (names) => { known = names }, onImport: (scan) => seen.push(`${scan.folderName}: ${scan.chapters.map((chapter) => chapter.kind)}`), debounceMs: 60_000, pollMs: 3_600_000 })
  importer.start(inbox)
  await importer.sweep()
  expect(seen).toEqual([])
  writeFileSync(join(inbox, 'Growing', 'ch1.cbz'), 'x')
  await importer.sweep()
  expect(seen).toEqual(['Growing: zip'])
  mkdirSync(join(inbox, 'Oneshot'))
  for (const n of [1, 2, 3]) writeFileSync(join(inbox, 'Oneshot', `${n}.png`), 'x')
  await importer.sweep()
  await importer.sweep()
  expect(seen).toEqual(['Growing: zip', 'Oneshot: images'])
  importer.stop()
})

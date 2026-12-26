// Auto-import takes a folder without asking. One that was chosen by mistake must not fill the shelf with the family.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { scanChosen } from '../src/main/add-files'
import { AutoImporter } from '../src/main/auto-import'
import { arePages, isSomethingToRead } from '../src/main/photos-and-papers'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
/** Files by their names; a folder of pictures as "Camera/IMG_2034.jpg|IMG_2035.jpg". */
function lay(files: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'manga-photos-'))
  dirs.push(root)
  for (const entry of files) for (const name of entry.split('/').pop()!.split('|')) {
    const path = join(root, dirname(entry), name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, 'x'.repeat(/\.txt$/.test(name) ? 60_000 : 1))
  }
  return root
}
const covers = { importBytes: async () => 'x.png' }
const pages = (count: number, name = (n: number) => `${String(n).padStart(3, '0')}.jpg`): string => Array.from({ length: count }, (_, index) => name(index + 1)).join('|')

describe('pictures that are pages', () => {
  it.each([
    ['001.jpg|002.jpg|003.jpg', true], ['0.png|1.png|2.png|3.png', true], ['01-02.jpg|03.jpg|04.jpg|05.jpg', true], ['cover.jpg|1.jpg|2.jpg|3.jpg|credits.png', true],
    ['One Piece - 1044 - 01.png|One Piece - 1044 - 02.png|One Piece - 1044 - 03.png', true], ['x1-9a8b7c6d.png|x2-1f2e3d4c.png|x3-77aa88bb.png', true], ['p01 [1A2B3C4D].png|p02 [5E6F7081].png|p03 [9A8B7C6D].png', true], ['12_1.webp|12_2.webp|12_3.webp', true], ['img0001.jpg|img0002.jpg|img0003.jpg', true],
    ['IMG_2034.jpg|IMG_2035.jpg|IMG_2039.jpg', false], ['20240102_123456.jpg|20240102_123501.jpg', false], ['DSC00001.jpg|DSC00002.jpg|DSC00003.jpg', false],
    ['Screenshot (1).png|Screenshot (2).png|Screenshot (3).png', false], ['WhatsApp Image 2024-01-02 at 12.00.00.jpeg', false], ['beach.jpg|me.png|car.png', false], ['صورة 1.jpg|صورة 2.jpg', false], ['cover.jpg', false]
  ])('%s: %s', (names, expected) => expect(arePages(names.split('|'))).toBe(expected))
})

describe('what auto-import takes', () => {
  it.each([
    'One Piece/Chapter 1.cbz', 'One Piece/Romance Dawn.cbz', `One Piece/Chapter 1/${pages(5)}`, `One Piece/12/${pages(3, (n) => `a${n * 7}f${n}.jpg`)}`, `Oneshot/${pages(12)}`, `One Piece/Romance Dawn/${pages(8)}`,
    'Berserk/Vol. 1.pdf', 'بليتش/الفصل 1.pdf', 'Overlord/Overlord v01.txt', `هجوم العمالقة/الفصل 1/${pages(4)}`,
    'One Piece/One Piece 1.pdf|One Piece 2.pdf', 'Berserk/Berserk.pdf', 'Berserk (1989)/Berserk Deluxe Edition 1.pdf', 'ون بيس/ون بيس ١.pdf', 'Akira/Akira 1.zip', 'Vinland Saga Deluxe/Vinland Saga Book One.pdf',
    'Death Note/DN1.pdf|DN2.pdf|DN3.pdf', 'Night Train/1 Departure.pdf|2 Agent 47.pdf|3 Room 101.pdf', 'Kaisen/JJK 1100.pdf|JJK 1101.pdf|JJK 1102.pdf',
    'Slam Dunk/slamdunk001.pdf', 'Batman/2016 Batman 1.pdf'
  ])('%s', async (file) => {
    const [scan] = await scanChosen([join(lay([file]), file.split('/')[0])], covers)
    expect(await isSomethingToRead(scan)).toBe(true)
  })
  it.each([
    'Camera/IMG_2034.jpg|IMG_2035.jpg|IMG_2036.jpg', `Screenshots/${pages(5, (n) => `Screenshot 2024-01-0${n} 120000.png`)}`, 'العائلة/20240102_123456.jpg|20240102_123501.jpg', 'سفرة ابها 2025/IMG_1.jpg|IMG_7755.jpg|IMG_7760.jpg',
    'Family/2023/IMG_2034.jpg|IMG_2035.jpg', 'Family/2024/beach.jpg|me.png', `Camera Roll/${pages(4)}`, 'WhatsApp Images/IMG-20240102-WA0001.jpg|IMG-20240102-WA0002.jpg',
    'CV/cv.pdf', 'Taxes/2023.pdf', 'EE330/Lecture 3.pdf', 'Work/contract.pdf', 'Contracts/Contract 2.pdf', 'عقود/عقد 1.pdf|عقد 2.pdf|عقد 3.pdf', 'Bank/statement 1.pdf|statement 2.pdf|statement 3.pdf', 'Mine/cv.pdf|letter.pdf',
    '2023/2023-01.pdf|2023-02.pdf|2023-03.pdf', 'Papers/CamScanner 05-12-2023 14.22.pdf', 'Fonts/arial.zip'
  ])('and not %s', async (file) => {
    const scans = await scanChosen([join(lay([file]), file.split('/')[0])], covers)
    for (const scan of scans) if (scan.chapters.length) expect(await isSomethingToRead(scan)).toBe(false)
  })
  it.each([
    ['its chapters lie at the top', ['One Lantern/Chapter 1.cbz', 'One Lantern/Chapter 2.cbz'], 'One Lantern/Chapter 3.cbz'],
    ['they lie in volumes', ['One Lantern/Volume 1/Chapter 1.cbz', 'One Lantern/Volume 2/Chapter 2.cbz'], 'One Lantern/Volume 3/Chapter 3.cbz'],
    ['they are folders with numbers', [`One Lantern/1/${pages(3)}`, `One Lantern/2/${pages(3)}`], 'One Lantern/3/1.jpg']
  ])('a folder that is a work itself is one work: %s', async (_what, files, more) => {
    const root = lay(files), folder = join(root, 'One Lantern')
    const added: string[] = []
    let known: string[] = []
    const importer = new AutoImporter({
      isInLibrary: () => false, known: () => known, saveKnown: (names) => { known = names }, onImport: (scan) => added.push(`${scan.folderName} ${scan.chapters.length}`),
      scan: (path) => scanChosen([path], covers), debounceMs: 60_000, pollMs: 3_600_000
    })
    importer.start(folder)
    await importer.sweep()
    expect(added).toEqual(['One Lantern 2'])
    // The library looks after it from now on, also when it was removed there. A work that is put beside its chapters is one of its own.
    for (const file of [more, 'One Lantern/Naruto/Chapter 1.cbz']) { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), 'x'); await importer.sweep() }
    importer.stop()
    expect(added).toEqual(['One Lantern 2', 'Naruto 1'])
  })
  it.each([
    ['a folder for everything', ['Manga/Chapter 1.cbz', 'Manga/Naruto/Chapter 1.cbz'], ['Naruto']], ['a work that is called like a number', ['Shonen/86/Chapter 1.cbz', 'Shonen/86/Chapter 2.cbz'], ['86']],
    ['single files that say of what they are', ['Shonen/Naruto 1.cbz', 'Shonen/Bleach 1.cbz'], []], ['nothing yet', ['Shonen/notes.md'], []]
  ])('%s makes no work of the folder', async (_what, files, titles) => {
    const added: string[] = []
    const importer = new AutoImporter({ isInLibrary: () => false, known: () => [], saveKnown: () => undefined, onImport: (scan) => added.push(scan.folderName), scan: (path) => scanChosen([path], covers), debounceMs: 60_000, pollMs: 3_600_000 })
    importer.start(join(lay(files), files[0].split('/')[0]))
    await importer.sweep()
    importer.stop()
    expect(added).toEqual(titles)
  })
  it('one that was only begun to be copied comes in when its pages are there', async () => {
    const inbox = lay(['Romance Dawn/Digital/cover.jpg'])
    const added: string[] = []
    let leftOut: string[] = []
    const importer = new AutoImporter({
      isInLibrary: () => false, known: () => [], saveKnown: () => undefined, onImport: (scan) => added.push(scan.folderName), onLeftOut: (names) => { leftOut = names },
      scan: (path) => scanChosen([path], covers), debounceMs: 60_000, pollMs: 3_600_000
    })
    importer.start(inbox)
    await importer.sweep()
    expect([added, leftOut]).toEqual([[], ['Romance Dawn']])
    for (const name of pages(5).split('|')) writeFileSync(join(inbox, 'Romance Dawn', 'Digital', name), 'x')
    await importer.sweep()
    importer.stop()
    expect([added, leftOut]).toEqual([['Romance Dawn'], []])
  })
  it('the others are named, are not looked at again and again, and come in once they are something to read', async () => {
    const inbox = lay(['Camera/IMG_2034.jpg|IMG_2035.jpg', 'العائلة/20240102_123456.jpg|20240102_123501.jpg', 'Berserk/Berserk 1.cbz', 'Later/notes.pdf'])
    const added: string[] = [], looked: string[] = []
    let known: string[] = []
    let leftOut: string[] = []
    const importer = new AutoImporter({
      isInLibrary: () => false, known: () => known, saveKnown: (names) => { known = names }, onImport: (scan) => added.push(scan.folderName), onLeftOut: (names) => { leftOut = names },
      scan: (path) => { looked.push(path.split(/[\\/]/).pop()!); return scanChosen([path], covers) }, debounceMs: 60_000, pollMs: 3_600_000
    })
    importer.start(inbox)
    await importer.sweep()
    expect([added, leftOut.sort()]).toEqual([['Berserk'], ['Camera', 'Later', 'العائلة'].sort()])
    expect(known).toEqual(['berserk'])
    looked.length = 0
    await importer.sweep()
    expect(looked).toEqual([])
    writeFileSync(join(inbox, 'Later', 'Chapter 1.cbz'), 'x')
    await importer.sweep()
    importer.stop()
    expect([added, leftOut.sort()]).toEqual([['Berserk', 'Later'], ['Camera', 'العائلة'].sort()])
  })
})

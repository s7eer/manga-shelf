import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Drives } from '../src/main/drives'
import { filesOnCommandLine, wordsWithoutFiles } from '../src/main/opened/command-line'
import { lookAtFiles, surroundingsOf, type LookedAt } from '../src/main/opened/look-at-files'
import { ownPictures } from '../src/main/scanner'
import { makePng, makeZip } from './fixtures'
import { epubFiles, story } from './fixtures/books'

let dir: string
let count = 0
// Windows may give the folder for temporary files with a short name (RUNNER~1). The app makes whole names out of those.
beforeAll(() => { dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'manga-opened-'))) })
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

/** Files by their path, in a folder of this name. */
function lay(files: Record<string, Buffer | string> | string[], folder = 'Manga'): string {
  const root = join(dir, `case-${++count}`, folder)
  for (const [name, bytes] of Array.isArray(files) ? files.map((file) => [file, 'x'] as const) : Object.entries(files)) {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes)
  }
  return root
}
const book = (title: string): Buffer => makeZip(epubFiles({ title, pages: [1, 2, 3].map((n) => ({ file: `${n}.xhtml`, html: story(n) })), contents: [1, 2, 3].map((n) => [`Chapter ${n}`, `${n}.xhtml`]) }))
const none = { everything: [], temporary: [] }
const says = ({ works }: LookedAt) => works.map(({ scan, given, page }) => [scan.folderName, scan.chapters.map(({ label }) => label), given.map((path) => basename(path)), ...(page ? [page] : [])])

describe('a command line', () => {
  const at = { packaged: true, appPath: 'C:\\Program Files\\Manga Shelf\\resources\\app.asar', cwd: 'D:\\Books' }
  it('gives the files behind the program, in full and each once', () => {
    expect(filesOnCommandLine(['C:\\Program Files\\Manga Shelf\\Manga Shelf.exe', 'D:\\Manga\\ون بيس 1100.cbz', 'one.cbz', 'd:\\manga\\ون بيس 1100.CBZ'], at)).toEqual(['d:\\manga\\ون بيس 1100.CBZ', 'D:\\Books\\one.cbz'])
    expect(filesOnCommandLine(['C:\\Program Files\\Manga Shelf\\Manga Shelf.exe'], at)).toEqual([])
  })
  it('leaves out switches, those of an update and those Chromium adds', () => {
    expect(filesOnCommandLine(['Manga Shelf.exe', '--updated', '--original-process-start-time=13400', '-x', 'D:\\a.cbz'], at)).toEqual(['D:\\a.cbz'])
  })
  it('knows a whole drive, whose last sign Windows takes for a quote', () => {
    expect(filesOnCommandLine(['Manga Shelf.exe', 'E:"'], at)).toEqual(['E:\\'])
  })
  it('knows a path in the form programs use for long ones', () => {
    expect(filesOnCommandLine(['Manga Shelf.exe', '\\\\?\\D:\\Manga\\a.cbz', '\\\\?\\UNC\\nas\\manga\\b.cbz', '\\\\nas\\manga\\c.cbz'], at)).toEqual(['D:\\Manga\\a.cbz', '\\\\nas\\manga\\b.cbz', '\\\\nas\\manga\\c.cbz'])
  })
  it('of an unpacked app begins behind the folder of the app', () => {
    const own = { packaged: false, appPath: 'D:\\app', cwd: 'D:\\app' }
    expect(filesOnCommandLine(['electron.exe', '--inspect=0', '-r', 'D:\\app\\tests\\quiet.cjs', 'D:\\app', 'D:\\a.cbz'], own)).toEqual(['D:\\a.cbz'])
    expect(filesOnCommandLine(['electron.exe', '.', 'a.cbz'], own)).toEqual(['D:\\app\\a.cbz'])
    expect(filesOnCommandLine(['electron.exe', 'D:\\other', 'D:\\a.cbz'], own)).toEqual([])
  })
  it('is begun again without its files', () => {
    expect(wordsWithoutFiles(['Manga Shelf.exe', '--updated', 'D:\\a.cbz', '--x=1', 'E:"'], at)).toEqual(['--updated', '--x=1'])
    expect(wordsWithoutFiles(['Manga Shelf.exe'], at)).toEqual([])
    const own = { packaged: false, appPath: 'D:\\app', cwd: 'D:\\app' }
    expect(wordsWithoutFiles(['electron.exe', '-r', 'D:\\app\\tests\\quiet.cjs', '.', 'D:\\a.cbz', '--x'], own)).toEqual(['-r', 'D:\\app\\tests\\quiet.cjs', '.', '--x'])
  })
})

describe('given files', () => {
  it('a comic brings the others of its title along, as the chapters around it', async () => {
    const root = lay(['One Piece 1099.cbz', 'One Piece 1100.cbz', 'One Piece 1101.pdf', 'Naruto 700.cbz', 'notes.txt', 'One Piece 1102.cbz.part'])
    const found = await lookAtFiles([join(root, 'One Piece 1100.cbz')], none)
    expect(says(found)).toEqual([['One Piece', ['Chapter 1099', 'Chapter 1100', 'Chapter 1101'], ['One Piece 1100.cbz']]])
    expect(found.works[0]).toMatchObject({ around: 'own', scan: { loose: true } })
    expect(found.known).toEqual([{ path: join(root, 'One Piece 1100.cbz'), size: 1 }])
    // Written in other letters it is still one file.
    expect(says(await lookAtFiles([join(root, 'one piece 1100.CBZ')], none))).toEqual([['One Piece', ['Chapter 1099', 'Chapter 1100', 'Chapter 1101'], ['One Piece 1100.cbz']]])
  })

  it('hands on a finished translation, which is no work', async () => {
    const root = lay(['One Piece 1100.cbz', 'One Piece 1100 Arabic.mangatranslation'])
    const files = ['One Piece 1100 Arabic.mangatranslation', 'One Piece 1100.cbz'].map((name) => join(root, name))
    expect(await lookAtFiles(files, none)).toMatchObject({ translations: [files[0]], works: [{ given: [files[1]] }], problems: [] })
    expect(await lookAtFiles([files[0]], none)).toMatchObject({ translations: [files[0]], works: [], problems: [] })
  })

  it('several are works by their titles, in the order they were given in', async () => {
    const root = lay({ 'Naruto 700.cbz': 'x', 'Bleach 1.cbz': 'x', 'Bleach 2.cbz': 'x', 'The Silver Road.epub': book('The Silver Road'), 'Chapter 7/1.png': makePng(20, 30), 'Chapter 7/2.png': makePng(20, 30) })
    const found = await lookAtFiles(['The Silver Road.epub', 'Bleach 2.cbz', 'Chapter 7', 'Naruto 700.cbz', 'Bleach 1.cbz'].map((name) => join(root, name)), none)
    expect(says(found).map(([title, , given]) => [title, given])).toEqual([['The Silver Road', ['The Silver Road.epub']], ['Bleach', ['Bleach 1.cbz', 'Bleach 2.cbz']], ['Manga', ['Chapter 7']], ['Naruto', ['Naruto 700.cbz']]])
    expect(found.problems).toEqual([])
  })

  it('in Downloads only a title says what belongs together', async () => {
    const root = lay(['Chapter 12.cbz', 'Chapter 3.cbz', 'One Piece 1100.cbz', 'One Piece 1101.cbz'], 'Downloads')
    expect(says(await lookAtFiles([join(root, 'Chapter 12.cbz')], none))).toEqual([['Chapter 12', ['Chapter 12'], ['Chapter 12.cbz']]])
    expect(says(await lookAtFiles([join(root, 'One Piece 1100.cbz')], none))).toEqual([['One Piece', ['Chapter 1100', 'Chapter 1101'], ['One Piece 1100.cbz']]])
    const own = lay(['Chapter 12.cbz', 'Chapter 3.cbz'], 'Berserk')
    expect(says(await lookAtFiles([join(own, 'Chapter 12.cbz')], none))).toEqual([['Berserk', ['Chapter 3', 'Chapter 12'], ['Chapter 12.cbz']]])
    // Programs that load files have folders of their own in there.
    for (const program of ['Telegram Desktop', 'Compressed']) {
      expect(says(await lookAtFiles([join(lay(['Chapter 12.pdf', 'Chapter 700.pdf'], program), 'Chapter 12.pdf')], none))).toEqual([['Chapter 12', ['Chapter 12'], ['Chapter 12.pdf']]])
    }
  })

  it('a folder that only counts is called like the work around it; one that holds nothing else is told', async () => {
    const root = lay(['Berserk/Volume 1/Chapter 1.cbz', 'Berserk/Volume 1/Chapter 2.cbz', 'Berserk/Volume 2/Chapter 3.cbz', 'Berserk/Volume 2/notes.txt', 'Monster/Monster 1.cbz', 'To read/Monster 2.cbz'])
    const found = async (name: string) => (await lookAtFiles([join(root, name)], none)).works[0]
    expect(await found('Berserk/Volume 1/Chapter 2.cbz')).toMatchObject({ alone: true, scan: { folderName: 'Berserk', chapters: [{ label: 'Chapter 1' }, { label: 'Chapter 2' }] } })
    expect((await found('Berserk/Volume 2/Chapter 3.cbz')).alone).toBeUndefined()
    // "To read" is no name for a work, and another one can come into it tomorrow.
    expect(await found('Monster/Monster 1.cbz')).toMatchObject({ alone: true, scan: { folderName: 'Monster' } })
    expect(await found('To read/Monster 2.cbz')).toMatchObject({ scan: { folderName: 'Monster', loose: true } })
    expect((await found('To read/Monster 2.cbz')).alone).toBeUndefined()
  })

  it('a picture opens the pictures of its folder at that page', async () => {
    const picture = makePng(20, 30)
    const root = lay({ 'Chapter 7/01.png': picture, 'Chapter 7/02.png': picture, 'Chapter 7/10.png': picture }, 'Downloads')
    expect(says(await lookAtFiles([join(root, 'Chapter 7', '10.png'), join(root, 'Chapter 7', '02.png')], none))).toEqual([['Chapter 7', ['Chapter 7'], ['Chapter 7'], 3]])
    // Whatever else lies beside it: that one was given.
    const mixed = lay({ 'a.png': picture, 'b.png': picture, 'Naruto 700.cbz': 'x', 'notes.txt': 'x', 'Bleach/Chapter 1.cbz': 'x', 'Bleach/c.png': picture }, 'Downloads')
    const { works: [work], shelves, problems } = await lookAtFiles([join(mixed, 'b.png')], none)
    expect(work).toMatchObject({ given: [mixed], page: 2, scan: { rootPath: mixed, chapters: [{ kind: 'images', absolutePath: mixed }] } })
    expect([work.scan.chapters.length, shelves, problems]).toEqual([1, [], []])
    // Those of a whole drive.
    expect(ownPictures('D:\\')).toMatchObject({ key: 'Drive D', label: 'Drive D', absolutePath: 'D:\\' })
  })

  it('a chapter that is a folder of pictures is called like the work around it', async () => {
    const picture = makePng(20, 30)
    const root = lay({ 'Berserk/Chapter 5/1.png': picture, 'Berserk/Volume 2/Chapter 8/1.png': picture, 'Look Back/1.png': picture })
    const title = async (...path: string[]) => says(await lookAtFiles([join(root, ...path)], none)).map(([name, chapters]) => [name, chapters])
    expect(await title('Berserk', 'Chapter 5')).toEqual([['Berserk', ['Chapter 5']]])
    expect(await title('Berserk', 'Volume 2', 'Chapter 8', '1.png')).toEqual([['Berserk', ['Chapter 8']]])
    expect(await title('Look Back')).toEqual([['Look Back', ['Look Back']]])
  })

  it('a folder is a work, or several of which nobody said which', async () => {
    const root = lay(['Berserk/Chapter 1.cbz', 'Berserk/Chapter 2.cbz', 'Naruto/Chapter 1.cbz', 'Empty/readme.html'])
    expect(says(await lookAtFiles([join(root, 'Berserk')], none))).toEqual([['Berserk', ['Chapter 1', 'Chapter 2'], ['Berserk']]])
    expect(await lookAtFiles([root], none)).toMatchObject({ works: [], shelves: [root], problems: [] })
    expect((await lookAtFiles([join(root, 'Empty')], none)).problems).toEqual([{ name: 'Empty', message: 'There is nothing to read in this folder.' }])
  })

  it('a name of eight letters is the file it stands for', async () => {
    const root = lay(['A very long name of a folder/One Piece 1100.cbz'])
    const short = spawnSync('cmd', ['/c', `for %I in ("${join(root, 'A very long name of a folder')}") do @echo %~sI`], { windowsHide: true, encoding: 'utf8', windowsVerbatimArguments: true }).stdout.trim()
    // Windows can be told not to make them.
    if (!/~\d/.test(basename(short))) return
    expect((await lookAtFiles([join(short, 'One Piece 1100.cbz')], none)).works[0].given).toEqual([join(root, 'A very long name of a folder', 'One Piece 1100.cbz')])
  })

  it('names of any alphabet, and a path longer than 260 letters', async () => {
    const deep = Array.from({ length: 9 }, (_, index) => `مجلد طويل جدا رقم ${index + 1} للتجربة`).join('/')
    const root = lay([`${deep}/ون بيس الفصل 1100.cbz`, '進撃の巨人 第12話.cbz'])
    const long = join(root, deep, 'ون بيس الفصل 1100.cbz')
    expect(long.length).toBeGreaterThan(260)
    expect(says(await lookAtFiles([long, join(root, '進撃の巨人 第12話.cbz')], none)).map(([title, chapters]) => [title, chapters])).toEqual([['ون بيس', ['Chapter 1100']], ['進撃の巨人', ['Chapter 12']]])
  })
})

describe('what cannot be opened', () => {
  it('is named with the reason, and the rest opens', async () => {
    const root = lay({ 'empty.cbz': '', 'book.mobi': 'x', 'broken.epub': 'no book', 'fine.cbz': 'x' })
    const found = await lookAtFiles(['empty.cbz', 'book.mobi', 'broken.epub', 'gone.cbz', 'fine.cbz'].map((name) => join(root, name)), none)
    expect(found.works).toHaveLength(1)
    expect(found.problems).toEqual([
      { name: 'empty.cbz', message: 'The file is empty. Its download may have failed.' },
      { name: 'book.mobi', message: 'Manga Shelf cannot open this kind of file.' },
      { name: 'gone.cbz', message: 'It is not there any more. Was it moved or deleted?' },
      { name: 'broken.epub', message: 'This file is damaged or is not an EPUB book. Download it again.' }
    ])
  })

  it('a drive that is not there', async () => {
    const letter = [...'QXYZWV'].find((name) => spawnSync('cmd', ['/c', `if exist ${name}:\\ (exit 1) else (exit 0)`], { windowsHide: true }).status === 0)!
    expect((await lookAtFiles([`${letter}:\\Manga\\One Piece 1.cbz`], none)).problems).toEqual([{ name: 'One Piece 1.cbz', message: `Drive ${letter}: is not there. Connect it and try again.` }])
  })

  it('a drive that does not answer', async () => {
    const drives = new Drives(() => new Promise(() => {}))
    vi.useFakeTimers()
    try {
      const looking = lookAtFiles(['\\\\nas\\manga\\One Piece 1.cbz', 'E:\\Manga\\One Piece 2.cbz'], none, drives)
      await vi.advanceTimersByTimeAsync(21_000)
      expect((await looking).problems.map(({ message }) => message)).toEqual(['\\\\nas\\manga does not answer. Is that computer switched on?', 'Drive E: does not answer. Try again in a moment.'])
    } finally { vi.useRealTimers() }
  })

  it('a file another program keeps to itself', async () => {
    const path = join(lay(['held.cbz']), 'held.cbz')
    const holder = spawn('powershell.exe', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${path}', 'Open', 'ReadWrite', 'None'); 'held'; Start-Sleep 30`], { windowsHide: true })
    await new Promise((done) => holder.stdout.once('data', done))
    try {
      expect((await lookAtFiles([path], none)).problems).toEqual([{ name: 'held.cbz', message: 'Another program is using it. Close it there and try again.' }])
    } finally {
      const ended = new Promise((done) => holder.once('exit', done))
      holder.kill()
      await ended
    }
  })
})

it('the folder around a file: its own, one for everything, one that is emptied', () => {
  const folders = { everything: ['D:\\Files from the net'], temporary: ['C:\\Users\\me\\AppData\\Local\\Temp'] }
  const around = (folder: string) => surroundingsOf(folder, folders)
  expect(['D:\\Manga\\Berserk', 'D:\\', 'D:\\files from the net', 'E:\\Downloads', 'E:\\التنزيلات', 'E:\\Downloads\\Telegram Desktop', 'C:\\Users\\me\\AppData\\Local\\Temp\\Rar$DIa1', 'C:\\Users\\me\\AppData\\Local\\Temporary'].map(around))
    .toEqual(['own', 'everything', 'everything', 'everything', 'everything', 'everything', 'temporary', 'own'])
})

it('nothing in the folders is changed', async () => {
  const root = lay({ 'One Piece 1.cbz': makeZip([{ name: '1.png', data: makePng(20, 30) }]), 'The Silver Road.epub': book('The Silver Road') })
  const state = () => readdirSync(root).map((name) => { const { size, mtimeMs } = statSync(join(root, name)); return [name, size, mtimeMs] })
  const before = state()
  await lookAtFiles([root, ...readdirSync(root).map((name) => join(root, name))], none)
  expect(state()).toEqual(before)
})

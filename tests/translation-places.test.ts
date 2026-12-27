/** A translated chapter is found again although its file lies elsewhere and has another date: on another PC both are always so. */
import { promises as fsp, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NovelTranslator } from '../src/main/novel/translate'
import { Translator } from '../src/main/translate'
import type { Engine, TextEngine } from '../src/main/translate-engine'
import { stampOf, TranslationPlaces } from '../src/main/translation-places'
import { WorkNames } from '../src/main/work-names'
import { novelRefKey } from '../src/shared/novel'
import { chapterSourceUrl } from '../src/shared/source-url'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import { emptyLibrary, type Chapter, type Library } from '../src/shared/types'

const dirs: string[] = []
const fresh = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-places-')); dirs.push(dir); return dir }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const lines = (text: string) => ({ version: 1 as const, pageCount: 3, pages: { 1: [{ box: [0.1, 0.1, 0.3, 0.2] as [number, number, number, number], text }] } })
const novel = (text: string) => ({ version: 1 as const, count: 2, paragraphs: { 1: text }, marks: {}, names: {} })

/** The translators of one PC, with their folder. */
function pc(directory = join(fresh(), 'translations')) {
  mkdirSync(directory, { recursive: true })
  const places = new TranslationPlaces(directory)
  const pathOf = (url: string): string | null => (url.startsWith('manga://') ? decodeURIComponent(url.slice(url.indexOf('/', 8) + 1)) : null)
  const engine = {} as Engine & TextEngine
  const engines = { claude: engine, chatgpt: engine }
  const choice = { get: () => null, set: () => {} }
  const comics = new Translator({ directory, engines, choice, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} }, fileStamp: async (url) => { const path = pathOf(url); return path ? stampOf(path) : '' }, places: places.forComics(pathOf) })
  const novels = new NovelTranslator({ directory: join(directory, 'novels'), engines, names: new WorkNames(join(directory, 'names')), choice, notes: () => '', places: places.forNovels() })
  return { directory, places, comics, novels }
}
/** A work as files, and as pictures in folders. */
function manga(root: string): { cbz: string; pictures: string; book: string } {
  mkdirSync(join(root, 'Berserk', 'Chapter 2'), { recursive: true })
  writeFileSync(join(root, 'Berserk', 'Chapter 1.cbz'), 'the first chapter')
  for (const page of [1, 2, 3]) writeFileSync(join(root, 'Berserk', 'Chapter 2', `${page}.jpg`), `page ${page}`)
  writeFileSync(join(root, 'Berserk', 'Novel v01.epub'), 'a book')
  return { cbz: join(root, 'Berserk', 'Chapter 1.cbz'), pictures: join(root, 'Berserk', 'Chapter 2'), book: join(root, 'Berserk', 'Novel v01.epub') }
}
const comic = (path: string, kind: 'zip' | 'images') => ({ language: 'ar' as const, sourceUrl: chapterSourceUrl('', '', kind, path), pageCount: 3 })
const chapterOf = (path: string) => novelRefKey({ from: 'file', path, id: 'c4' })

describe('a translated chapter', () => {
  const busy = Object.assign(new Error('busy'), { code: 'EBUSY' })

  it('keeps a translation when its own file was held for a moment', async () => {
    const { comics } = pc()
    const key = comic(manga(fresh()).cbz, 'zip')
    await comics.save(key, lines('one'))
    const read = vi.spyOn(fsp, 'readFile').mockRejectedValueOnce(busy)
    try {
      expect(await comics.load(key)).toEqual(lines('one'))
      expect(await comics.load(key)).toEqual(lines('one'))
    } finally { read.mockRestore() }
  })

  it('keeps the file it just wrote when the first look found nothing', async () => {
    const { comics } = pc()
    const key = comic(manga(fresh()).cbz, 'zip')
    await comics.save(key, lines('one'))
    const read = vi.spyOn(fsp, 'readFile').mockRejectedValueOnce(Object.assign(new Error('missing'), { code: 'ENOENT' }))
    try {
      expect(await comics.load(key)).toEqual(lines('one'))
      expect(await comics.load(key)).toEqual(lines('one'))
    } finally { read.mockRestore() }
  })

  it('does not take a held book translation for a missing one', async () => {
    const { novels } = pc()
    const key = chapterOf(manga(fresh()).book)
    await novels.save(key, novel('one'))
    const read = vi.spyOn(fsp, 'readFile').mockRejectedValue(busy)
    try {
      await expect(novels.load(key)).rejects.toBe(busy)
    } finally { read.mockRestore() }
  })

  it('tries the notes again before adding to them', async () => {
    const { directory, places } = pc()
    await places.notePages({ 'https://site.test/1': 9 })
    const read = vi.spyOn(fsp, 'readFile').mockRejectedValueOnce(busy)
    try {
      await new TranslationPlaces(directory).notePages({ 'https://site.test/2': 4 })
    } finally { read.mockRestore() }
    expect(await new TranslationPlaces(directory).pagesOf('https://site.test/1')).toBe(9)
  })

  it('leaves held notes alone and reads them again for the next backup', async () => {
    const { directory, places } = pc()
    await places.notePages({ 'https://site.test/1': 9 })
    const again = new TranslationPlaces(directory)
    const read = vi.spyOn(fsp, 'readFile').mockRejectedValue(busy)
    try {
      await expect(again.notePages({ 'https://site.test/2': 4 })).rejects.toBe(busy)
    } finally { read.mockRestore() }
    expect(JSON.parse((await again.forBackup(emptyLibrary()))!).sites).toEqual({ 'https://site.test/1': 9 })
  })

  it('keeps the old file when the new place could not be noted', async () => {
    const directory = join(fresh(), 'translations')
    mkdirSync(directory, { recursive: true })
    const old = `${'a'.repeat(40)}.json`
    writeFileSync(join(directory, old), JSON.stringify(lines('one')))
    const key = comic(manga(fresh()).cbz, 'zip')
    const engine = {} as Engine & TextEngine
    const make = (stamp: string) => new Translator({
      directory, engines: { claude: engine, chatgpt: engine }, choice: { get: () => null, set: () => {} },
      prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} }, fileStamp: async () => stamp,
      places: { find: async () => old, note: async () => { throw new Error('disk full') } }
    })
    expect(await make('one').load(key)).toEqual(lines('one'))
    expect(readdirSync(directory)).toContain(old)
    expect(await make('two').load(key)).toEqual(lines('one'))
  })

  it('keeps what it can read of a partly damaged file for the next start', async () => {
    const { directory } = pc()
    writeFileSync(join(directory, 'places.json'), JSON.stringify({ version: 1, comics: 'broken', novels: [], sites: { 'https://site.test/1': 9 } }))
    expect(await new TranslationPlaces(directory).pagesOf('https://site.test/1')).toBe(9)
    expect(await new TranslationPlaces(directory).pagesOf('https://site.test/1')).toBe(9)
  })

  it('puts damaged notes aside before writing new ones', async () => {
    const { directory, places } = pc()
    writeFileSync(join(directory, 'places.json'), '{')
    await places.notePages({ 'https://site.test/2': 4 })
    const copy = readdirSync(directory).find((name) => name.startsWith('places.json.corrupt-'))
    expect(copy && readFileSync(join(directory, copy), 'utf8')).toBe('{')
  })

  it('is found again wherever its file lies now, and whenever it was copied', async () => {
    const root = fresh()
    const old = manga(join(root, 'E'))
    const { comics, novels, directory } = pc()
    await comics.save(comic(old.cbz, 'zip'), lines('الأول'))
    await comics.save(comic(old.pictures, 'images'), lines('الثاني'))
    await novels.save(chapterOf(old.book), novel('رواية'))
    cpSync(join(root, 'E'), join(root, 'D', 'Comics'), { recursive: true })
    const now = manga(join(root, 'D', 'Comics'))
    for (const path of Object.values(now)) utimesSync(path, 1000, 1000)
    expect((await comics.load(comic(now.cbz, 'zip')))?.pages[1][0].text).toBe('الأول')
    expect((await comics.load(comic(now.pictures, 'images')))?.pages[1][0].text).toBe('الثاني')
    expect((await novels.load(chapterOf(now.book)))?.paragraphs[1]).toBe('رواية')
    // From now on it is known by its new place, and no chapter of pages lies there twice.
    expect((await comics.load(comic(now.cbz, 'zip')))?.pages[1]).toHaveLength(1)
    expect([directory, join(directory, 'novels')].map((folder) => readdirSync(folder).filter((name) => /^[a-f0-9]{40}/.test(name)).length)).toEqual([2, 2])
    // Somebody has both, and reads the first one again.
    expect(await comics.load(comic(old.cbz, 'zip'))).not.toBeNull()
  })

  it('of a novel stays where it is when another novel has files of the same names', async () => {
    const root = fresh()
    const { novels } = pc()
    const [one, other] = ['Silver Road', 'Copper Gate'].map((work) => chapterOf(join(root, work, 'Volume 1', 'Chapter 4.txt')))
    await novels.save(one, novel('طريق الفضة'))
    // By its name alone it may be the same book in another place. The marks of its paragraphs say that it is not.
    await novels.load(other)
    await novels.save(other, novel('بوابة النحاس'))
    expect((await novels.load(one))?.paragraphs[1]).toBe('طريق الفضة')
    expect((await novels.load(other))?.paragraphs[1]).toBe('بوابة النحاس')
  })

  it('is not shown on another file of that name', async () => {
    const root = fresh()
    const { cbz } = manga(join(root, 'E'))
    const { comics } = pc()
    await comics.save(comic(cbz, 'zip'), lines('الأول'))
    const better = manga(join(root, 'D'))
    writeFileSync(better.cbz, 'the first chapter in a better scan')
    expect(await comics.load(comic(better.cbz, 'zip'))).toBeNull()
    expect(await comics.load({ ...comic(manga(join(root, 'C')).cbz, 'zip'), pageCount: 4 })).toBeNull()
    // The same name in the folder of another work.
    mkdirSync(join(root, 'D', 'Naruto'))
    writeFileSync(join(root, 'D', 'Naruto', 'Chapter 1.cbz'), 'the first chapter')
    expect(await comics.load(comic(join(root, 'D', 'Naruto', 'Chapter 1.cbz'), 'zip'))).toBeNull()
  })

  it('does not come back when it is to be made again', async () => {
    const root = fresh()
    const old = manga(join(root, 'E'))
    const { comics } = pc()
    await comics.save(comic(old.cbz, 'zip'), lines('الأول'))
    const now = manga(join(root, 'D'))
    await comics.load(comic(now.cbz, 'zip'))
    await comics.forget(comic(now.cbz, 'zip'))
    expect(await comics.load(comic(now.cbz, 'zip'))).toBeNull()
  })

  it('of a site is known by its address alone', async () => {
    const { comics, directory } = pc()
    await comics.save({ language: 'ar', sourceUrl: 'https://hazelwood.example/manga/x/1/', pageCount: 3 }, lines('x'))
    expect(readdirSync(directory).filter((name) => name === 'places.json')).toEqual([])
  })
})

describe('for a backup', () => {
  const library = (root: string): Library => {
    const chapter = (number: number, extra: Partial<Chapter>): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: '', variants: [], ...extra })
    return { ...emptyLibrary(), series: [{
      id: 'b', title: 'Berserk', rootPath: join(root, 'Berserk'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1,
      chapters: [chapter(1, { file: 'Chapter 1.cbz', kind: 'zip', pageCount: 3 }), chapter(2, { file: 'Chapter 2', kind: 'images', pageCount: 3, absolutePath: join(root, 'Berserk', 'Chapter 2') }), chapter(3, { file: 'Novel v01.epub#c4', kind: 'text' }), chapter(4, { file: 'gone.cbz', kind: 'zip', pageCount: 3 })]
    }] }
  }

  it('also those are noted that were translated before anybody noted where', async () => {
    const root = fresh()
    const old = manga(root)
    const one = pc()
    await one.comics.save(comic(old.cbz, 'zip'), lines('الأول'))
    await one.comics.save(comic(old.pictures, 'images'), lines('الثاني'))
    await one.novels.save(chapterOf(old.book), novel('رواية'))
    // As 1.9.5 left it.
    rmSync(join(one.directory, 'places.json'))
    const noted = await pc(one.directory).places.forBackup(library(root))
    expect(JSON.parse(noted!).comics).toHaveLength(2)
    expect(JSON.parse(noted!).novels).toHaveLength(1)

    // On the other PC only the files and this list arrive.
    const elsewhere = manga(join(fresh(), 'Anything'))
    const two = pc()
    cpSync(one.directory, two.directory, { recursive: true })
    await two.places.bringIn(JSON.parse(noted!))
    expect((await two.comics.load(comic(elsewhere.pictures, 'images')))?.pages[1][0].text).toBe('الثاني')
    expect((await two.novels.load(chapterOf(elsewhere.book)))?.paragraphs[1]).toBe('رواية')
    // What has not been opened there yet is in the next backup all the same.
    expect(JSON.parse((await two.places.forBackup(emptyLibrary()))!).comics).toHaveLength(2)
  })

  it('the pages of a chapter nobody opened are still known once its site has another address', async () => {
    const directory = join(fresh(), 'translations'), url = (host: string, chapter: number): string => `https://${host}/work/${chapter}`
    await new TranslationPlaces(directory).notePages({ [url('old.test', 1)]: 9, [url('old.test', 2)]: 12 })
    const moved = new TranslationPlaces(directory, (name) => [name.replace('new.test', 'old.test')])
    await moved.notePages({ [url('new.test', 2)]: 14 })
    expect(await Promise.all([1, 2, 3].map((chapter) => moved.pagesOf(url('new.test', chapter))))).toEqual([9, 14, undefined])
  })

  it('nothing is noted when there is nothing', async () => {
    const { places, directory } = pc()
    expect(await places.forBackup(library(fresh()))).toBeNull()
    renameSync(directory, `${directory}-away`)
    expect(await places.forBackup(library(fresh()))).toBeNull()
  })

  it('and only names of translations are believed', async () => {
    const root = fresh()
    const { cbz } = manga(root)
    const { places, comics, directory } = pc()
    const outside = join(directory, '..', 'secret.json')
    writeFileSync(outside, JSON.stringify(lines('سر')))
    await places.bringIn({ version: 1, comics: [{ at: 'berserk/chapter 1.cbz', pages: 3, bytes: 17, file: '../secret.json' }, { at: 5 }, null], novels: 'x' })
    await places.bringIn('nonsense')
    expect(await comics.load(comic(cbz, 'zip'))).toBeNull()
    expect(readFileSync(outside, 'utf8')).toContain('سر')
  })
})

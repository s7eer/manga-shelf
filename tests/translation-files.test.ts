import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelTranslator } from '../src/main/novel/translate'
import { Translator } from '../src/main/translate'
import type { Engine, TextEngine } from '../src/main/translate-engine'
import { TranslationFiles } from '../src/main/translation-files'
import { TranslationPlaces } from '../src/main/translation-places'
import { WorkNames } from '../src/main/work-names'
import type { NovelTranslation } from '../src/shared/novel'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import type { ChapterTranslation } from '../src/shared/translate'
import { FILE_LIMITS, writeTranslationFile, type FileChapter, type KeptKey, type SaveTranslations, type TranslationFile } from '../src/shared/translation-file'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
const folder = (): string => {
  const path = mkdtempSync(join(tmpdir(), 'manga-share-'))
  folders.push(path)
  return path
}

/** Somebody with a data folder of their own. Nobody here has a plan. */
function person({ unplugged = false } = {}) {
  const directory = folder()
  const names = new WorkNames(join(directory, 'names'))
  const engine = { state: async () => 'signed-out', stopAll: () => {} } as unknown as Engine & TextEngine
  const engines = { claude: engine, chatgpt: engine }
  const choice = { get: () => null, set: () => {} }
  const pages = new Translator({ directory, names, engines, choice, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} }, fileStamp: async (url) => (url.startsWith('manga:') ? '9:9' : '') })
  const novels = new NovelTranslator({ directory: join(directory, 'novels'), engines, names, choice, notes: () => '' })
  const places = new TranslationPlaces(directory)
  const files = new TranslationFiles({ pages, novels, names, places, isThere: async () => !unplugged })
  return { directory, names, pages, novels, places, files }
}
const SITE = 'https://site.com/berserk/307/'
const LOCAL = 'manga://zip/D%3A%5CManga%5CBerserk%5CChapter%20308.cbz'
const line = (text: string) => ({ box: [0.3, 0.2, 0.7, 0.3], text }) as ChapterTranslation['pages'][string][number]
const doc = (pageCount: number, words: string): ChapterTranslation => ({ version: 1, pageCount, pages: { 1: [line(words)], 2: [] } })
const novel: NovelTranslation = { version: 1, count: 2, paragraphs: { 1: 'وصل سالم.', 2: 'ثم ذهب.' }, marks: { 1: 'a1', 2: 'b2' }, names: { Salem: 'سالم' } }
const wish = (chapters: SaveTranslations['chapters'], more: Partial<SaveTranslations> = {}): SaveTranslations => ({ work: 'Berserk', title: 'Berserk', also: [], chapters, ...more })
const onSite = { key: { kind: 'pages', sourceUrl: SITE, pageCount: 2 } as KeptKey, number: 307, name: 'Chapter 307', url: SITE, shapes: [0.7, 0.7] }
const onDisk = { key: { kind: 'pages', sourceUrl: LOCAL, pageCount: 2 } as KeptKey, number: 308, name: 'Chapter 308', shapes: [0.7, 0.7] }
const ofText = { key: { kind: 'text', chapter: 'file:d:/books/a.epub#c1' } as KeptKey, number: 1, name: 'Chapter 1', shapes: [] }

describe('what one person has translated, for another one', () => {
  it('goes from one data folder into the other: a chapter of a site, one of the disk, and a novel', async () => {
    const [one, two] = [person(), person()]
    await one.pages.save({ sourceUrl: SITE, pageCount: 2 }, doc(2, 'غاتس هنا'))
    await one.pages.save({ sourceUrl: LOCAL, pageCount: 2 }, doc(2, 'سطر'))
    await one.novels.save('file:d:/books/a.epub#c1', novel)
    await one.names.add('Berserk', 'x', [{ name: 'Guts', arabic: 'غاتس', gender: 'm' }, { name: 'Griffith', arabic: 'غريفيث' }, { name: 'Salem', arabic: 'سليم' }])
    const target = join(folder(), 'x.mangatranslation')
    await one.files.write(target, wish([onSite, onDisk, ofText]))

    const text = readFileSync(target, 'utf8')
    expect(text).not.toMatch(/manga:\/\/|file:|epub|cbz|Manga%5C/i)
    const read = await two.files.read(target)
    const file = read.ok ? read.file : expect.fail(read.problem)
    // A name that none of these chapters has would tell what comes later.
    expect(file.names).toEqual([{ name: 'Guts', arabic: 'غاتس', gender: 'm' }, { name: 'Salem', arabic: 'سليم' }])
    expect(file.chapters.map(({ number, url }) => [number, url])).toEqual([[307, SITE], [308, undefined], [1, undefined]])

    const elsewhere = 'manga://img/E%3A%5CBerserk%5C308'
    await two.files.keep({
      work: 'بيرسيرك', names: file.names, chapters: [
        { key: { kind: 'pages', sourceUrl: SITE, pageCount: 2 }, translation: file.chapters[0].translation },
        { key: { kind: 'pages', sourceUrl: elsewhere, pageCount: 2 }, translation: file.chapters[1].translation },
        { key: { kind: 'text', chapter: 'site:larkspur:https://a/1' }, translation: file.chapters[2].translation }
      ]
    })
    expect(await two.pages.load({ sourceUrl: SITE, pageCount: 2 })).toEqual(doc(2, 'غاتس هنا'))
    expect(await two.pages.load({ sourceUrl: elsewhere, pageCount: 2 })).toEqual(doc(2, 'سطر'))
    expect(await two.novels.load('site:larkspur:https://a/1')).toEqual(novel)
    expect(await two.names.of('بيرسيرك')).toEqual(file.names)
  })

  it('leaves out chapters that are not translated any more, and says when none is left', async () => {
    const one = person()
    await one.pages.save({ sourceUrl: SITE, pageCount: 2 }, doc(2, 'سطر'))
    const target = join(folder(), 'x.mangatranslation')
    await one.files.write(target, wish([onSite, onDisk]))
    const read = await one.files.read(target)
    expect(read.ok && read.file.chapters).toHaveLength(1)
    await expect(one.files.write(target, wish([onDisk]))).rejects.toThrow('translation')
    // What was there before is still whole, and nothing half finished lies beside it.
    expect(readdirSync(join(target, '..'))).toEqual(['x.mangatranslation'])
    expect((await one.files.read(target)).ok).toBe(true)
  })

  it('is refused when the window sends something else than chapters', async () => {
    const { files } = person()
    for (const chapters of [[], 'x', [{ ...onSite, key: { kind: 'pages', sourceUrl: 'file:///C:/x', pageCount: 2 } }], [{ ...onSite, key: null }]]) {
      await expect(files.write(join(folder(), 'x'), wish(chapters as SaveTranslations['chapters']))).rejects.toThrow()
    }
  })
})

describe('what is kept', () => {
  const chapter = (more: Partial<FileChapter> = {}): FileChapter => ({ kind: 'pages', number: 1, name: 'Chapter 1', shapes: [], translation: doc(2, 'غاتس'), ...more }) as FileChapter

  it('is known for a chapter of a site that nobody has opened here yet', async () => {
    const { files, directory, pages } = person()
    const keys: KeptKey[] = [{ kind: 'pages', sourceUrl: SITE }, { kind: 'pages', sourceUrl: SITE, pageCount: 9 }, { kind: 'pages', sourceUrl: LOCAL }, { kind: 'text', chapter: 'site:x:https://a/1' }]
    expect(await files.kept(keys)).toEqual([null, null, null, null])
    await files.keep({ work: 'Berserk', names: [], chapters: [{ key: { kind: 'pages', sourceUrl: SITE, pageCount: 2 }, translation: doc(2, 'سطر') }, { key: { kind: 'text', chapter: 'site:x:https://a/1' }, translation: novel }] })
    expect(await files.kept(keys)).toEqual([{ pages: 2, done: 2 }, null, null, { pages: 100, done: 100 }])
    // Also after a start, and not any more once it is taken out.
    const again = new TranslationFiles({ pages, novels: person().novels, names: person().names, places: new TranslationPlaces(directory), isThere: async () => true })
    expect(await again.kept(keys.slice(0, 1))).toEqual([{ pages: 2, done: 2 }])
    await files.remove(keys.slice(0, 1), 'Berserk')
    expect(await files.kept(keys)).toEqual([null, null, null, { pages: 100, done: 100 }])
  })

  it('says how much of a novel is there: whoever stops on the way leaves a part', async () => {
    const { files, novels } = person()
    const kept = async (count: number, done: number) => {
      await novels.save('x', { version: 1, count, paragraphs: Object.fromEntries(Array.from({ length: done }, (_, at) => [at + 1, 'سطر'])) })
      return (await files.kept([{ kind: 'text', chapter: 'x' }]))[0]
    }
    expect(await kept(200, 1)).toEqual({ pages: 100, done: 1 })
    expect(await kept(200, 90)).toEqual({ pages: 100, done: 45 })
    // The stars between two parts are never translated.
    expect(await kept(200, 185)).toEqual({ pages: 100, done: 100 })
    expect(await kept(200, 0)).toBeNull()
  })

  it('goes to a new PC with a backup, also the chapter of a site that nobody has opened', async () => {
    const [here, there] = [person(), person()]
    await here.files.keep({ work: 'Berserk', names: [], chapters: [{ key: { kind: 'pages', sourceUrl: SITE }, translation: doc(2, 'سطر') }] })
    const notes = await here.places.forBackup({ series: [], read: {}, progress: {} })
    await there.places.bringIn(JSON.parse(notes!))
    for (const name of readdirSync(here.directory).filter((file) => /^[a-f0-9]{40}\.json$/.test(file))) copyFileSync(join(here.directory, name), join(there.directory, name))
    expect(await there.files.kept([{ kind: 'pages', sourceUrl: SITE }])).toEqual([{ pages: 2, done: 2 }])
    await here.files.remove([{ kind: 'pages', sourceUrl: SITE }], 'Berserk')
    expect(await here.places.forBackup({ series: [], read: {}, progress: {} })).toBeNull()
  })

  it('is not looked for on a drive that is not there', async () => {
    const { files, pages } = person({ unplugged: true })
    await pages.save({ sourceUrl: LOCAL, pageCount: 2 }, doc(2, 'سطر'))
    await pages.save({ sourceUrl: SITE, pageCount: 2 }, doc(2, 'سطر'))
    expect(await files.kept([onDisk.key, onSite.key])).toEqual([null, { pages: 2, done: 2 }])
  })

  it('is taken out again with the names it brought, and with nothing else', async () => {
    const { files, names, pages, novels } = person()
    await names.set('Berserk', 'Casca', 'كاسكا')
    await files.keep({
      work: 'Berserk', names: [{ name: 'Guts', arabic: 'غاتس' }, { name: 'Salem', arabic: 'سالم' }, { name: 'Casca', arabic: 'كاسكا الثانية' }],
      chapters: [{ key: onSite.key, translation: chapter().translation }, { key: ofText.key, translation: novel }]
    })
    expect((await names.of('Berserk')).map(({ name, arabic }) => `${name}: ${arabic}`)).toEqual(['Casca: كاسكا', 'Guts: غاتس', 'Salem: سالم'])
    await files.remove([onSite.key], 'Berserk')
    expect((await names.of('Berserk')).map(({ name }) => name)).toEqual(['Casca', 'Salem'])
    expect(await pages.load({ sourceUrl: SITE, pageCount: 2 })).toBeNull()
    await files.remove([ofText.key], 'Berserk')
    expect((await names.of('Berserk')).map(({ name }) => name)).toEqual(['Casca'])
    expect(await novels.load('file:d:/books/a.epub#c1')).toBeNull()
  })
})

describe('reading a file', () => {
  it('that is too large, a folder or gone is no translation', async () => {
    const { files } = person()
    const path = join(folder(), 'large.mangatranslation')
    writeFileSync(path, `${writeTranslationFile({ title: 'A', also: [], names: [], chapters: [] } satisfies TranslationFile)}${' '.repeat(FILE_LIMITS.bytes)}`)
    expect(await files.read(path)).toEqual({ ok: false, problem: 'other' })
    await expect(files.read(join(path, '..'))).resolves.toEqual({ ok: false, problem: 'other' })
    await expect(files.read(`${path}x`)).rejects.toThrow()
  })
})

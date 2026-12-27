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
const wish = (chapters: SaveTranslations['chapters'], more: Partial<SaveTranslations> = {}): SaveTranslations => ({ language: 'ar', work: 'Berserk', title: 'Berserk', also: [], chapters, ...more })
const onSite = { key: { kind: 'pages', language: 'ar', sourceUrl: SITE, pageCount: 2 } as KeptKey, number: 307, name: 'Chapter 307', url: SITE, shapes: [0.7, 0.7] }
const onDisk = { key: { kind: 'pages', language: 'ar', sourceUrl: LOCAL, pageCount: 2 } as KeptKey, number: 308, name: 'Chapter 308', shapes: [0.7, 0.7] }
const ofText = { key: { kind: 'text', language: 'ar', chapter: 'file:d:/books/a.epub#c1' } as KeptKey, number: 1, name: 'Chapter 1', shapes: [] }

describe('what one person has translated, for another one', () => {
  it('goes from one data folder into the other: a chapter of a site, one of the disk, and a novel', async () => {
    const [one, two] = [person(), person()]
    await one.pages.save({ language: 'ar', sourceUrl: SITE, pageCount: 2 }, doc(2, 'غاتس هنا'))
    await one.pages.save({ language: 'ar', sourceUrl: LOCAL, pageCount: 2 }, doc(2, 'سطر'))
    await one.novels.save('file:d:/books/a.epub#c1', novel)
    await one.names.add('Berserk', 'x', [{ name: 'Guts', written: 'غاتس', gender: 'm' }, { name: 'Griffith', written: 'غريفيث' }, { name: 'Salem', written: 'سليم' }])
    const target = join(folder(), 'x.mangatranslation')
    await one.files.write(target, wish([onSite, onDisk, ofText]))

    const text = readFileSync(target, 'utf8')
    expect(text).not.toMatch(/manga:\/\/|file:|epub|cbz|Manga%5C/i)
    const read = await two.files.read(target)
    const file = read.ok ? read.file : expect.fail(read.problem)
    // A name that none of these chapters has would tell what comes later.
    expect(file.names).toEqual([{ name: 'Guts', written: 'غاتس', gender: 'm' }, { name: 'Salem', written: 'سليم' }])
    expect(file.chapters.map(({ number, url }) => [number, url])).toEqual([[307, SITE], [308, undefined], [1, undefined]])

    const elsewhere = 'manga://img/E%3A%5CBerserk%5C308'
    await two.files.keep({
      language: 'ar', work: 'بيرسيرك', names: file.names, chapters: [
        { key: { kind: 'pages', language: 'ar', sourceUrl: SITE, pageCount: 2 }, translation: file.chapters[0].translation },
        { key: { kind: 'pages', language: 'ar', sourceUrl: elsewhere, pageCount: 2 }, translation: file.chapters[1].translation },
        { key: { kind: 'text', language: 'ar', chapter: 'site:larkspur:https://a/1' }, translation: file.chapters[2].translation }
      ]
    })
    expect(await two.pages.load({ language: 'ar', sourceUrl: SITE, pageCount: 2 })).toEqual(doc(2, 'غاتس هنا'))
    expect(await two.pages.load({ language: 'ar', sourceUrl: elsewhere, pageCount: 2 })).toEqual(doc(2, 'سطر'))
    expect(await two.novels.load('site:larkspur:https://a/1')).toEqual(novel)
    expect(await two.names.of('بيرسيرك')).toEqual(file.names)
  })

  it('leaves out chapters that are not translated any more, and says when none is left', async () => {
    const one = person()
    await one.pages.save({ language: 'ar', sourceUrl: SITE, pageCount: 2 }, doc(2, 'سطر'))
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
    for (const chapters of [[], 'x', [{ ...onSite, key: { kind: 'pages', language: 'ar', sourceUrl: 'file:///C:/x', pageCount: 2 } }], [{ ...onSite, key: null }]]) {
      await expect(files.write(join(folder(), 'x'), wish(chapters as SaveTranslations['chapters']))).rejects.toThrow()
    }
  })
})

describe('what is kept', () => {
  const chapter = (more: Partial<FileChapter> = {}): FileChapter => ({ kind: 'pages', number: 1, name: 'Chapter 1', shapes: [], translation: doc(2, 'غاتس'), ...more }) as FileChapter

  it('is known for a chapter of a site that nobody has opened here yet', async () => {
    const { files, directory, pages } = person()
    const keys: KeptKey[] = [{ kind: 'pages', language: 'ar', sourceUrl: SITE }, { kind: 'pages', language: 'ar', sourceUrl: SITE, pageCount: 9 }, { kind: 'pages', language: 'ar', sourceUrl: LOCAL }, { kind: 'text', language: 'ar', chapter: 'site:x:https://a/1' }]
    expect(await files.kept(keys)).toEqual([null, null, null, null])
    await files.keep({ language: 'ar', work: 'Berserk', names: [], chapters: [{ key: { kind: 'pages', language: 'ar', sourceUrl: SITE, pageCount: 2 }, translation: doc(2, 'سطر') }, { key: { kind: 'text', language: 'ar', chapter: 'site:x:https://a/1' }, translation: novel }] })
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
      return (await files.kept([{ kind: 'text', language: 'ar', chapter: 'x' }]))[0]
    }
    expect(await kept(200, 1)).toEqual({ pages: 100, done: 1 })
    expect(await kept(200, 90)).toEqual({ pages: 100, done: 45 })
    // The stars between two parts are never translated.
    expect(await kept(200, 185)).toEqual({ pages: 100, done: 100 })
    expect(await kept(200, 0)).toBeNull()
  })

  it('goes to a new PC with a backup, also the chapter of a site that nobody has opened', async () => {
    const [here, there] = [person(), person()]
    await here.files.keep({ language: 'ar', work: 'Berserk', names: [], chapters: [{ key: { kind: 'pages', language: 'ar', sourceUrl: SITE }, translation: doc(2, 'سطر') }] })
    const notes = await here.places.forBackup({ series: [], read: {}, progress: {} })
    await there.places.bringIn(JSON.parse(notes!))
    for (const name of readdirSync(here.directory).filter((file) => /^[a-f0-9]{40}\.json$/.test(file))) copyFileSync(join(here.directory, name), join(there.directory, name))
    expect(await there.files.kept([{ kind: 'pages', language: 'ar', sourceUrl: SITE }])).toEqual([{ pages: 2, done: 2 }])
    await here.files.remove([{ kind: 'pages', language: 'ar', sourceUrl: SITE }], 'Berserk')
    expect(await here.places.forBackup({ series: [], read: {}, progress: {} })).toBeNull()
  })

  it('is not looked for on a drive that is not there', async () => {
    const { files, pages } = person({ unplugged: true })
    await pages.save({ language: 'ar', sourceUrl: LOCAL, pageCount: 2 }, doc(2, 'سطر'))
    await pages.save({ language: 'ar', sourceUrl: SITE, pageCount: 2 }, doc(2, 'سطر'))
    expect(await files.kept([onDisk.key, onSite.key])).toEqual([null, { pages: 2, done: 2 }])
  })

  it('is taken out again with the names it brought, and with nothing else', async () => {
    const { files, names, pages, novels } = person()
    await names.set('Berserk', 'Casca', 'كاسكا')
    await files.keep({
      language: 'ar', work: 'Berserk', names: [{ name: 'Guts', written: 'غاتس' }, { name: 'Salem', written: 'سالم' }, { name: 'Casca', written: 'كاسكا الثانية' }],
      chapters: [{ key: onSite.key, translation: chapter().translation }, { key: ofText.key, translation: novel }]
    })
    expect((await names.of('Berserk')).map(({ name, written }) => `${name}: ${written}`)).toEqual(['Casca: كاسكا', 'Guts: غاتس', 'Salem: سالم'])
    await files.remove([onSite.key], 'Berserk')
    expect((await names.of('Berserk')).map(({ name }) => name)).toEqual(['Casca', 'Salem'])
    expect(await pages.load({ language: 'ar', sourceUrl: SITE, pageCount: 2 })).toBeNull()
    await files.remove([ofText.key], 'Berserk')
    expect((await names.of('Berserk')).map(({ name }) => name)).toEqual(['Casca'])
    expect(await novels.load('file:d:/books/a.epub#c1')).toBeNull()
  })
})

describe('both languages side by side', () => {
  const enSite = { key: { kind: 'pages', language: 'en', sourceUrl: SITE, pageCount: 2 } as KeptKey, number: 307, name: 'Chapter 307', url: SITE, shapes: [0.7, 0.7] }
  const enText = { key: { kind: 'text', language: 'en', chapter: 'site:larkspur:https://a/1' } as KeptKey, number: 1, name: 'Chapter 1', shapes: [] }
  const englishNovel: NovelTranslation = { version: 1, count: 2, paragraphs: { 1: 'Salem arrived.', 2: 'Then he left.' }, marks: { 1: 'a1', 2: 'b2' }, names: { Salem: 'Salem' } }

  it('a file of English is read and kept as English, even where the reader has Arabic', async () => {
    const [one, two] = [person(), person()]
    await one.pages.save({ language: 'en', sourceUrl: SITE, pageCount: 2 }, doc(2, 'Hello Guts'))
    await one.novels.save('site:larkspur:https://a/1', englishNovel, 'en')
    await one.names.add('Berserk', 'x', [{ name: 'Guts', written: 'Guts' }], { language: 'en' })
    const target = join(folder(), 'x.mangatranslation')
    await one.files.write(target, wish([enSite, enText], { language: 'en', work: 'Berserk' }))
    const text = readFileSync(target, 'utf8')
    expect(text).toContain('"language":"en"')
    expect(text).toContain('"english":"Guts"')

    const read = await two.files.read(target)
    const file = read.ok ? read.file : expect.fail(read.problem)
    expect(file.language).toBe('en')
    expect(file.names).toEqual([{ name: 'Guts', written: 'Guts' }])
    // Here the reader has Arabic for the same chapter, and keeps it.
    await two.pages.save({ language: 'ar', sourceUrl: SITE, pageCount: 2 }, doc(2, 'مرحبا'))
    await two.names.set('Berserk', 'Guts', 'غاتس')
    await two.files.keep({
      language: 'en', work: 'Berserk', names: file.names, chapters: [
        { key: enSite.key, translation: file.chapters[0].translation },
        { key: enText.key, translation: file.chapters[1].translation }
      ]
    })
    expect(await two.pages.load({ language: 'ar', sourceUrl: SITE, pageCount: 2 })).toEqual(doc(2, 'مرحبا'))
    expect(await two.pages.load({ language: 'en', sourceUrl: SITE, pageCount: 2 })).toEqual(doc(2, 'Hello Guts'))
    expect(await two.novels.load('site:larkspur:https://a/1', 'en')).toEqual(englishNovel)
    expect(await two.novels.load('site:larkspur:https://a/1', 'ar')).toBeNull()
    expect(await two.names.of('Berserk')).toEqual([{ name: 'Guts', written: 'غاتس' }])
    expect(await two.names.of('Berserk', 'en')).toEqual([{ name: 'Guts', written: 'Guts' }])
  })

  it('counts what is saved of each language by itself, and takes out only the one asked for', async () => {
    const at = person()
    await at.pages.save({ language: 'ar', sourceUrl: SITE, pageCount: 2 }, doc(2, 'مرحبا'))
    await at.pages.save({ language: 'en', sourceUrl: SITE, pageCount: 2 }, { version: 1, pageCount: 2, pages: { 1: [line('Hello')] } })
    const arKey: KeptKey = { kind: 'pages', language: 'ar', sourceUrl: SITE, pageCount: 2 }
    const enKey: KeptKey = { kind: 'pages', language: 'en', sourceUrl: SITE, pageCount: 2 }
    expect(await at.files.kept([arKey, enKey])).toEqual([{ pages: 2, done: 2 }, { pages: 2, done: 1 }])
    await at.names.set('Berserk', 'Guts', 'غاتس')
    await at.files.keep({ language: 'en', work: 'Berserk', names: [{ name: 'Guts', written: 'Guts' }], chapters: [{ key: enKey, translation: { version: 1, pageCount: 2, pages: { 1: [line('Hello')] } } }] })
    await at.files.remove([enKey], 'Berserk')
    expect(await at.files.kept([arKey, enKey])).toEqual([{ pages: 2, done: 2 }, null])
    expect(await at.names.of('Berserk')).toEqual([{ name: 'Guts', written: 'غاتس' }])
    expect(await at.names.of('Berserk', 'en')).toEqual([])
  })

  it('puts names back in each language from the chapters that stay', async () => {
    const at = person()
    await at.pages.save({ language: 'ar', sourceUrl: `${SITE}1/`, pageCount: 2 }, doc(2, 'غاتس هنا'))
    await at.pages.save({ language: 'ar', sourceUrl: `${SITE}2/`, pageCount: 2 }, doc(2, 'غاتس مرة أخرى'))
    await at.pages.save({ language: 'en', sourceUrl: `${SITE}1/`, pageCount: 2 }, doc(2, 'Guts here'))
    await at.pages.save({ language: 'en', sourceUrl: `${SITE}2/`, pageCount: 2 }, doc(2, 'Guts again'))
    const chapter = (language: 'ar' | 'en', number: number): KeptKey => ({ kind: 'pages', language, sourceUrl: `${SITE}${number}/`, pageCount: 2 })
    await at.files.keep({
      language: 'ar', work: 'Berserk', names: [{ name: 'Guts', written: 'غاتس' }],
      chapters: [{ key: chapter('ar', 1), translation: doc(2, 'غاتس هنا') }, { key: chapter('ar', 2), translation: doc(2, 'غاتس مرة أخرى') }]
    })
    await at.files.keep({
      language: 'en', work: 'Berserk', names: [{ name: 'Guts', written: 'Guts' }],
      chapters: [{ key: chapter('en', 1), translation: doc(2, 'Guts here') }, { key: chapter('en', 2), translation: doc(2, 'Guts again') }]
    })
    expect((await at.names.of('Berserk')).map(({ name }) => name)).toEqual(['Guts'])
    expect((await at.names.of('Berserk', 'en')).map(({ name }) => name)).toEqual(['Guts'])
    await at.files.remove([chapter('ar', 1), chapter('en', 1)], 'Berserk', [chapter('ar', 2), chapter('en', 2)])
    expect(await at.names.of('Berserk')).toEqual([{ name: 'Guts', written: 'غاتس' }])
    expect(await at.names.of('Berserk', 'en')).toEqual([{ name: 'Guts', written: 'Guts' }])
  })
})

describe('reading a file', () => {
  it('that is too large, a folder or gone is no translation', async () => {
    const { files } = person()
    const path = join(folder(), 'large.mangatranslation')
    writeFileSync(path, `${writeTranslationFile({ language: 'ar', title: 'A', also: [], names: [], chapters: [] } satisfies TranslationFile)}${' '.repeat(FILE_LIMITS.bytes)}`)
    expect(await files.read(path)).toEqual({ ok: false, problem: 'other' })
    await expect(files.read(join(path, '..'))).resolves.toEqual({ ok: false, problem: 'other' })
    await expect(files.read(`${path}x`)).rejects.toThrow()
  })
})

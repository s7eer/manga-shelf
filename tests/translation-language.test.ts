/** Two languages side by side: preferences, chapters, names, novels, samples and places never mix. */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { joinSettings } from '../src/main/backup/join-settings'
import { mark, novelFileName, NovelTranslator, readNovelRequest } from '../src/main/novel/translate'
import { SettingsStore } from '../src/main/settings-store'
import { Stories } from '../src/main/stories'
import { comicFileName, Translator, validateKey, validateMend, validateRequest } from '../src/main/translate'
import { stampOf, TranslationPlaces } from '../src/main/translation-places'
import { WorkNames } from '../src/main/work-names'
import { readAnswer, readNames, readPage, readTranslation, type ChapterTranslation, type TranslateRequest } from '../src/shared/translate'
import type { NovelTranslation } from '../src/shared/novel'
import type { AppSettings, Chapter, Library } from '../src/shared/types'
import { emptyLibrary } from '../src/shared/types'
import { chapterSourceUrl } from '../src/shared/source-url'
import { DEFAULT_TRANSLATE_PREFS, defaultTranslatePrefs, readTranslatePrefs, withoutLanguage } from '../src/shared/translate-prefs'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
const folder = (): string => { const path = mkdtempSync(join(tmpdir(), 'manga-language-')); folders.push(path); return path }

const tile = { width: 1000, height: 1600, jpeg: new Uint8Array([1, 2, 3]) }
const engine = {
  state: async () => 'ready' as const, stopAll: () => {},
  ask: async () => ({ ok: true as const, tiles: [[]], names: [] }),
  askText: async () => ({ ok: true as const, paragraphs: [], names: [], teller: null })
} as unknown as import('../src/main/translate-engine').Engine & import('../src/main/translate-engine').TextEngine
const noChoice = { get: () => null, set: () => {} }
const translatorOf = (directory: string, places?: ReturnType<TranslationPlaces['forComics']>, fileStamp?: (url: string) => Promise<string>) =>
  new Translator({ directory, engines: { claude: engine, chatgpt: engine }, choice: noChoice, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} }, places, ...(fileStamp ? { fileStamp } : {}) })
const novelsOf = (directory: string, names = new WorkNames(join(folder(), 'names')), places?: ReturnType<TranslationPlaces['forNovels']>) =>
  new NovelTranslator({ directory, engines: { claude: engine, chatgpt: engine }, names, choice: noChoice, notes: () => '', places })

const line = (text: string) => ({ box: [0.1, 0.1, 0.4, 0.2] as [number, number, number, number], text })
const doc = (text: string, pageCount = 2): ChapterTranslation => ({ version: 1, pageCount, pages: { 1: [line(text)], 2: [] } })
const novel = (text: string): NovelTranslation => ({ version: 1, count: 2, paragraphs: { 0: 'Chapter 1', 1: text }, marks: { 1: 'a1' }, names: {} })

describe('preferences of the language', () => {
  it('reads a missing or unknown language as Arabic, and keeps each language apart', () => {
    expect(readTranslatePrefs({})).toEqual(DEFAULT_TRANSLATE_PREFS)
    expect(readTranslatePrefs({ language: 'xx', style: 'saudi' }).language).toBe('ar')
    expect(readTranslatePrefs({ language: 'xx', style: 'saudi' }).style).toBe('saudi')
    expect(defaultTranslatePrefs('en')).toMatchObject({ language: 'en', style: 'balanced', notes: '' })

    const directory = folder(), store = new SettingsStore(directory)
    store.load()
    const english = { language: 'en' as const, style: 'action' as const, notes: 'Short lines.', font: 'plex' as const, size: 'large' as const }
    store.setTranslatePrefs(english)
    const saved = JSON.parse(readFileSync(join(directory, 'settings.json'), 'utf8'))
    // What an older app reads of translate is still Arabic.
    expect(saved).not.toHaveProperty('translate')
    expect(saved).toMatchObject({ translateInto: 'en', translateEn: withoutLanguage(english) })
    const reloaded = new SettingsStore(directory)
    reloaded.load()
    expect(reloaded.translatePrefs()).toEqual(english)
    expect(reloaded.translatePrefs('ar')).toEqual(DEFAULT_TRANSLATE_PREFS)

    store.setTranslatePrefs({ ...store.translatePrefs('ar'), style: 'saudi', notes: 'خفف الشتائم' })
    expect(store.translatePrefs('en')).toEqual(english)
    expect(store.translatePrefs('ar')).toEqual({ ...DEFAULT_TRANSLATE_PREFS, style: 'saudi', notes: 'خفف الشتائم' })
    // What Arabic has is kept as ever, and says nothing of a language.
    expect(JSON.parse(readFileSync(join(directory, 'settings.json'), 'utf8'))).toMatchObject({ translate: { style: 'saudi', font: 'baloo', size: 'medium', notes: 'خفف الشتائم' }, translateEn: withoutLanguage(english) })
    expect(readFileSync(join(directory, 'settings.json'), 'utf8')).not.toMatch(/language|translateInto/)
    // A style and a font that only Arabic has are still there after a time in English, and after a restart.
    store.setTranslatePrefs({ ...store.translatePrefs('ar'), font: 'readex' })
    store.setTranslatePrefs(store.translatePrefs('en'))
    const again = new SettingsStore(directory)
    again.load()
    expect([again.translatePrefs().language, again.translatePrefs('ar')]).toEqual(['en', { ...DEFAULT_TRANSLATE_PREFS, style: 'saudi', font: 'readex', notes: 'خفف الشتائم' }])

    writeFileSync(join(directory, 'settings.json'), JSON.stringify({ translate: { style: 'saudi', notes: '', font: 'vazirmatn', size: 'large' } }))
    const old = new SettingsStore(directory)
    old.load()
    expect(old.translatePrefs()).toEqual({ ...DEFAULT_TRANSLATE_PREFS, style: 'saudi', font: 'vazirmatn', size: 'large' })
  })

  it('brings both languages of a backup together without touching the other', () => {
    const en = defaultTranslatePrefs('en')
    const base: AppSettings = { gpuAcceleration: false, autoLookupOnline: true, autoUpdate: true }
    const own: AppSettings = { ...base, translate: { ...DEFAULT_TRANSLATE_PREFS, style: 'saudi' }, translateEn: { ...en, font: 'plex' } }
    const theirs: AppSettings = { ...base, translate: { ...DEFAULT_TRANSLATE_PREFS, notes: 'من النسخة' }, translateEn: { ...en, style: 'drama', notes: 'From the copy' } }
    const next = joinSettings(own, theirs, { ids: new Map(), here: new Map(), isFresh: false, names: [] })
    expect(next.translate).toMatchObject({ style: 'saudi', notes: 'من النسخة' })
    expect(next.translateEn).toMatchObject({ style: 'drama', notes: 'From the copy', font: 'plex' })
  })
})

describe('a chapter in both languages', () => {
  it('keeps its file under its language id, in the same folder, and never mixes', async () => {
    const directory = folder(), translator = translatorOf(directory)
    const sourceUrl = 'https://site.test/work/1'
    const ar = { language: 'ar' as const, sourceUrl, pageCount: 2 }
    const en = { language: 'en' as const, sourceUrl, pageCount: 2 }
    await translator.save(ar, doc('مرحبا'))
    await translator.save(en, doc('Hello'))
    expect(comicFileName(ar, '')).toBe(`${createHash('sha256').update(JSON.stringify(['ar', sourceUrl, 2, ''])).digest('hex').slice(0, 40)}.json`)
    expect(comicFileName(en, '')).not.toBe(comicFileName(ar, ''))
    expect(readdirSync(directory).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).sort()).toEqual([comicFileName(ar, ''), comicFileName(en, '')].sort())
    expect((await translator.load(ar))?.pages[1][0].text).toBe('مرحبا')
    expect((await translator.load(en))?.pages[1][0].text).toBe('Hello')
    // Mended lines too.
    const mend = (text: string) => [{ page: 1, over: [], lines: [{ box: [0.1, 0.1, 0.4, 0.2] as [number, number, number, number], text, by: 'hand' as const }] }]
    await translator.saveMends(ar, mend('مصلح'))
    await translator.saveMends(en, mend('Fixed'))
    expect((await translator.mends(ar)).kept[0].lines[0].text).toBe('مصلح')
    expect((await translator.mends(en)).kept[0].lines[0].text).toBe('Fixed')
    await translator.forget(en, 'Work')
    expect(await translator.load(en)).toBeNull()
    expect((await translator.load(ar))?.pages[1][0].text).toBe('مرحبا')
  })

  it('keeps a sample for each language, sample.json and sample.en.json', async () => {
    const directory = folder(), translator = translatorOf(directory)
    const sample = (text: string) => ({ jpeg: new Uint8Array([1, 2]), lines: [line(text)] })
    await translator.saveSample(sample('عينة'), 'ar')
    await translator.saveSample(sample('Sample'), 'en')
    expect(readdirSync(directory).sort()).toEqual(['sample.en.json', 'sample.json'])
    expect((await translator.loadSample('ar'))?.lines[0].text).toBe('عينة')
    expect((await translator.loadSample('en'))?.lines[0].text).toBe('Sample')
  })

  it('accepts no request without a language it knows', async () => {
    const directory = folder(), translator = translatorOf(directory)
    const request: TranslateRequest = { translator: 'claude', language: 'ar', sourceUrl: 'https://site.test/1', work: 'W', title: 'T', tiles: [tile], context: [] }
    expect(validateRequest(request).language).toBe('ar')
    expect(() => validateRequest({ ...request, language: undefined })).toThrow('Not a language.')
    expect(() => validateRequest({ ...request, language: 'fr' })).toThrow('Not a language.')
    await expect(translator.translate({ ...request, language: undefined })).rejects.toThrow('Not a language.')
    expect(() => validateKey({ sourceUrl: 'https://site.test/1', pageCount: 2 })).toThrow('Not a language.')
    expect(() => validateMend({ sourceUrl: 'https://site.test/1', work: 'W', title: 'T', piece: tile, box: [0, 0, 1, 1], lines: ['x'], bad: 0, before: [], after: [], tried: [] })).toThrow('Not a language.')
    await expect(translator.save({ sourceUrl: 'https://site.test/1', pageCount: 2 }, doc('x'))).rejects.toThrow('Not a language.')
    expect(() => readNovelRequest({ translator: 'claude', work: 'W', chapter: 'c', title: 'T', paragraphs: ['One.'], before: [] })).toThrow('Not a language.')
    expect(() => readNovelRequest({ translator: 'claude', language: 'fr', work: 'W', chapter: 'c', title: 'T', paragraphs: ['One.'], before: [] })).toThrow('Not a language.')
  })
})

describe('the book of names in both languages', () => {
  it('keeps Arabic in names/ and English in names/en, each with its own key', async () => {
    const directory = folder()
    const names = new WorkNames(directory)
    const gulf = { name: 'Tokio', written: 'توكيو' }
    const english = { name: 'Tokio', written: 'Tokyo' }
    await names.add('Road', 'c1', [gulf], { language: 'ar' })
    await names.add('Road', 'c1', [english], { language: 'en' })
    expect(await names.of('Road', 'ar')).toEqual([gulf])
    expect(await names.of('Road', 'en')).toEqual([english])
    const [arFile] = readdirSync(directory).filter((name) => name.endsWith('.json'))
    const [enFile] = readdirSync(join(directory, 'en')).filter((name) => name.endsWith('.json'))
    expect(arFile).toBe(enFile)
    const ar = JSON.parse(readFileSync(join(directory, arFile), 'utf8'))
    const en = JSON.parse(readFileSync(join(directory, 'en', enFile), 'utf8'))
    expect(ar.names).toEqual([{ name: 'Tokio', arabic: 'توكيو', from: 'c1' }])
    expect(en.names).toEqual([{ name: 'Tokio', english: 'Tokyo', from: 'c1' }])

    await names.set('Road', 'Tokio', 'Tokio', 'en')
    expect(await names.of('Road', 'ar')).toEqual([gulf])
    expect(await names.of('Road', 'en')).toEqual([{ name: 'Tokio', written: 'Tokio' }])
    expect(JSON.parse(readFileSync(join(directory, arFile), 'utf8')).names[0].arabic).toBe('توكيو')
    expect(JSON.parse(readFileSync(join(directory, 'en', enFile), 'utf8')).names[0].english).toBe('Tokio')
  })

  it('shares one book through all titles of a story in each language, and carries both along', async () => {
    const directory = folder()
    const story = ['Road', 'The Road']
    const names = new WorkNames(directory, (work) => (story.includes(work) ? story : [work]))
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'Tokyo' }], { language: 'en' })
    expect(await names.of('The Road', 'en')).toEqual([{ name: 'Tokio', written: 'Tokyo' }])
    expect(await names.of('The Road', 'ar')).toEqual([])
    await names.set('The Road', 'Tokio', 'Tokio', 'en')
    expect(await names.of('Road', 'en')).toEqual([{ name: 'Tokio', written: 'Tokio' }])
    expect(await names.of('Road', 'ar')).toEqual([])

    const other = new WorkNames(folder())
    await other.add('Old', 'c1', [{ name: 'Tokio', written: 'توكيو' }])
    await other.add('Old', 'c1', [{ name: 'Tokio', written: 'Tokyo' }], { language: 'en' })
    await other.carry('Old', 'New')
    expect(await other.of('New', 'ar')).toEqual([{ name: 'Tokio', written: 'توكيو' }])
    expect(await other.of('New', 'en')).toEqual([{ name: 'Tokio', written: 'Tokyo' }])
  })

  it('gathers the titles of a story through Stories, each language with its own book', async () => {
    const stories = new Stories()
    const names = new WorkNames(folder(), (work) => stories.titlesOf(work))
    stories.note({ series: [
      { id: 'm', title: 'Road', aliases: ['The Road'], chapters: [] },
      { id: 'n', title: 'The Road', chapters: [] }
    ] as unknown as Library['series'] })
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'Tokyo' }], { language: 'en' })
    await names.add('The Road', 'n1', [{ name: 'Tokio', written: 'توكيو' }], { language: 'ar' })
    expect(await names.of('The Road', 'en')).toEqual([{ name: 'Tokio', written: 'Tokyo' }])
    expect(await names.of('Road', 'ar')).toEqual([{ name: 'Tokio', written: 'توكيو' }])
    await names.set('The Road', 'Tokio', 'Tokio', 'en')
    expect(await names.of('Road', 'en')).toEqual([{ name: 'Tokio', written: 'Tokio' }])
    expect(await names.of('Road', 'ar')).toEqual([{ name: 'Tokio', written: 'توكيو' }])
  })
})

describe('a novel in both languages', () => {
  it('keeps a file for each language, hashes beginning with its id, and copies both', async () => {
    const directory = folder(), names = new WorkNames(join(folder(), 'names')), novels = novelsOf(directory, names)
    const chapter = 'site:larkspur:https://a/1', other = 'site:larkspur:https://a/2'
    expect(novelFileName(chapter, 'ar')).toBe(`${createHash('sha256').update(JSON.stringify(['ar', chapter])).digest('hex').slice(0, 40)}.json`)
    expect(mark(chapter, 'en')).not.toBe(mark(chapter, 'ar'))
    await novels.save(chapter, novel('مرحبا'), 'ar')
    await novels.save(chapter, novel('Hello'), 'en')
    expect(readdirSync(directory).sort()).toEqual([novelFileName(chapter, 'ar'), novelFileName(chapter, 'en')].sort())
    expect((await novels.load(chapter, 'ar'))?.paragraphs[1]).toBe('مرحبا')
    expect((await novels.load(chapter, 'en'))?.paragraphs[1]).toBe('Hello')
    await novels.copy(chapter, other)
    expect((await novels.load(other, 'ar'))?.paragraphs[1]).toBe('مرحبا')
    expect((await novels.load(other, 'en'))?.paragraphs[1]).toBe('Hello')
    await novels.forget(chapter, 'Work', 'en')
    expect(await novels.load(chapter, 'en')).toBeNull()
    expect((await novels.load(chapter, 'ar'))?.paragraphs[1]).toBe('مرحبا')
  })
})

describe('the places of translations know the language', () => {
  it('writes language only when it is not Arabic, and each search goes by language', async () => {
    const directory = folder(), places = new TranslationPlaces(directory)
    const file = join(folder(), 'Work', 'Chapter 1.cbz')
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, 'chapter')
    const sourceUrl = 'manga://zip/x'
    const pathOf = (url: string): string | null => (url === sourceUrl ? file : null)
    const comics = places.forComics(pathOf)
    const arFile = `${'a'.repeat(40)}.json`, enFile = `${'b'.repeat(40)}.json`
    const ar = { language: 'ar' as const, sourceUrl, pageCount: 3 }, en = { language: 'en' as const, sourceUrl, pageCount: 3 }
    await comics.note(ar, arFile)
    expect(await comics.find(en)).toBeNull()
    expect(await comics.find(ar)).toBe(arFile)
    await comics.note(en, enFile)
    expect(await comics.find(ar)).toBe(arFile)
    expect(await comics.find(en)).toBe(enFile)
    const saved = JSON.parse(readFileSync(join(directory, 'places.json'), 'utf8'))
    const first = saved.comics.find((one: { file: string }) => one.file === arFile)
    const second = saved.comics.find((one: { file: string }) => one.file === enFile)
    expect(first).toMatchObject({ file: arFile }); expect(first).not.toHaveProperty('language')
    expect(second).toMatchObject({ file: enFile, language: 'en' })

    const novels = places.forNovels()
    const chapter = 'file:C:/Books/Road.txt#c1'
    const arNovel = `${'c'.repeat(40)}.json`, enNovel = `${'d'.repeat(40)}.json`
    await novels.note({ chapter, language: 'ar' }, arNovel)
    await novels.note({ chapter, language: 'en' }, enNovel)
    expect(await novels.find({ chapter, language: 'ar' })).toBe(arNovel)
    expect(await novels.find({ chapter, language: 'en' })).toBe(enNovel)
    const novelPlaces = JSON.parse(readFileSync(join(directory, 'places.json'), 'utf8')).novels
    expect(novelPlaces.find((one: { file: string }) => one.file === arNovel)).not.toHaveProperty('language')
    expect(novelPlaces.find((one: { file: string }) => one.file === enNovel)).toMatchObject({ language: 'en' })

    await places.notePages({ 'https://site.test/1': 7 }, 'ar')
    await places.notePages({ 'https://site.test/1': 9 }, 'en')
    expect(await places.pagesOf('https://site.test/1')).toBe(7)
    expect(await places.pagesOf('https://site.test/1', 'en')).toBe(9)
    const sites = JSON.parse(readFileSync(join(directory, 'places.json'), 'utf8')).sites
    expect(sites).toEqual({ 'https://site.test/1': 7, 'en|https://site.test/1': 9 })
  })

  it('notes both languages for a backup, also before anybody noted where they lie', async () => {
    const root = folder(), directory = join(root, 'translations')
    mkdirSync(directory, { recursive: true })
    const chapterFile = join(root, 'Berserk', 'Chapter 1.cbz')
    mkdirSync(join(chapterFile, '..'), { recursive: true })
    writeFileSync(chapterFile, 'chapter')
    const sourceUrl = chapterSourceUrl(root, 'Chapter 1.cbz', 'zip')
    const stamp = await stampOf(chapterFile)
    const translator = translatorOf(directory, new TranslationPlaces(directory).forComics((url) => (url === sourceUrl ? chapterFile : null)), async (url) => (url === sourceUrl ? stamp : ''))
    await translator.save({ language: 'ar', sourceUrl, pageCount: 2 }, doc('مرحبا'))
    await translator.save({ language: 'en', sourceUrl, pageCount: 2 }, doc('Hello'))
    const chapter = (number: number): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: 'Chapter 1.cbz', kind: 'zip', pageCount: 2, variants: [] })
    const library: Library = { ...emptyLibrary(), series: [{ id: 'b', title: 'Berserk', rootPath: join(root, 'Berserk'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1, chapters: [chapter(1)] }] }
    const places = new TranslationPlaces(directory)
    const noted = JSON.parse((await places.forBackup(library))!)
    expect(noted.comics).toHaveLength(2)
    expect(noted.comics.filter((one: { language?: string }) => one.language === 'en')).toHaveLength(1)
    expect(noted.comics.filter((one: { language?: string }) => one.language === undefined)).toHaveLength(1)
    expect(noted.comics.map((one: { file: string }) => one.file).sort()).toEqual([comicFileName({ language: 'ar', sourceUrl, pageCount: 2 }, stamp), comicFileName({ language: 'en', sourceUrl, pageCount: 2 }, stamp)].sort())
  })
})

describe('reading answers by the key of their language', () => {
  it('reads the words of a name and of a page from the key of the language', () => {
    expect(readNames([{ name: 'A', arabic: 'أ' }])).toEqual([{ name: 'A', written: 'أ' }])
    expect(readNames([{ name: 'A', english: 'Ah' }], undefined, 'en')).toEqual([{ name: 'A', written: 'Ah' }])
    expect(readNames([{ name: 'A', arabic: 'Ah' }], undefined, 'en')).toEqual([])
  })
})

describe('the page and the saved chapter of a language', () => {
  it('reads a page in its key, and keeps the letters of each language', () => {
    const tiles = [{ width: 100, height: 100 }]
    expect(readAnswer({ pages: [{ page: 1, items: [{ box: [0, 0, 50, 50], english: 'Hello' }] }] }, tiles, 'en')).toEqual([[{ box: [0, 0, 0.5, 0.5], text: 'Hello' }]])
    expect(readPage({ page: 1, items: [{ box: [0, 0, 50, 50], arabic: 'مرحبا' }], names: [] }, tiles, 'ar')?.lines[0].text).toBe('مرحبا')
    expect(readTranslation(doc('Hello'), 2, 'en')?.pages[1][0].text).toBe('Hello')
  })
})

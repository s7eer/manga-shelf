import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NovelTranslator } from '../src/main/novel/translate'
import { Translator } from '../src/main/translate'
import type { Engine, TextEngine } from '../src/main/translate-engine'
import { TranslationFiles } from '../src/main/translation-files'
import { TranslationPlaces } from '../src/main/translation-places'
import { WorkNames } from '../src/main/work-names'
import type { Addition, Fit, Work } from '../src/renderer/src/translation-files/compare'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import type { ChapterTranslation } from '../src/shared/translate'
import type { FileChapter, KeptKey, SaveTranslations, TranslationFile } from '../src/shared/translation-file'
import type { Chapter } from '../src/shared/types'

// The window's code, by names the type checker does not follow: it is checked with the window's own settings.
const [KEEP, STORE, MARKS, SAVE] = ['keep', '../translate/store', 'translated-marks', 'save'].map((name) => `../src/renderer/src/translation-files/${name}`)
const { isClash, keep, removeTranslation, weigh } = await import(KEEP) as {
  isClash(addition: Addition): boolean
  weigh(fits: readonly Fit[]): Promise<Addition[]>
  keep(file: TranslationFile, additions: readonly Addition[], replace: boolean, library: typeof noLibrary): Promise<{ added: Addition[]; busy: FileChapter[]; undo(): Promise<number> }>
  removeTranslation(work: Work, chapter: Chapter): Promise<(() => Promise<number>) | null>
}
const { translationStore } = await import(STORE) as { translationStore: { chapter(sourceUrl: string | undefined): Pick<ChapterState, 'doc' | 'working'> } }
interface ChapterState { doc: ChapterTranslation | null; working: boolean }
const { translatedMarks } = await import(MARKS) as { translatedMarks: { look(work: Work): Promise<unknown> } }
const { saveTranslations } = await import(SAVE) as { saveTranslations(work: Work, translated: readonly { chapter: Chapter; key: KeptKey }[], onStep?: (done: number) => boolean): Promise<string | null> }

const SITE = 'https://site.com/berserk/'
const url = (number: number): string => `${SITE}${number}/`
const line = (text: string) => ({ box: [0.3, 0.2, 0.7, 0.3], text }) as ChapterTranslation['pages'][string][number]
/** Pages 1 to `count` in these words. */
const doc = (words: string, count = 3): ChapterTranslation => ({ version: 1, pageCount: 3, pages: Object.fromEntries(Array.from({ length: count }, (_, at) => [at + 1, [line(`${words} ${at + 1}`)]])) })
const chapter = (number: number): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: url(number), pageCount: 3, variants: [] })
const work = { id: 'berserk', title: 'Berserk', rootPath: SITE, web: { sourceId: 'inkwell', url: SITE }, chapters: [1, 2, 3].map(chapter) } as unknown as Work
const inFile = (number: number, translation: ChapterTranslation): FileChapter => ({ kind: 'pages', number, name: `Chapter ${number}`, shapes: [], translation })
const file = (chapters: FileChapter[], names: TranslationFile['names'] = []): TranslationFile => ({ language: 'ar', title: 'Berserk', also: [], names, chapters })
const fits = (from: TranslationFile) => from.chapters.map((entry) => ({
  chapter: entry, targets: [{ key: { kind: 'pages', language: 'ar', sourceUrl: url(entry.number!), pageCount: 3 } as KeptKey, work, chapter: chapter(entry.number!), variant: null }]
}))
const noLibrary = { setChapterMeta: () => {} }

let directory: string
let pages: Translator
let names: WorkNames
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'manga-keep-'))
  names = new WorkNames(join(directory, 'names'))
  const engine = { state: async () => 'signed-out', stopAll: () => {} } as unknown as Engine & TextEngine
  const common = { names, engines: { claude: engine, chatgpt: engine }, choice: { get: () => null, set: () => {} } }
  pages = new Translator({ ...common, directory, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
  const novels = new NovelTranslator({ ...common, directory: join(directory, 'novels'), notes: () => '' })
  const files = new TranslationFiles({ pages, novels, names, places: new TranslationPlaces(directory), isThere: async () => true })
  vi.stubGlobal('window', {
    mangaShelf: {
      loadMends: (key: unknown, title?: string) => pages.mends(key, title), saveMends: (key: unknown, mends: unknown, title?: string) => pages.saveMends(key, mends, title),
      loadTranslation: (key: unknown, title?: string) => pages.load(key, title), loadNovelTranslation: (id: string) => novels.load(id), getWorkNames: (title: string) => names.of(title),
      keptTranslations: (keys: unknown) => files.kept(keys), keepTranslations: (wish: Parameters<typeof files.keep>[0]) => files.keep(wish), removeTranslations: (keys: unknown, title: unknown, others: unknown) => files.remove(keys, title, others)
    }
  })
})
afterEach(() => { vi.unstubAllGlobals(); rmSync(directory, { recursive: true, force: true }) })

const here = async (number: number): Promise<string[] | null> => {
  const found = await pages.load({ language: 'ar', sourceUrl: url(number), pageCount: 3 })
  return found && Object.values(found.pages).map(([first]) => first.text)
}
/** The person translates, or goes on translating. */
const own = (number: number, words: string, count = 3) => pages.save({ language: 'ar', sourceUrl: url(number), pageCount: 3 }, doc(words, count))

describe('Undo', () => {
  it('leaves a chapter alone that was translated since', async () => {
    const from = file([inFile(1, doc('friend')), inFile(2, doc('friend'))])
    const { undo } = await keep(from, await weigh(fits(from)), false, noLibrary)
    await own(1, 'mine')
    expect(await undo()).toBe(1)
    expect([await here(1), await here(2)]).toEqual([['mine 1', 'mine 2', 'mine 3'], null])
  })
  it('of a removal leaves a chapter alone that was translated since', async () => {
    await own(1, 'old')
    const undo = await removeTranslation(work, chapter(1))
    await own(1, 'new')
    expect(await undo!()).toBe(1)
    expect(await here(1)).toEqual(['new 1', 'new 2', 'new 3'])
  })
  it('brings back what was there, one\'s own and nothing', async () => {
    await own(1, 'mine')
    const from = file([inFile(1, doc('friend')), inFile(2, doc('friend'))])
    const { undo } = await keep(from, await weigh(fits(from)), true, noLibrary)
    expect([await here(1), await here(2)]).toEqual([['friend 1', 'friend 2', 'friend 3'], ['friend 1', 'friend 2', 'friend 3']])
    expect(await undo()).toBe(0)
    expect([await here(1), await here(2)]).toEqual([['mine 1', 'mine 2', 'mine 3'], null])
  })
})

describe('A translation of one\'s own', () => {
  it('is only replaced where somebody was asked about it, however long the question stood', async () => {
    await own(1, 'mine')
    await own(2, 'mine', 1)
    const from = file([inFile(1, doc('friend')), inFile(2, { ...doc('mine', 1), pages: { ...doc('mine', 1).pages, 3: [line('friend 3')] } }), inFile(3, doc('friend'))])
    const additions = await weigh(fits(from))
    expect(additions.map(isClash)).toEqual([true, false, false])
    // Chapter 2 goes on being translated, and chapter 3 is.
    await own(2, 'mine')
    await own(3, 'mine')
    const { added } = await keep(from, additions, true, noLibrary)
    expect([await here(1), await here(2), await here(3)]).toEqual([['friend 1', 'friend 2', 'friend 3'], ['mine 1', 'mine 2', 'mine 3'], ['mine 1', 'mine 2', 'mine 3']])
    expect(added.map(({ chapter: { number } }) => number)).toEqual([1])
  })
  it('is left alone while it is being made', async () => {
    await own(1, 'mine', 1)
    const working = vi.spyOn(translationStore, 'chapter').mockImplementation((sourceUrl) => ({ doc: null, working: sourceUrl === url(1) }))
    const from = file([inFile(1, doc('friend')), inFile(2, doc('friend'))])
    const additions = await weigh(fits(from))
    expect(additions.some(isClash)).toBe(false)
    const { added, busy, undo } = await keep(from, additions, false, noLibrary)
    expect([added.map(({ chapter: { number } }) => number), busy.map(({ number }) => number), await here(1)]).toEqual([[2], [1], ['mine 1']])
    working.mockImplementation((sourceUrl) => ({ doc: null, working: sourceUrl === url(2) }))
    expect(await undo()).toBe(1)
    working.mockRestore()
  })
})

it('takes the first of two translations a file has for the same chapter', async () => {
  const from = file([inFile(1, doc('first')), inFile(1, doc('second'))])
  const { added, undo } = await keep(from, await weigh(fits(from)), false, noLibrary)
  expect([added.length, await here(1)]).toEqual([1, ['first 1', 'first 2', 'first 3']])
  expect([await undo(), await here(1)]).toEqual([0, null])
})

it('does not come back from a reading that began before it was taken out', async () => {
  await own(1, 'mine')
  const store = translationStore as unknown as { open(reader: { sourceUrl: string; pageCount: number }, work: string): Promise<void>; chapter(sourceUrl: string): Pick<ChapterState, 'doc'> }
  // Whoever opens the chapter has its translation from the disk by then, and waits for its mended lines.
  const { mangaShelf } = (globalThis as unknown as { window: { mangaShelf: Record<string, (...of: unknown[]) => Promise<unknown>> } }).window, asked = vi.fn()
  let come = (): void => {}
  const waits = new Promise<void>((done) => { come = done })
  vi.stubGlobal('window', { mangaShelf: { ...mangaShelf, loadTranslationSample: async () => new Uint8Array(1), loadMends: async (...of: unknown[]) => {
    asked()
    if (asked.mock.calls.length === 1) await waits
    return mangaShelf.loadMends(...of)
  } } })
  const opening = store.open({ sourceUrl: url(1), pageCount: 3 }, 'Berserk')
  await vi.waitFor(() => expect(asked).toHaveBeenCalled())
  await removeTranslation(work, chapter(1))
  come()
  await opening
  expect([await here(1), store.chapter(url(1)).doc]).toEqual([null, null])
})

it('leaves the names other chapters have when one is taken out, so the next chapter is written like them', async () => {
  const names1 = [{ name: 'Guts', written: 'غاتس' }, { name: 'Casca', written: 'كاسكا' }]
  const from = file([inFile(1, doc('غاتس وكاسكا')), inFile(2, doc('غاتس'))], names1)
  await keep(from, await weigh(fits(from)), false, noLibrary)
  await translatedMarks.look(work)
  const undo = await removeTranslation(work, chapter(1))
  expect((await names.of('Berserk')).map(({ name }) => name)).toEqual(['Guts'])
  await undo!()
  expect((await names.of('Berserk')).map(({ name }) => name)).toEqual(['Guts', 'Casca'])
  await translatedMarks.look(work)
  await removeTranslation(work, chapter(2))
  await translatedMarks.look(work)
  await removeTranslation(work, chapter(1))
  expect(await names.of('Berserk')).toEqual([])
})

it('saves many chapters without asking their site, and nothing when nobody waits for it any more', async () => {
  const saved: SaveTranslations[] = []
  Object.assign((globalThis as unknown as { window: { mangaShelf: object } }).window.mangaShelf, {
    pagesHere: async (_site: string, address: string) => (address === url(1) ? ['https://pictures.com/1.png', 'https://pictures.com/2.png', 'https://pictures.com/3.png'] : null),
    pictureSizes: async (addresses: string[]) => addresses.map((_, at) => (at === 1 ? { width: 700, height: 1000, stated: true } : { width: 700, height: 1000 })),
    saveTranslationFile: async (wish: SaveTranslations) => { saved.push(wish); return 'x' }
  })
  const translated = work.chapters.map((one) => ({ chapter: one, key: { kind: 'pages', language: 'ar', sourceUrl: one.file, pageCount: 3 } as KeptKey }))
  expect(await saveTranslations(work, translated, (done) => done < 2)).toBeNull()
  expect(saved).toEqual([])
  expect(await saveTranslations(work, translated, () => true)).toBe('x')
  // What only the site says of a picture may be the size of the first one.
  expect(saved[0].chapters.map(({ shapes }) => shapes)).toEqual([[0.7, 0, 0.7], [], []])
  expect(saved[0].language).toBe('ar')
  const english = work.chapters.map((one) => ({ chapter: one, key: { kind: 'pages', language: 'en', sourceUrl: one.file, pageCount: 3 } as KeptKey }))
  expect(await saveTranslations(work, english)).toBe('x')
  expect(saved[1].language).toBe('en')
})

it('leaves what was mended here where it is, and gives it back with a translation that was taken out', async () => {
  const key = { language: 'ar' as const, sourceUrl: url(1), pageCount: 3 }, one = work.chapters[0], shown = async (): Promise<string> => (await pages.loadMended(key))!.pages[1][0].text
  await own(1, 'عندي')
  await pages.saveMends(key, [{ page: 1, over: [], lines: [{ ...doc('عندي').pages[1][0], text: 'أصلحتها', by: 'hand' }] }])
  // A file that says what is shown here has nothing new.
  expect((await weigh(fits(file([inFile(1, (await pages.loadMended(key))!)]))))[0].targets[0].standing).toBe('same')
  const other = file([inFile(1, doc('عنده'))])
  await keep(other, await weigh(fits(other)), true, noLibrary)
  expect(await here(1)).toContain('عنده 1')
  expect(await shown()).toBe('أصلحتها')
  const back = await removeTranslation(work, one)
  expect((await pages.mends(key)).kept).toEqual([])
  await back!()
  expect(await here(1)).toContain('عنده 1')
  expect(await shown()).toBe('أصلحتها')
  await removeTranslation(work, one)
  expect(translationStore.chapter(url(1)).doc).toBeNull()
})

it('shows a chapter that is open with the names as they were corrected here', async () => {
  await names.add('Berserk', 'x', [{ name: 'Guts', written: 'غاتس' }])
  await names.set('Berserk', 'Guts', 'غتس')
  const from = file([inFile(1, doc('وصل غاتس'))])
  await keep(from, await weigh(fits(from)), false, noLibrary)
  expect(translationStore.chapter(url(1)).doc?.pages[1][0].text).toBe('وصل غتس 1')
  // It is kept as it came: the names book is asked each time.
  expect(await here(1)).toContain('وصل غاتس 1')
})

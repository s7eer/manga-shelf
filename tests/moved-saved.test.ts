/** A work goes to another site: what is saved of it on this computer goes along, and no file of it is touched. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { moveSaved, readSavedMove } from '../src/main/moved-saved'
import { NovelTranslator } from '../src/main/novel/translate'
import { SiteTexts } from '../src/main/novel/site-texts'
import { NOTE, SavedChapters } from '../src/main/saved-chapters'
import { SourceService } from '../src/main/sources/service'
import { Translator } from '../src/main/translate'
import { WorkNames } from '../src/main/work-names'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import type { SavedMove } from '../src/shared/sources'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const folder = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-moved-')); dirs.push(dir); return dir }

const OLD = { sourceId: 'hazelwood' as const, url: 'https://old.test/work/a' }
const NEW = { sourceId: 'custom:new.test' as const, url: 'https://new.test/series/a' }
const from = (number: number): string => `${OLD.url}/${number}`
const to = (number: number): string => `${NEW.url}/ch-${number}`
const pagesOf = (number: number): string[] => [1, 2, 3].map((page) => `https://img.old.test/${number}/${page}.jpg`)

function shelf() {
  const dir = folder()
  const saved = new SavedChapters(dir)
  const save = (number: number): string => {
    const at = join(dir, 'root', 'Work', `Chapter ${number}`)
    mkdirSync(at, { recursive: true })
    for (const page of [1, 2, 3]) writeFileSync(join(at, `00${page}.jpg`), Buffer.from([0xff, 0xd8, 0xff, number]))
    writeFileSync(join(at, NOTE), JSON.stringify({ version: 1, sourceId: OLD.sourceId, workUrl: OLD.url, workTitle: 'Work', chapterUrl: from(number), chapterTitle: `Chapter ${number}`, pages: pagesOf(number) }))
    saved.add({ sourceId: OLD.sourceId, workUrl: OLD.url, chapterUrl: from(number), folder: at })
    return at
  }
  const directory = join(dir, 'translations')
  const engine = { state: async () => 'ready' as const, ask: async () => { throw new Error('nobody is asked') }, askText: async () => { throw new Error('nobody is asked') }, stopAll: () => {} }
  const engines = { claude: engine, chatgpt: engine } as never
  const choice = { get: () => null, set: () => {} }
  const names = new WorkNames(join(directory, 'names'))
  const parts = {
    saved, texts: new SiteTexts(join(dir, 'novel-texts')),
    pages: new Translator({ directory, names, engines, choice, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } }),
    novels: new NovelTranslator({ directory: join(directory, 'novels'), names, engines, choice, notes: () => '' })
  }
  return { dir, saved, save, parts, files: () => (readdirSync(join(dir, 'root'), { recursive: true }) as string[]).map((name) => { const file = join(dir, 'root', name); const stat = statSync(file); return `${name} ${stat.size} ${stat.mtimeMs}` }).sort() }
}
const move = (chapters: [string, string][], more: Partial<SavedMove> = {}): SavedMove => ({ from: OLD, to: NEW, chapters, ...more })

describe('saved chapters of a work that went to another site', () => {
  it('open under their new address, page for page, with nobody asked', async () => {
    const at = shelf()
    at.save(1); at.save(2)
    const before = at.files()
    expect(await moveSaved(move([[from(1), to(1)], [from(2), to(2)]]), at.parts)).toEqual([[to(1), from(1)], [to(2), from(2)]])
    // Also after the next start.
    for (const saved of [at.saved, new SavedChapters(at.dir)]) {
      expect((await saved.list(NEW.url)).map((entry) => entry.chapterUrl)).toEqual([to(1), to(2)])
      expect(await saved.list(OLD.url)).toEqual([])
      const service = new SourceService({ connectors: [], saved })
      expect(await service.chapterPages(NEW.sourceId, to(2))).toEqual({ ok: true, value: { chapterUrl: to(2), images: pagesOf(2) } })
      expect((await saved.picture(pagesOf(2)[0]))?.bytes[3]).toBe(2)
      expect(await saved.pages(from(2))).toBeNull()
    }
    expect(at.files()).toEqual(before)
  })
  it('that the other site does not have belong to the work all the same', async () => {
    const at = shelf()
    at.save(5)
    expect(await moveSaved(move([[from(5), from(5)]]), at.parts)).toEqual([[from(5), from(5)]])
    expect((await at.saved.list(NEW.url)).map((entry) => [entry.sourceId, entry.chapterUrl])).toEqual([[NEW.sourceId, from(5)]])
    expect(await at.saved.pages(from(5))).toHaveLength(3)
  })
  it('never take the place of one that was saved from the other site', async () => {
    const at = shelf()
    const [first, second] = [at.save(1), at.save(2)]
    at.saved.add({ sourceId: NEW.sourceId, workUrl: NEW.url, chapterUrl: to(1), folder: second })
    // Folder 2 is the other site's chapter 1 now.
    expect(await moveSaved(move([[from(1), to(1)]]), at.parts)).toEqual([[from(1), from(1)]])
    expect(at.saved.get(to(1))?.folder).toBe(second)
    expect(at.saved.get(from(1))).toMatchObject({ folder: first, workUrl: NEW.url })
  })
  it('are still the same ones where a second copy of a folder turns up', async () => {
    const at = shelf()
    const first = at.save(1)
    await moveSaved(move([[from(1), to(1)]]), at.parts)
    const copy = join(at.dir, 'root', 'Work', 'Chapter 1 (2)')
    cpSync(first, copy, { recursive: true })
    // The note in it still has the former address: it does not bring the work back from there.
    expect((await at.saved.learn(copy))?.folder).toBe(first)
    expect(await at.saved.list(OLD.url)).toEqual([])
  })
  it('go back the way they came', async () => {
    const at = shelf()
    at.save(1); at.save(5)
    const [before] = [await at.saved.list(OLD.url)]
    const back = await moveSaved(move([[from(1), to(1)], [from(5), from(5)]]), at.parts)
    await moveSaved({ from: NEW, to: OLD, chapters: back }, at.parts)
    expect(await at.saved.list(OLD.url)).toEqual(before)
    expect(await at.saved.pages(from(1))).toHaveLength(3)
    expect(await at.saved.list(NEW.url)).toEqual([])
  })
  it('bring their translation along', async () => {
    const at = shelf()
    at.save(1); at.save(2)
    const doc = { version: 1 as const, pageCount: 3, pages: { 1: [{ box: [0.1, 0.1, 0.4, 0.2] as [number, number, number, number], text: 'مرحبا' }] } }
    await at.parts.pages.save({ language: 'ar' as const, sourceUrl: from(1), pageCount: 3 }, doc)
    await moveSaved(move([[from(1), to(1)], [from(2), to(2)], [from(3), to(3)]]), at.parts)
    expect(await at.parts.pages.load({ language: 'ar' as const, sourceUrl: to(1), pageCount: 3 })).toEqual(doc)
    expect(await at.parts.pages.load({ language: 'ar' as const, sourceUrl: from(1), pageCount: 3 })).toEqual(doc)
    expect(await at.parts.pages.load({ language: 'ar' as const, sourceUrl: to(2), pageCount: 3 })).toBeNull()
  })
  it('carry both languages along, and do not replace what the other work has of its own', async () => {
    const at = shelf()
    at.save(1); at.save(2)
    const doc = (text: string) => ({ version: 1 as const, pageCount: 3, pages: { 1: [{ box: [0.1, 0.1, 0.4, 0.2] as [number, number, number, number], text }] } })
    const [arOne, enOne, arTwo, enTwo] = [doc('مرحبا'), doc('Hello'), doc('أهلا'), doc('Already here')]
    await at.parts.pages.save({ language: 'ar' as const, sourceUrl: from(1), pageCount: 3 }, arOne)
    await at.parts.pages.save({ language: 'en' as const, sourceUrl: from(1), pageCount: 3 }, enOne)
    await at.parts.pages.save({ language: 'ar' as const, sourceUrl: from(2), pageCount: 3 }, arTwo)
    // The work there has its own English for chapter 2 already.
    await at.parts.pages.save({ language: 'en' as const, sourceUrl: to(2), pageCount: 3 }, enTwo)
    await moveSaved(move([[from(1), to(1)], [from(2), to(2)]]), at.parts)
    expect(await at.parts.pages.load({ language: 'ar' as const, sourceUrl: to(1), pageCount: 3 })).toEqual(arOne)
    expect(await at.parts.pages.load({ language: 'en' as const, sourceUrl: to(1), pageCount: 3 })).toEqual(enOne)
    expect(await at.parts.pages.load({ language: 'ar' as const, sourceUrl: to(2), pageCount: 3 })).toEqual(arTwo)
    expect(await at.parts.pages.load({ language: 'en' as const, sourceUrl: to(2), pageCount: 3 })).toEqual(enTwo)
    expect(await at.parts.pages.load({ language: 'en' as const, sourceUrl: from(2), pageCount: 3 })).toBeNull()
  })
})

describe('chapters of a novel', () => {
  const text = { title: 'T', blocks: [{ k: 'p' as const, t: 'Hello.' }], lang: null, dir: 'ltr' as const }
  it('that are saved keep their text, and every chapter its Arabic', async () => {
    const at = shelf()
    await at.parts.texts.pin(from(1), text)
    at.saved.add({ sourceId: OLD.sourceId, workUrl: OLD.url, chapterUrl: from(1), folder: null })
    const arabic = { version: 1 as const, count: 1, paragraphs: { 1: 'مرحبا.' }, marks: { 1: 'abc' }, names: {} }
    await at.parts.novels.save(`site:hazelwood:${from(2)}`, arabic)
    await at.parts.novels.save(`site:custom:new.test:${to(3)}`, arabic)
    await at.parts.novels.save(`site:hazelwood:${from(3)}`, { ...arabic, paragraphs: { 1: 'أهلا.' } })
    // Saved here, and not on the other site: it is read under its old address, as a chapter of the new one.
    await at.parts.novels.save(`site:hazelwood:${from(4)}`, arabic)
    await moveSaved(move([[from(4), from(4)]], { novel: true }), at.parts)
    expect(await at.parts.novels.load(`site:custom:new.test:${from(4)}`)).toEqual(arabic)
    expect(await moveSaved(move([1, 2, 3].map((number) => [from(number), to(number)]), { novel: true }), at.parts)).toEqual([[to(1), from(1)]])
    expect(await at.parts.texts.isSaved(to(1))).toBe(true)
    expect(await at.parts.texts.get(to(1))).toEqual(text)
    expect(await at.parts.novels.load(`site:custom:new.test:${to(2)}`)).toEqual(arabic)
    // What was translated there already stays.
    expect((await at.parts.novels.load(`site:custom:new.test:${to(3)}`))?.paragraphs).toEqual(arabic.paragraphs)
  })
  it('carry the Arabic and the English of a novel along to the joined work', async () => {
    const at = shelf()
    const ar = { version: 1 as const, count: 1, paragraphs: { 1: 'مرحبا.' }, marks: { 1: 'abc' }, names: {} }
    const en = { version: 1 as const, count: 1, paragraphs: { 1: 'Hello.' }, marks: { 1: 'abc' }, names: {} }
    const kept = { version: 1 as const, count: 1, paragraphs: { 1: 'Already here.' }, marks: { 1: 'abc' }, names: {} }
    await at.parts.novels.save(`site:hazelwood:${from(1)}`, ar, 'ar')
    await at.parts.novels.save(`site:hazelwood:${from(1)}`, en, 'en')
    await at.parts.novels.save(`site:custom:new.test:${to(2)}`, kept, 'en')
    await moveSaved(move([[from(1), to(1)], [from(2), to(2)]], { novel: true }), at.parts)
    expect(await at.parts.novels.load(`site:custom:new.test:${to(1)}`, 'ar')).toEqual(ar)
    expect(await at.parts.novels.load(`site:custom:new.test:${to(1)}`, 'en')).toEqual(en)
    expect(await at.parts.novels.load(`site:custom:new.test:${to(2)}`, 'en')).toEqual(kept)
  })
  it('that was saved on both sites keeps the text it had on each', async () => {
    const at = shelf()
    const here = { title: 'Here', blocks: [{ k: 'p' as const, t: 'Hello from here.' }], lang: null, dir: 'ltr' as const }
    const there = { title: 'There', blocks: [{ k: 'p' as const, t: 'Hello from there.' }], lang: null, dir: 'ltr' as const }
    await at.parts.texts.pin(from(1), here)
    at.saved.add({ sourceId: OLD.sourceId, workUrl: OLD.url, chapterUrl: from(1), folder: null })
    await at.parts.texts.pin(to(1), there)
    at.saved.add({ sourceId: NEW.sourceId, workUrl: NEW.url, chapterUrl: to(1), folder: null })
    await moveSaved(move([[from(1), to(1)]], { novel: true }), at.parts)
    // The chapter saved from the other site keeps its own text, under its own address.
    expect(await at.parts.texts.get(to(1))).toEqual(there)
    expect(await at.parts.texts.get(from(1))).toEqual(here)
    expect(await at.parts.texts.isSaved(to(1))).toBe(true)
    expect(await at.parts.texts.isSaved(from(1))).toBe(true)
  })
})

describe('the library has the last word', () => {
  it('on which chapter a folder is: an older copy of it was put back, or the app was closed in between', async () => {
    const at = shelf()
    const first = at.save(1)
    at.save(2)
    await moveSaved(move([[from(1), to(1)], [from(2), to(2)]]), at.parts)
    // The library as it was before the move.
    at.saved.agree([{ ...OLD, chapters: [{ file: from(1), folder: first }, { file: from(2) }] }])
    expect((await at.saved.list(OLD.url)).map((entry) => entry.chapterUrl).sort()).toEqual([from(1), from(2)])
    expect(await at.saved.pages(from(1))).toHaveLength(3)
    expect(await at.saved.pages(from(2))).toHaveLength(3)
    // It says the same now: nothing is written.
    const file = join(at.dir, 'saved-chapters.json')
    const written = readFileSync(file, 'utf8')
    rmSync(file)
    at.saved.agree([{ ...OLD, chapters: [{ file: from(1), folder: first }, { file: from(2) }] }, { ...NEW, url: 'https://new.test/other', chapters: [] }])
    expect(() => statSync(file)).toThrow()
    expect(written).toContain(from(1))
  })
  it('and vouches for a folder whose former address an older version did not keep', async () => {
    const at = shelf()
    const [first, second] = [at.save(1), at.save(2)]
    await moveSaved(move([[from(1), to(1)], [from(2), to(2)]]), at.parts)
    const file = join(at.dir, 'saved-chapters.json')
    const without = JSON.parse(readFileSync(file, 'utf8'))
    for (const entry of without.chapters) delete entry.noted
    writeFileSync(file, JSON.stringify(without))
    const later = new SavedChapters(at.dir)
    expect(await later.pages(to(1))).toBeNull()
    later.agree([{ ...NEW, chapters: [{ file: to(1), folder: first }, { file: to(3), folder: second }] }])
    expect(await later.pages(to(1))).toEqual(pagesOf(1))
    // From now on it is known again without the library. The other folder is the chapter that the library calls it.
    expect(await new SavedChapters(at.dir).pages(to(1))).toEqual(pagesOf(1))
    expect(await later.pages(to(2))).toBeNull()
    expect(await later.pages(to(3))).toEqual(pagesOf(2))
  })
  it('and names a folder whose note still speaks of the former site, where the list of saved chapters is lost', async () => {
    const at = shelf()
    const [first, second] = [at.save(1), at.save(2)]
    await moveSaved(move([[from(1), to(1)], [from(2), to(2)]]), at.parts)
    // Another PC: the same library and the same folders.
    const other = new SavedChapters(folder())
    other.agree([{ ...NEW, chapters: [{ file: to(1), folder: first }] }])
    expect(await other.learn(first)).toMatchObject({ sourceId: NEW.sourceId, workUrl: NEW.url, chapterUrl: to(1), folder: first })
    expect(await other.pages(to(1))).toEqual(pagesOf(1))
    // The library says nothing of this one: its note does.
    expect(await other.learn(second)).toMatchObject({ workUrl: OLD.url, chapterUrl: from(2) })
  })
  it('and leaves alone what belongs to works it does not have', async () => {
    const at = shelf()
    at.save(1)
    at.saved.agree([{ ...NEW, chapters: [{ file: to(1) }] }])
    expect(await at.saved.list(OLD.url)).toHaveLength(1)
  })
})

describe('what the window asks for', () => {
  it('is checked', () => {
    const fine = move([[from(1), to(1)]])
    expect(readSavedMove(fine)).toEqual(fine)
    expect(readSavedMove({ ...fine, novel: true })?.novel).toBe(true)
    expect(readSavedMove({ ...fine, chapters: [[from(1), 'file:///c:/x'], [from(1)], 'x', [from(2), to(2)]] })?.chapters).toEqual([[from(2), to(2)]])
    for (const wrong of [null, {}, { ...fine, to: { sourceId: 'No Site', url: NEW.url } }, { ...fine, from: { sourceId: 'hazelwood', url: 'C:\\x' } }, { ...fine, chapters: null }]) expect(readSavedMove(wrong)).toBeNull()
  })
})

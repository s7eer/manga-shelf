import { mkdirSync, mkdtempSync, promises as fsp, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Translator, comicFileName, validateMend } from '../src/main/translate'
import type { Engine } from '../src/main/translate-engine'
import { chatgptMessage, chatgptPrompt, claudeMessage, claudePrompt, type Question } from '../src/main/translate-prompt'
import type { KnownPlaces } from '../src/main/translation-places'
import type { Mend, MendRequest } from '../src/shared/mends'
import type { ChapterTranslation, TranslateReply, TranslationKey } from '../src/shared/translate'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })

const KEY = { language: 'ar' as const, sourceUrl: 'https://site.com/paper-moon/7/', pageCount: 2 }
const doc: ChapterTranslation = { version: 1, pageCount: 2, pages: { 1: [{ box: [0.1, 0.1, 0.4, 0.2], text: 'مرحبا يا توكيو' }], 2: [] } }
const mend = (text: string): Mend => ({ page: 1, over: [[0.1, 0.1, 0.4, 0.2]], lines: [{ box: [0.1, 0.1, 0.4, 0.2], text, by: 'hand', tried: ['مرحبا يا توكيو'] }] })
const request: MendRequest = {
  language: 'ar', sourceUrl: KEY.sourceUrl, work: 'Paper Moon', title: 'Paper Moon, Chapter 7', piece: { width: 400, height: 200, jpeg: new Uint8Array([1]) },
  box: [0.25, 0.5, 0.75, 1], lines: ['قبله', 'سيئ', 'بعده'], bad: 1, before: ['الصفحة السابقة'], after: ['الصفحة التالية'], tried: ['محاولة أولى', 'سيئ']
}

function translator(answer?: (question: Question, signal: AbortSignal) => Promise<TranslateReply>, more: { places?: KnownPlaces<TranslationKey>; earlier?: (url: string) => string[]; directory?: string } = {}) {
  const directory = more.directory ?? mkdtempSync(join(tmpdir(), 'manga-mends-'))
  if (!more.directory) folders.push(directory)
  const asked: Question[] = []
  const engine: Engine = { state: async () => 'ready', stopAll: () => {}, ask: async (question, _ms, signal) => { asked.push(question); return answer?.(question, signal) ?? { ok: true, tiles: [[]], names: [] } } }
  return { asked, directory, it: new Translator({ directory, engines: { claude: engine, chatgpt: engine }, choice: { get: () => 'claude', set: () => {} }, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} }, ...more }) }
}

describe('mended lines on the disk', () => {
  it('lie beside the translation, which stays as it came, and outlive a new one', async () => {
    const { it: one, directory } = translator()
    await one.save(KEY, doc)
    await one.saveMends(KEY, [mend('أهلا يا توكيو')])
    expect(await one.load(KEY)).toEqual(doc)
    expect((await one.loadMended(KEY))!.pages[1]).toEqual([{ box: [0.1, 0.1, 0.4, 0.2], text: 'أهلا يا توكيو', mended: true }])
    await one.forget(KEY, 'Paper Moon')
    expect(await one.loadMended(KEY)).toBeNull()
    await one.save(KEY, { ...doc, pages: { ...doc.pages, 1: [{ box: [0.11, 0.1, 0.4, 0.21], text: 'ترجمة جديدة' }] } })
    expect((await one.loadMended(KEY))!.pages[1].map(({ text }) => text)).toEqual(['أهلا يا توكيو'])
    expect(readdirSync(join(directory, 'mends'))).toContain(comicFileName(KEY, ''))
    await one.saveMends(KEY, [])
    expect(readdirSync(join(directory, 'mends'))).toEqual([])
  })
  it('are not written over when another program held their file while it was read', async () => {
    const { it: one, directory } = translator(), file = join(directory, 'mends', comicFileName(KEY, ''))
    // What cannot be opened as a file stands in for one that is held.
    mkdirSync(file, { recursive: true })
    writeFileSync(join(file, 'inside'), 'x')
    expect((await one.mends(KEY)).kept).toEqual([])
    await one.saveMends(KEY, [mend('أهلا')])
    expect((await one.mends(KEY)).kept).toHaveLength(1)
    expect(readdirSync(join(directory, 'mends')).some((name) => name.includes('.corrupt-'))).toBe(true)
  })
  it('come from their copy when the file is broken', async () => {
    const { it: one, directory } = translator(), file = join(directory, 'mends', comicFileName(KEY, ''))
    await one.saveMends(KEY, [mend('أهلا')])
    await one.saveMends(KEY, [mend('أهلا'), { ...mend('أخرى'), page: 2 }])
    writeFileSync(file, '{"version":1,"mends":[{"pa')
    expect((await one.mends(KEY)).kept.length).toBeGreaterThan(0)
  })
  it('show a name as it is corrected, and keep what was written', async () => {
    const { it: one } = translator(async () => ({ ok: true, tiles: [[{ box: [0, 0, 1, 1], text: 'توكيو' }]], names: [{ name: 'Tokio', written: 'توكيو' }] }))
    await one.mend(request)
    await one.saveMends(KEY, [mend('أهلا يا توكيو')])
    // The names book of a translator stands beside its translations.
    const { WorkNames } = await import('../src/main/work-names')
    await new WorkNames(join(folders.at(-1)!, 'names')).set('Paper Moon', 'Tokio', 'طوكيو')
    const { kept, shown } = await one.mends(KEY, 'Paper Moon')
    expect(kept[0].lines[0].text).toBe('أهلا يا توكيو')
    expect(shown[0].lines[0].text).toBe('أهلا يا طوكيو')
  })
  it('go along when the file, its folder or its site has another place', async () => {
    const first = translator()
    await first.it.save(KEY, doc)
    await first.it.saveMends(KEY, [mend('أهلا')])
    const there = { language: 'ar' as const, sourceUrl: 'https://new-site.com/paper-moon/7/', pageCount: 2 }
    const text = async (one: Translator, key: TranslationKey): Promise<string | undefined> => (await one.loadMended(key))?.pages[1][0].text
    expect(await text(translator(undefined, { directory: first.directory, earlier: () => [KEY.sourceUrl] }).it, there)).toBe('أهلا')
    await first.it.copy(KEY, { ...KEY, sourceUrl: 'https://third.com/7/' })
    expect(await text(first.it, { ...KEY, sourceUrl: 'https://third.com/7/' })).toBe('أهلا')
    const places = { find: async () => comicFileName(KEY, ''), note: async () => {} }
    expect(await text(translator(undefined, { directory: first.directory, places }).it, { ...KEY, sourceUrl: 'https://moved.com/7/' })).toBe('أهلا')
    expect(await first.it.loadMended(KEY)).toBeNull()
  })
  it('stay with their translation while they cannot be moved', async () => {
    const first = translator()
    await first.it.save(KEY, doc)
    await first.it.saveMends(KEY, [mend('أهلا')])
    const moved = { ...KEY, sourceUrl: 'https://moved.com/7/' }, places = { find: async () => comicFileName(KEY, ''), note: async () => {} }
    const there = translator(undefined, { directory: first.directory, places }).it
    const busy = Object.assign(new Error('held'), { code: 'EBUSY' }), readFile = fsp.readFile, isMends = (path: unknown): boolean => /[\\/]mends[\\/]/.test(String(path))
    const read = vi.spyOn(fsp, 'readFile').mockImplementation(((path: string, ...rest: never[]) => isMends(path) ? Promise.reject(busy) : readFile(path, ...rest)) as typeof fsp.readFile)
    const told = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await there.load(moved))?.pages[1]).toHaveLength(doc.pages[1].length)
    } finally { read.mockRestore(); told.mockRestore() }
    expect((await first.it.loadMended(KEY))?.pages[1][0].text).toBe('أهلا')
    expect((await there.loadMended(moved))?.pages[1][0].text).toBe('أهلا')
    expect(await first.it.loadMended(KEY)).toBeNull()
  })
  it('go along out of their copy when their own file is broken', async () => {
    const first = translator(), moved = { ...KEY, sourceUrl: 'https://moved.com/7/' }
    await first.it.save(KEY, doc)
    await first.it.saveMends(KEY, [mend('أهلا')])
    await first.it.saveMends(KEY, [mend('أهلا'), { ...mend('أخرى'), page: 2 }])
    writeFileSync(join(first.directory, 'mends', comicFileName(KEY, '')), '{"version":1,"mends":[{"pa')
    const places = { find: async () => comicFileName(KEY, ''), note: async () => {} }
    const told = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await translator(undefined, { directory: first.directory, places }).it.loadMended(moved))?.pages[1][0].text).toBe('أهلا')
    } finally { told.mockRestore() }
  })
})

describe('one bubble anew', () => {
  it('is one question with the piece, the lines round it and what was tried', async () => {
    const { it: one, asked } = translator(async () => ({ ok: true, tiles: [[{ box: [0.25, 0.5, 0.75, 1], text: 'جيد' }]], names: [] }))
    expect(await one.mend(request)).toMatchObject({ ok: true, tiles: [[{ text: 'جيد' }]] })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ tiles: [{ width: 400, height: 200 }], context: ['الصفحة السابقة'], mend: { bad: 1, after: ['الصفحة التالية'], tried: ['محاولة أولى', 'سيئ'] } })
    const last = JSON.parse(claudeMessage(asked[0])).message.content.at(-1).text as string
    expect(last).toContain('[100,100,300,200]')
    expect(last).toContain('>>> سيئ')
    for (const words of ['محاولة أولى', 'الصفحة السابقة', 'الصفحة التالية', 'قبله']) expect(last).toContain(words)
    expect(chatgptMessage(asked[0])).toContain('[250,500,750,1000]')
    expect(claudePrompt(asked[0])).toContain('found the line of this bubble bad')
    expect(chatgptPrompt(asked[0])).toContain('0-1000 scale')
    expect(claudePrompt({ ...asked[0], notes: 'قل وش' })).toContain('own wishes')
    expect(claudePrompt({ ...asked[0], mend: undefined })).toContain('everything in a bubble')
  })
  it('takes no second one at a time, and Stop for a chapter does not end it', async () => {
    let end = (): void => {}
    const { it: one } = translator((_question, signal) => new Promise((resolve) => { end = () => resolve(signal.aborted ? { ok: false, reason: 'cancelled', message: '' } : { ok: true, tiles: [[]], names: [] }) }))
    const first = one.mend(request)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await one.mend(request)).toMatchObject({ ok: false, reason: 'failed' })
    one.cancel()
    end()
    expect(await first).toMatchObject({ ok: true })
  })
  it('says what is wrong with a request that makes no sense', () => {
    expect(() => validateMend(null)).toThrow()
    expect(() => validateMend({ ...request, bad: 7 })).toThrow()
    expect(() => validateMend({ ...request, box: [0, 0, 2, 1] })).toThrow()
    expect(() => validateMend({ ...request, piece: { ...request.piece, width: 9999 } })).toThrow()
    expect(validateMend(request).lines).toEqual(request.lines)
  })
})

/** The book of names: one for a work that is read as manga and as novel, and a corrected name is corrected everywhere. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Stories } from '../src/main/stories'
import { Translator } from '../src/main/translate'
import { WorkNames } from '../src/main/work-names'
import { respell, respelled, speller } from '../src/shared/respell'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import type { ChapterTranslation, TranslatedLine } from '../src/shared/translate'
import type { Series } from '../src/shared/types'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })
const folder = (): string => { const made = mkdtempSync(join(tmpdir(), 'manga-names-')); folders.push(made); return made }

describe('names that were corrected, in a text', () => {
  it('are all corrected at once: none is corrected into the next one', () => {
    // Two names changed places, and one is a part of another.
    const spell = speller([{ from: 'سالم', to: 'كريم' }, { from: 'كريم', to: 'سالم' }, { from: 'سالم الحر', to: 'سالم الحكيم' }])
    expect(spell('قال سالم لكريم: أين سالم الحر؟')).toBe('قال كريم لسالم: أين سالم الحكيم؟')
    expect(speller([])('قال سالم')).toBe('قال سالم')
    expect(speller([{ from: 'سالم', to: 'سالم' }, { from: 'س', to: 'ص' }])('س سالم')).toBe('س سالم')
  })
  it('keep what Arabic writes onto them', () => {
    const spell = speller([{ from: 'الدفتر', to: 'السجل' }, { from: 'سالم', to: 'سليم' }])
    expect(spell('همس سالم للدفتر، وللدفتر أذن، وبسالم وبالدفتر.')).toBe('همس سليم للسجل، وللسجل أذن، وبسليم وبالسجل.')
    expect(respell('المسالم وسالمة', 'سالم', 'سليم')).toBe('المسالم وسالمة')
  })
  it('stay as they are in a chapter where another name is written the same way', () => {
    const kept = { version: 1 as const, count: 1, paragraphs: { 1: 'نظر راي إلى راي.' }, names: { Ray: 'راي', Rei: 'راي' } }
    expect(respelled(kept, [{ name: 'Ray', arabic: 'راي' }, { name: 'Rei', arabic: 'ري' }])).toEqual(kept)
    // Where only the one is meant it is corrected, and where both are now written alike as well.
    expect(respelled({ ...kept, names: { Rei: 'راي' } }, [{ name: 'Ray', arabic: 'راي' }, { name: 'Rei', arabic: 'ري' }]).paragraphs[1]).toBe('نظر ري إلى ري.')
    expect(respelled(kept, [{ name: 'Ray', arabic: 'ري' }, { name: 'Rei', arabic: 'ري' }]).paragraphs[1]).toBe('نظر ري إلى ري.')
  })
})

describe('the book of a story', () => {
  const story = ['Jobless Road', 'Jobless Road: The Novel', 'طريق العاطل']
  const make = () => {
    const directory = folder()
    return { directory, names: new WorkNames(directory, (work) => (story.includes(work) ? [work, ...story.filter((title) => title !== work)] : [work])) }
  }
  it('is one for all its titles', async () => {
    const { names } = make()
    await names.add('Jobless Road: The Novel', 'n1', [{ name: 'Roxy', arabic: 'روكسي', gender: 'f' }, { name: 'Eris', arabic: 'إيريس' }])
    // Its manga brings a name that is known, and one that is not.
    await names.add('Jobless Road', 'm1', [{ name: 'ROXY', arabic: 'روكزي' }, { name: 'Ghislaine', arabic: 'غيلين' }])
    expect(await names.of('Jobless Road')).toEqual([{ name: 'Ghislaine', arabic: 'غيلين' }, { name: 'Roxy', arabic: 'روكسي', gender: 'f' }, { name: 'Eris', arabic: 'إيريس' }])
    expect((await names.of('طريق العاطل')).map((entry) => entry.name).sort()).toEqual(['Eris', 'Ghislaine', 'Roxy'])
    expect(await names.of('Another Road')).toEqual([])
  })
  it('is corrected from any of them', async () => {
    const { names } = make()
    await names.add('Jobless Road: The Novel', 'n1', [{ name: 'Eris', arabic: 'إيريس' }])
    await names.set('Jobless Road', 'eris', 'إيرس')
    for (const title of story) expect(await names.of(title)).toEqual([{ name: 'Eris', arabic: 'إيرس' }])
    await names.set('طريق العاطل', 'Eris', null)
    for (const title of story) expect(await names.of(title)).toEqual([])
    // A name that nobody had yet goes into the book of the title it was written for.
    await names.set('Jobless Road', 'Paul', 'بول')
    expect(await names.of('Jobless Road: The Novel')).toEqual([{ name: 'Paul', arabic: 'بول' }])
  })
  it('where two of its books differed, what a person wrote counts', async () => {
    const directory = folder()
    const apart = new WorkNames(directory)
    await apart.add('Jobless Road', 'm1', [{ name: 'Eris', arabic: 'ايريس' }])
    await apart.add('طريق العاطل', 'm1', [{ name: 'Eris', arabic: 'ايرس' }])
    await apart.set('طريق العاطل', 'Eris', 'إيريس')
    const together = new WorkNames(directory, () => ['Jobless Road', 'طريق العاطل'])
    expect(await together.of('Jobless Road')).toEqual([{ name: 'Eris', arabic: 'إيريس' }])
    expect(await together.spellings('Jobless Road')).toEqual([{ from: 'ايريس', to: 'إيريس' }, { from: 'ايرس', to: 'إيريس' }])
  })
  it('knows how a name was written before, for what was translated then', async () => {
    const names = new WorkNames(folder())
    await names.add('Road', 'c1', [{ name: 'Tokio', arabic: 'توكيو', gender: 'm' }, { name: 'Ray', arabic: 'راي' }, { name: 'Rei', arabic: 'راي' }])
    expect(await names.spellings('Road')).toEqual([])
    await names.set('Road', 'Tokio', 'طوكيو')
    await names.set('Road', 'Tokio', 'توكييو')
    expect(await names.spellings('Road')).toEqual([{ from: 'توكيو', to: 'توكييو', person: true }, { from: 'طوكيو', to: 'توكييو', person: true }])
    // The first way after all.
    await names.set('Road', 'Tokio', 'توكيو')
    expect(await names.spellings('Road')).toEqual([{ from: 'طوكيو', to: 'توكيو', person: true }, { from: 'توكييو', to: 'توكيو', person: true }])
    // Another name is written the way this one was: nobody can tell which of the two a line means.
    await names.set('Road', 'Rei', 'ري')
    expect((await names.spellings('Road')).map(({ from }) => from)).not.toContain('راي')
    await names.set('Road', 'Ray', 'ري')
    expect(await names.spellings('Road')).toContainEqual({ from: 'راي', to: 'ري' })
  })
  it('of an older version reads as before, and the older version reads this one', async () => {
    const directory = folder()
    const names = new WorkNames(directory)
    await names.add('Road', 'c1', [{ name: 'Tokio', arabic: 'توكيو' }])
    const file = join(directory, readdirSync(directory)[0])
    const old = JSON.parse(readFileSync(file, 'utf8'))
    expect(old).toEqual({ version: 1, work: 'Road', names: [{ name: 'Tokio', arabic: 'توكيو', from: 'c1' }] })
    await names.set('Road', 'Tokio', 'طوكيو')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, work: 'Road', names: [{ name: 'Tokio', arabic: 'طوكيو', from: 'you', was: ['توكيو'] }] })
    writeFileSync(file, JSON.stringify({ ...old, names: [{ ...old.names[0], was: 'x' }] }))
    expect(await names.spellings('Road')).toEqual([])
  })
})

describe('pages that were translated before', () => {
  const engine = { state: async () => 'ready' as const, ask: async () => { throw new Error('nobody is asked') }, askText: async () => { throw new Error('nobody is asked') }, stopAll: () => {} }
  const line = (text: string): TranslatedLine => ({ box: [0.1, 0.1, 0.4, 0.2], text })
  it('keep a word that only looks like a name', async () => {
    const directory = folder()
    const names = new WorkNames(join(directory, 'names'))
    const pages = new Translator({ directory, names, engines: { claude: engine, chatgpt: engine } as never, choice: { get: () => null, set: () => {} }, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
    const key = { sourceUrl: 'https://a.test/c/2', pageCount: 1 }
    await pages.save(key, { version: 1, pageCount: 1, pages: { 1: [{ box: [0, 0, 1, 1], text: 'هو قال إن رين جاء' }] } })
    // Hu is "he", too, and no page says which of them is meant. Rin is only a name.
    await names.add('Road', 'c', [{ name: 'Hu', arabic: 'هو' }, { name: 'Rin', arabic: 'رين' }])
    await names.set('Road', 'Hu', 'هوو')
    await names.set('Road', 'Rin', 'رِن')
    expect((await pages.load(key, 'Road'))?.pages[1][0].text).toBe('هو قال إن رِن جاء')
  })
  it('have a corrected name corrected, and nothing else of them changes', async () => {
    const directory = folder()
    const names = new WorkNames(join(directory, 'names'), (work) => (work === 'Road' ? ['Road', 'Road, the Novel'] : [work]))
    const pages = new Translator({ directory, names, engines: { claude: engine, chatgpt: engine } as never, choice: { get: () => null, set: () => {} }, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
    const key = { sourceUrl: 'https://site.test/1', pageCount: 2 }
    const doc: ChapterTranslation = { version: 1, pageCount: 2, pages: { 1: [line('أين توكيو؟'), line('هنا')], 2: [] } }
    await pages.save(key, doc)
    await names.add('Road', 'c1', [{ name: 'Tokio', arabic: 'توكيو' }])
    expect(await pages.load(key, 'Road')).toEqual(doc)
    // Corrected on the page of its novel: what a person wrote counts for the whole story.
    await names.set('Road, the Novel', 'Tokio', 'طوكيو')
    const expected = { ...doc, pages: { 1: [line('أين طوكيو؟'), line('هنا')], 2: [] } }
    expect(await pages.load(key, 'Road')).toEqual(expected)
    // Kept again with the names of today, it stays that way.
    await pages.save(key, expected)
    expect(await pages.load(key, 'Road')).toEqual(expected)
    await pages.save(key, doc)
    expect(await pages.load(key)).toEqual(doc)
    expect(await pages.load(key, 'Another Work')).toEqual(doc)
  })
})

describe('titles that are one story', () => {
  const series = (title: string, more: Partial<Series> = {}): Series => ({ id: title, title, rootPath: 'D:\\x', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters: [], addedAt: 1, ...more })
  const anilist = (title: string, more: object = {}) => ({ id: 1, title, romaji: 'Mushoku Road', native: null, english: null, synonyms: ['Road'], ...more }) as never
  const all = [
    series('Jobless Road', { anilist: anilist('Jobless Road') }),
    series('طريق العاطل', { aliases: ['jobless-road'] }),
    series('Jobless Road: The Novel', { anilist: anilist('x'), workKind: { kind: 'novel', from: 'site' } }),
    series('Silver Road', { aliases: ['Road'] }), series('Other')
  ]
  it('are found by any name they share, each with all the others', () => {
    const stories = new Stories()
    expect(stories.titlesOf('Jobless Road')).toEqual(['Jobless Road'])
    stories.note({ series: all })
    expect(new Set(stories.titlesOf('طريق العاطل'))).toEqual(new Set(['طريق العاطل', 'Jobless Road', 'Jobless Road: The Novel', 'Mushoku Road', 'x']))
    expect(stories.titlesOf('طريق العاطل')[0]).toBe('طريق العاطل')
    expect(stories.titlesOf('jobless road')[0]).toBe('jobless road')
    expect(stories.titlesOf('Silver Road')).toEqual(['Silver Road', 'Road'])
    expect(stories.titlesOf('Nobody')).toEqual(['Nobody'])
    stories.note({ series: [all[4]] })
    expect(stories.titlesOf('طريق العاطل')).toEqual(['طريق العاطل'])
  })
  it('a word that many works have in their address is no name', () => {
    const stories = new Stories()
    stories.note({ series: Array.from({ length: 8 }, (_, index) => series(`Work ${index}`, { aliases: ['details'] })) })
    expect(stories.titlesOf('Work 1')).toEqual(['Work 1', 'details'])
  })
})

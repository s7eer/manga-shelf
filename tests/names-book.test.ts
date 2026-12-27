/** The book of names: one for a work that is read as manga and as novel, and a corrected name is corrected everywhere. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Stories } from '../src/main/stories'
import { Translator } from '../src/main/translate'
import type { Question } from '../src/main/translate-prompt'
import { WorkNames } from '../src/main/work-names'
import { respell, respelled, says, speller, spellingsOf } from '../src/shared/respell'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import type { ChapterTranslation, KnownName, TranslatedLine, TranslateReply } from '../src/shared/translate'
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
  it('are corrected once, also where the old name is a part of the new one', () => {
    const spell = speller([{ from: 'رودي', to: 'رودي غراي' }, { from: 'الدفتر', to: 'الدفتر الأسود' }])
    expect(spell('قال رودي لرودي غراي: خذ الدفتر، ثم للدفتر الأسود.')).toBe('قال رودي غراي لرودي غراي: خذ الدفتر الأسود، ثم للدفتر الأسود.')
    expect(spell(spell('وصل رودي مع الدفتر.'))).toBe('وصل رودي غراي مع الدفتر الأسود.')
  })
  it('are found in a text as Arabic writes them', () => {
    const text = 'همس سالم للدفتر، وبرين.'
    expect(['سالم', 'الدفتر', 'رين', 'دفتر', 'سال', 'كريم'].map((name) => says(text, name))).toEqual([true, true, true, false, false, false])
  })
  it('in Arabic letters are corrected word by word: the first name alone is one, too', () => {
    const kept = { version: 1 as const, count: 2, paragraphs: { 1: 'نظر مارك دوفان إلى دوفان، ومارك لا يدري.', 2: 'عند الشفق رفع سيف الشفق.' }, names: { 'Marek Dovan': 'مارك دوفان', 'Blade of Dusk': 'سيف الشفق' } }
    const book = [{ name: 'Marek Dovan', written: 'ماريك دوفان' }, { name: 'Blade of Dusk', written: 'نصل الغسق' }]
    // What was translated is only the name as a whole.
    expect(respelled(kept, book).paragraphs).toEqual({ 1: 'نظر ماريك دوفان إلى دوفان، وماريك لا يدري.', 2: 'عند الشفق رفع نصل الغسق.' })
    // Somebody else is called Mark.
    expect(respelled({ ...kept, names: { ...kept.names, Mark: 'مارك' } }, [...book, { name: 'Mark', written: 'مارك' }]).paragraphs[1]).toBe('نظر ماريك دوفان إلى دوفان، ومارك لا يدري.')
  })
  it('are corrected although a longer name still has the old spelling, and not where it is somebody else', () => {
    const salem = { name: 'Salem', written: 'سليم', gender: 'm' as const, ways: ['سليم', 'سالم'] }
    expect(spellingsOf([salem, { name: 'Salem Vale', written: 'سالم فيل', ways: ['سالم فيل'] }])).toEqual([{ from: 'سالم', to: 'سليم', person: true }])
    expect(spellingsOf([salem, { name: 'Salim Vale', written: 'سالم فيل', ways: ['سالم فيل'] }])).toEqual([])
  })
  it('stay as they are in a chapter where another name is written the same way', () => {
    const kept = { version: 1 as const, count: 1, paragraphs: { 1: 'نظر راي إلى راي.' }, names: { Ray: 'راي', Rei: 'راي' } }
    expect(respelled(kept, [{ name: 'Ray', written: 'راي' }, { name: 'Rei', written: 'ري' }])).toEqual(kept)
    // Where only the one is meant it is corrected, and where both are now written alike as well.
    expect(respelled({ ...kept, names: { Rei: 'راي' } }, [{ name: 'Ray', written: 'راي' }, { name: 'Rei', written: 'ري' }]).paragraphs[1]).toBe('نظر ري إلى ري.')
    expect(respelled(kept, [{ name: 'Ray', written: 'ري' }, { name: 'Rei', written: 'ري' }]).paragraphs[1]).toBe('نظر ري إلى ري.')
  })
})

describe('the book of a story', () => {
  it('keeps the book to three thousand names across its titles', async () => {
    const names = new WorkNames(folder(), (work) => [work, work === 'A' ? 'B' : 'A'])
    await names.add('A', 'c1', Array.from({ length: 3000 }, (_, i) => ({ name: `A${i}`, written: `ا${i}` })))
    await names.add('B', 'c1', Array.from({ length: 3000 }, (_, i) => ({ name: `B${i}`, written: `ب${i}` })))
    await names.set('B', 'B2999', 'بي')
    const book = await names.of('A')
    expect(book).toHaveLength(3000)
    expect(book).toContainEqual({ name: 'B2999', written: 'بي' })
    expect(await names.withWays('A')).toHaveLength(3000)
    expect(await names.spellings('A')).toEqual([{ from: 'ب2999', to: 'بي' }])
  })
  const story = ['Jobless Road', 'Jobless Road: The Novel', 'طريق العاطل']
  const make = () => {
    const directory = folder()
    return { directory, names: new WorkNames(directory, (work) => (story.includes(work) ? [work, ...story.filter((title) => title !== work)] : [work])) }
  }
  it('is one for all its titles', async () => {
    const { names } = make()
    await names.add('Jobless Road: The Novel', 'n1', [{ name: 'Roxy', written: 'روكسي', gender: 'f' }, { name: 'Eris', written: 'إيريس' }])
    // Its manga brings a name that is known, and one that is not.
    await names.add('Jobless Road', 'm1', [{ name: 'ROXY', written: 'روكزي' }, { name: 'Ghislaine', written: 'غيلين' }])
    expect(await names.of('Jobless Road')).toEqual([{ name: 'Ghislaine', written: 'غيلين' }, { name: 'Roxy', written: 'روكسي', gender: 'f' }, { name: 'Eris', written: 'إيريس' }])
    expect((await names.of('طريق العاطل')).map((entry) => entry.name).sort()).toEqual(['Eris', 'Ghislaine', 'Roxy'])
    expect(await names.of('Another Road')).toEqual([])
  })
  it('is corrected from any of them', async () => {
    const { names } = make()
    await names.add('Jobless Road: The Novel', 'n1', [{ name: 'Eris', written: 'إيريس' }])
    await names.set('Jobless Road', 'eris', 'إيرس')
    for (const title of story) expect(await names.of(title)).toEqual([{ name: 'Eris', written: 'إيرس' }])
    await names.set('طريق العاطل', 'Eris', null)
    for (const title of story) expect(await names.of(title)).toEqual([])
    // A name that nobody had yet goes into the book of the title it was written for.
    await names.set('Jobless Road', 'Paul', 'بول')
    expect(await names.of('Jobless Road: The Novel')).toEqual([{ name: 'Paul', written: 'بول' }])
  })
  it('where two of its books differed, what a person wrote counts', async () => {
    const directory = folder()
    const apart = new WorkNames(directory)
    await apart.add('Jobless Road', 'm1', [{ name: 'Eris', written: 'ايريس' }])
    await apart.add('طريق العاطل', 'm1', [{ name: 'Eris', written: 'ايرس' }])
    await apart.set('طريق العاطل', 'Eris', 'إيريس')
    const together = new WorkNames(directory, () => ['Jobless Road', 'طريق العاطل'])
    expect(await together.of('Jobless Road')).toEqual([{ name: 'Eris', written: 'إيريس' }])
    expect(await together.spellings('Jobless Road')).toEqual([{ from: 'ايريس', to: 'إيريس' }, { from: 'ايرس', to: 'إيريس' }])
  })
  it('knows how a name was written before, for what was translated then', async () => {
    const names = new WorkNames(folder())
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'توكيو', gender: 'm' }, { name: 'Ray', written: 'راي' }, { name: 'Rei', written: 'راي' }])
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
  it('knows a name again that was written with Persian letters before: the chapters are read with Arabic ones', async () => {
    const directory = folder(), names = new WorkNames(directory)
    await names.set('Road', 'Kirito', 'كيريتو')
    const [file] = readdirSync(directory).map((name) => join(directory, name)), old = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify({ ...old, names: [{ ...old.names[0], was: ['کیریدو'] }] }))
    expect((await new WorkNames(directory).speller('Road'))('قال كيريدو')).toBe('قال كيريتو')
  })
  it('of an older version reads as before, and the older version reads this one', async () => {
    const directory = folder()
    const names = new WorkNames(directory)
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'توكيو' }])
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
    const key = { language: 'ar' as const, sourceUrl: 'https://a.test/c/2', pageCount: 1 }
    await pages.save(key, { version: 1, pageCount: 1, pages: { 1: [{ box: [0, 0, 1, 1], text: 'هو قال إن رين جاء' }] } })
    // Hu is "he", too, and no page says which of them is meant. Rin is only a name.
    await names.add('Road', 'c', [{ name: 'Hu', written: 'هو' }, { name: 'Rin', written: 'رين' }])
    await names.set('Road', 'Hu', 'هوو')
    await names.set('Road', 'Rin', 'رِن')
    expect((await pages.load(key, 'Road'))?.pages[1][0].text).toBe('هو قال إن رِن جاء')
  })
  it('have a corrected name corrected, and nothing else of them changes', async () => {
    const directory = folder()
    const names = new WorkNames(join(directory, 'names'), (work) => (work === 'Road' ? ['Road', 'Road, the Novel'] : [work]))
    const pages = new Translator({ directory, names, engines: { claude: engine, chatgpt: engine } as never, choice: { get: () => null, set: () => {} }, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
    const key = { language: 'ar' as const, sourceUrl: 'https://site.test/1', pageCount: 2 }
    const doc: ChapterTranslation = { version: 1, pageCount: 2, pages: { 1: [line('أين توكيو؟'), line('هنا')], 2: [] } }
    await pages.save(key, doc)
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'توكيو' }])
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

/** A translator of pages whose program answers with these, one after the other. An answer that is a function waits until it is done. */
type Answer = { lines: string[]; names?: KnownName[]; wait?: Promise<unknown> }
function pagesWith(answers: Answer[]) {
  const directory = folder()
  const names = new WorkNames(join(directory, 'names'))
  const asked: Question[] = []
  const engine = {
    state: async () => 'ready' as const, stopAll: () => {},
    ask: async (question: Question): Promise<TranslateReply> => {
      const { lines, names: said = [], wait } = answers[asked.push(question) - 1]
      await wait
      return { ok: true, tiles: [lines.map((text) => ({ box: [0.1, 0.1, 0.4, 0.2], text }))], names: said }
    }
  }
  const pages = new Translator({ directory, names, engines: { claude: engine, chatgpt: engine }, choice: { get: () => 'claude', set: () => {} }, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
  const translate = async (chapter = 1, context: string[] = []): Promise<string[]> => {
    const reply = await pages.translate({ translator: 'claude', language: 'ar', sourceUrl: `https://a.test/${chapter}`, work: 'Road', title: 'Road', tiles: [{ width: 10, height: 10, jpeg: new Uint8Array([1]) }], context })
    return reply.ok ? reply.tiles[0].map(({ text }) => text) : [reply.message]
  }
  /** What a chapter of one page says that was kept like this. */
  const opened = async (...lines: string[]): Promise<string[]> => {
    const key = { language: 'ar' as const, sourceUrl: 'https://a.test/old', pageCount: 1 }
    await pages.save(key, { version: 1, pageCount: 1, pages: { 1: lines.map((text): TranslatedLine => ({ box: [0.1, 0.1, 0.4, 0.2], text })) } })
    return (await pages.load(key, 'Road'))!.pages[1].map(({ text }) => text)
  }
  return { directory, names, asked, translate, opened }
}

describe('a name that an answer writes otherwise', () => {
  it('does not take the rain for a name after a correction by hand', async () => {
    const { names, translate, asked, opened } = pagesWith([
      { lines: ['وقفت رين تحت مطر غزير.'], names: [] },
      { lines: ['نظر مطر من النافذة.'], names: [] },
      { lines: ['أين مطر؟'], names: [{ name: 'Rain', written: 'مطر', gender: 'f' }] }
    ])
    await names.add('Road', 'c1', [{ name: 'Rain', written: 'مطر', gender: 'f' }])
    await names.set('Road', 'Rain', 'رين')
    expect(await translate()).toEqual(['وقفت رين تحت مطر غزير.'])
    expect(await translate(2, ['مطر غزير.'])).toEqual(['نظر مطر من النافذة.'])
    expect(asked[1].context).toEqual(['مطر غزير.'])
    expect(await translate(3)).toEqual(['أين رين؟'])
    expect(await opened('مطر غزير.')).toEqual(['مطر غزير.'])
  })
  it('leaves the sky alone even when it sounds like a name', async () => {
    const { names, translate, opened } = pagesWith([{ lines: ['سماء صافية.'], names: [{ name: 'Sama', written: 'سماء', gender: 'f' }] }])
    await names.add('Road', 'c1', [{ name: 'Sama', written: 'ساما' }])
    expect(await translate()).toEqual(['سماء صافية.'])
    expect(await opened('سماء صافية.')).toEqual(['سماء صافية.'])
  })
  it('uses the hand correction of a word that sounds like a name only in the answer it came with', async () => {
    const sama = { name: 'Sama', written: 'سماء' }
    const { names, translate, opened } = pagesWith([{ lines: ['جاءت سماء.'], names: [sama] }])
    await names.add('Road', 'c1', [sama])
    await names.set('Road', 'Sama', 'ساما')
    expect(await translate()).toEqual(['جاءت ساما.'])
    expect(await opened('سماء صافية.')).toEqual(['سماء صافية.'])
  })
  it('is written as in the book before anybody sees it, and so it is where it stood already', async () => {
    const { names, translate, opened } = pagesWith([{ lines: ['أين طوكيو؟', 'قل لطوكيو'], names: [{ name: 'TOKIO', written: 'طوكيو' }, { name: 'Azuma', written: 'أزوما' }] }])
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'توكيو' }])
    expect(await translate()).toEqual(['أين توكيو؟', 'قل لتوكيو'])
    expect(await names.of('Road')).toEqual([{ name: 'Tokio', written: 'توكيو' }, { name: 'Azuma', written: 'أزوما' }])
    expect(await opened('طوكيو وأزوما')).toEqual(['توكيو وأزوما'])
  })
  it('has the spelling of the answer that came first, when two are out at the same time', async () => {
    let first = (): void => {}
    const { translate, names } = pagesWith([
      { lines: ['هذه كورا.'], names: [{ name: 'Cora', written: 'كورا' }], wait: new Promise<void>((done) => { first = done }) },
      { lines: ['قورا هنا.'], names: [{ name: 'Cora', written: 'قورا' }] }
    ])
    const late = translate()
    expect(await translate()).toEqual(['قورا هنا.'])
    first()
    expect(await late).toEqual(['هذه قورا.'])
    expect(await names.of('Road')).toEqual([{ name: 'Cora', written: 'قورا' }])
  })
  it('is written as the person wants it, whatever the answer says and whenever it comes', async () => {
    let answer = (): void => {}
    const { names, asked, translate } = pagesWith([
      { lines: ['جاء توكيو، وطوكييو أيضا.'], names: [{ name: 'Tokio', written: 'طوكييو' }], wait: new Promise<void>((done) => { answer = done }) },
      // Told how it is written, it does as it likes, and does not even say so.
      { lines: ['ذهب توكيو.'] }
    ])
    await names.add('Road', 'c1', [{ name: 'Tokio', written: 'توكيو' }])
    const early = translate()
    await names.set('Road', 'Tokio', 'طوكيو')
    answer()
    expect(await early).toEqual(['جاء طوكيو، وطوكيو أيضا.'])
    expect(await translate(2, ['قال توكيو شيئا.'])).toEqual(['ذهب طوكيو.'])
    expect(asked[1]).toMatchObject({ names: [{ name: 'Tokio', written: 'طوكيو' }], context: ['قال طوكيو شيئا.'] })
  })
  it('does not undo what the person corrected in another name', async () => {
    const { names, translate, opened } = pagesWith([{ lines: ['قالت ميرا: أنا هنا.'], names: [{ name: 'Meera', written: 'ميرا' }] }])
    await names.add('Road', 'c1', [{ name: 'Mira', written: 'ميرا' }, { name: 'Meera', written: 'ميرة' }])
    await names.set('Road', 'Mira', 'مايرا')
    // Mira is told as "مايرا" by now, so this is Meera. In what was translated before it was Mira.
    expect(await translate()).toEqual(['قالت ميرة: أنا هنا.'])
    expect(await opened('قالت ميرا: أنا هنا.')).toEqual(['قالت مايرا: أنا هنا.'])
  })
  it('is left alone where nobody can tell what is meant', async () => {
    const book: KnownName[] = [{ name: 'Mira', written: 'ميرا', gender: 'f' }, { name: 'Meera', written: 'ميرة', gender: 'f' }, { name: 'Hu', written: 'هوو', gender: 'm' }, { name: 'Ledger', written: 'السجل' }, { name: 'Captain', written: 'قائد', gender: 'm' }]
    const said = ['قالت ميرا إنه هو من أخذ دفترا، والقائدة تعرف.']
    const { names, translate } = pagesWith([{ lines: said, names: [{ name: 'Meera', written: 'ميرا', gender: 'f' }, { name: 'Hu', written: 'هو', gender: 'm' }, { name: 'Ledger', written: 'دفترا' }, { name: 'Captain', written: 'القائدة', gender: 'f' }] }])
    await names.add('Road', 'c1', book)
    expect(await translate()).toEqual(said)
    expect((await names.of('Road')).map(({ written }) => written)).toEqual(book.map(({ written }) => written))
  })
  it('as the person never would is corrected all the same', async () => {
    const { names, translate } = pagesWith([{ lines: ['أين دفتر الموتى؟', 'هذا دفتر.'], names: [{ name: 'The Ledger', written: 'دفتر الموتى' }] }])
    await names.set('Road', 'Ledger', 'السجل')
    expect(await translate()).toEqual(['أين السجل؟', 'هذا دفتر.'])
  })
  it('in other words is corrected in that answer, and not in pages that may mean the words', async () => {
    const { names, translate, opened } = pagesWith([{ lines: ['استل سيف الشفق!', 'أين مطر؟', 'سل الجماعة.'], names: [{ name: 'Blade of Dusk', written: 'سيف الشفق' }, { name: 'Rain', written: 'مطر', gender: 'f' }, { name: 'The Order', written: 'الجماعة' }] }])
    await names.add('Road', 'c1', [{ name: 'Blade of Dusk', written: 'نصل الغسق' }, { name: 'Rain', written: 'رين', gender: 'f' }, { name: 'The Order', written: 'الرابطة' }])
    expect(await translate()).toEqual(['استل نصل الغسق!', 'أين رين؟', 'سل الرابطة.'])
    expect(await opened('مطر غزير تحت سيف الشفق.', 'أين الجماعة؟')).toEqual(['مطر غزير تحت سيف الشفق.', 'أين الجماعة؟'])
  })
  it('has the words of the names it belongs to', async () => {
    const { names, asked, translate } = pagesWith([
      { lines: ['مارك!', 'السيد دوفين؟', 'الجنرال كين.'], names: [{ name: 'Marek', written: 'مارك', gender: 'm' }, { name: 'Mr. Dovan', written: 'السيد دوفين', gender: 'm' }, { name: 'General Kane', written: 'الجنرال كين', gender: 'm' }] },
      { lines: ['نعم.'] }
    ])
    await names.add('Road', 'c1', [{ name: 'Marek Dovan', written: 'ماريك دوفان', gender: 'm' }, { name: 'General Marek', written: 'جنرال ماريك', gender: 'm' }])
    // With "the" or without it, both is right.
    expect(await translate()).toEqual(['ماريك!', 'السيد دوفان؟', 'الجنرال كين.'])
    await translate()
    expect(new Set(asked[1].names.map(({ written }) => written))).toEqual(new Set(['ماريك دوفان', 'جنرال ماريك', 'ماريك', 'السيد دوفان', 'الجنرال كين']))
  })
})

describe('a name that the person corrects', () => {
  const others = [{ name: 'Marek Dovan', written: 'ماريك دوفان' }, { name: 'Marek', written: 'ماريك' }, { name: 'Old Marek', written: 'ماريك العجوز' }, { name: 'Marek Stone', written: 'ماريك ستون' }]
  it('is corrected in longer names, too, and in what was translated with them', async () => {
    const { names, opened } = pagesWith([])
    await names.add('Road', 'c1', others)
    await names.set('Road', 'Marek Stone', 'ماريك ستوون')
    await names.set('Road', 'Marek', 'ماراك')
    // What they wrote themselves still had the old spelling of this word. A name that has another order in Arabic is left alone.
    expect((await names.of('Road')).map(({ written }) => written)).toEqual(['ماراك دوفان', 'ماراك', 'ماريك العجوز', 'ماراك ستوون'])
    expect(await opened('ماريك دوفان يعرف ماريك ستون.', 'يا ماريك!')).toEqual(['ماراك دوفان يعرف ماراك ستوون.', 'يا ماراك!'])
  })
  it('in a longer name is corrected in the shorter ones, but not where they wrote it in a way of its own', async () => {
    const { names } = pagesWith([])
    const written = async (): Promise<string[]> => (await names.of('Road')).map(({ written }) => written)
    await names.set('Road', 'Marek Stone', 'مَرك ستون')
    await names.set('Road', 'Marek', 'مارِك')
    await names.add('Road', 'c1', others)
    expect(await written()).toEqual(['مارِك', 'مَرك ستون', 'مارِك دوفان', 'ماريك العجوز'])
    await names.set('Road', 'Marek Dovan', 'ماراك دوفان')
    expect(await written()).toEqual(['ماراك', 'مَرك ستون', 'ماراك دوفان', 'ماريك العجوز'])
  })
})

describe('the names that go along with pages', () => {
  it('are those the person wrote, the main characters, who was in the lines just before, and who was met last', async () => {
    const names = new WorkNames(folder())
    const called = (index: number): KnownName => ({ name: `Name${index}`, written: `اسم${index}` })
    // Ten names a chapter, for forty chapters. Name13 comes back again and again.
    for (let chapter = 0; chapter < 40; chapter++) await names.add('Road', `c${chapter}`, Array.from({ length: 10 }, (_, index) => called(chapter * 10 + index)), { text: 'قال اسم13 شيئا.' })
    await names.set('Road', 'Name77', 'سبعة')
    const sent = (await names.forPages('Road', ['ثم جاء اسم123.', 'وقال لاسم99 لا.'])).map(({ name }) => name)
    expect(sent).toHaveLength(150)
    expect(sent.slice(0, 2)).toEqual(['Name77', 'Name13'])
    expect(sent).toEqual(expect.arrayContaining(['Name123', 'Name99', 'Name0', 'Name399', 'Name310']))
    expect(sent).not.toContain('Name200')
    // Somebody from long ago is back: they are among those who were met last.
    await names.add('Road', 'c40', [], { text: 'عاد اسم200.' })
    expect((await names.forPages('Road', [])).map(({ name }) => name)).toContain('Name200')
    expect(await names.of('Road')).toHaveLength(400)
  })
  it('of a book from before anything was counted are its first ones and its last ones', async () => {
    const names = new WorkNames(folder())
    await names.add('Road', 'c1', Array.from({ length: 400 }, (_, index) => ({ name: `Name${index}`, written: `اسم${index}` })))
    const sent = (await names.forPages('Road', [])).map(({ name }) => Number(name.slice(4))).sort((a, b) => a - b)
    expect(sent).toEqual([...Array.from({ length: 50 }, (_, index) => index), ...Array.from({ length: 100 }, (_, index) => 300 + index)])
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

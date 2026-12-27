import { describe, expect, it } from 'vitest'
import { publicAddress } from '../src/shared/public-address'
import type { NovelTranslation } from '../src/shared/novel'
import type { ChapterTranslation } from '../src/shared/translate'
import {
  FILE_LIMITS, readTranslationFile, translationFileName, writeTranslationFile,
  type PagesInFile, type TextInFile, type TranslationFile
} from '../src/shared/translation-file'
import { isTranslationFile } from '../src/shared/translation-ending'

const line = (text: string, box = [0.3, 0.2, 0.7, 0.3]) => ({ box, text }) as ChapterTranslation['pages'][string][number]
const pages = (count: number, more: Partial<PagesInFile> = {}): PagesInFile => ({
  kind: 'pages', number: 307, name: 'Chapter 307', shapes: Array.from({ length: count }, () => 0.7031),
  translation: { version: 1, pageCount: count, pages: { 1: [line('مرحبا'), line('كيف حالك؟', [0.1, 0.6, 0.3, 0.7])], 2: [], [count]: [line('وداعا')] } }, ...more
})
const text = (more: Partial<TextInFile> = {}): TextInFile => ({
  kind: 'text', number: 12, name: 'Chapter 12: Home',
  translation: { version: 1, count: 3, paragraphs: { 0: 'الفصل 12', 1: 'سطر أول\nوسطر تحته', 3: 'النهاية' }, marks: { 0: 'a1', 1: 'b2', 3: 'c3' }, names: { Salem: 'سالم' } }, ...more
})
const file = (chapters: TranslationFile['chapters'], more: Partial<TranslationFile> = {}): TranslationFile => ({ language: 'ar', title: 'Berserk', also: [], names: [], chapters, ...more })
const again = (value: TranslationFile): TranslationFile => {
  const read = readTranslationFile(writeTranslationFile(value))
  if (!read.ok) throw new Error(read.problem)
  return read.file
}
/** What somebody else may have written into a file. */
const strange = (change: (raw: Record<string, unknown> & { chapters: Record<string, unknown>[] }) => void) => {
  const raw = JSON.parse(writeTranslationFile(file([pages(3), text()])))
  change(raw)
  return readTranslationFile(JSON.stringify(raw))
}
const first = (read: ReturnType<typeof readTranslationFile>): PagesInFile => (read.ok ? read.file.chapters[0] as PagesInFile : expect.fail(read.problem))

describe('a translation as a file', () => {
  it('comes back as it was, chapters of pages and of text', () => {
    const whole = file([pages(3, { url: 'https://site.com/berserk/307/' }), text({ url: 'https://novels.com/a/12' })], {
      also: ['Beruseruku'], anilist: 30002, site: { id: 'custom:site.com', url: 'https://site.com/berserk/' }, names: [{ name: 'Guts', written: 'غاتس', gender: 'm' }]
    })
    expect(again(whole)).toEqual(whole)
  })

  it('keeps pages without a word: they are finished, too', () => {
    expect(Object.keys((again(file([pages(3)])).chapters[0] as PagesInFile).translation.pages)).toEqual(['1', '2', '3'])
  })

  it('comes back as it was in English too: header, name key and file name say which language it is', () => {
    const english: TranslationFile = {
      language: 'en', title: 'Berserk', also: ['Beruseruku'], names: [{ name: 'Guts', written: 'Guts' }],
      chapters: [
        { kind: 'pages', number: 307, name: 'Chapter 307', shapes: [0.7], translation: { version: 1, pageCount: 1, pages: { 1: [line('Hello there')] } } },
        { kind: 'text', number: 12, name: 'Chapter 12', translation: { version: 1, count: 2, paragraphs: { 0: 'Chapter 12', 1: 'Hello.' }, marks: { 1: 'a1' }, names: { Salem: 'Salem' } } }
      ]
    }
    const text = writeTranslationFile(english)
    const raw = JSON.parse(text)
    expect([raw.language, raw.names]).toEqual(['en', [{ name: 'Guts', english: 'Guts' }]])
    expect(readTranslationFile(text)).toEqual({ ok: true, file: english })
    expect(translationFileName({ language: 'en', title: 'Berserk', chapters: [pages(3)] })).toBe('Berserk 307 English')
  })

  it('has its own ending', () => {
    expect(isTranslationFile('D:/Downloads/Berserk 307 Arabic.MangaTranslation')).toBe(true)
    expect(isTranslationFile('Berserk.cbz')).toBe(false)
  })

  it('is called by the work and its chapters', () => {
    const named = (numbers: (number | null)[], name = 'x') => translationFileName(file(numbers.map((number) => pages(3, { number, name }))))
    expect(named([307])).toBe('Berserk 307 Arabic')
    expect(named([309, 307, 308, 312])).toBe('Berserk 307-309, 312 Arabic')
    expect(named([10, 10.5, 11])).toBe('Berserk 10-11 Arabic')
    expect(named([1, 3, 5, 7, 9, 11, 13])).toBe('Berserk 7 chapters Arabic')
    expect(named([null], 'Extra: Rain')).toBe('Berserk Extra: Rain Arabic')
    const volumes = (numbers: number[]) => translationFileName(file(numbers.map((number) => pages(3, { number, name: `Volume ${number}` }))))
    expect(volumes([3])).toBe('Berserk Volume 3 Arabic')
    expect(volumes([1, 2, 3, 5])).toBe('Berserk Volumes 1-3, 5 Arabic')
    expect(translationFileName(file([pages(3, { number: 1, name: 'Volume 1' }), pages(3, { number: 1 })]))).toBe('Berserk 2 chapters Arabic')
    expect(translationFileName(file([pages(3)], { title: 'x'.repeat(200) }))).toBe(`${'x'.repeat(60)} 307 Arabic`)
  })
})

/** A file of version 1 as it leaves the app. People keep such files: whatever changes later, this one stays readable. */
const FIRST = `{"format":"manga-shelf-translation","version":1,"language":"ar","title":"Paper Moon","also":["Kami no Tsuki"],"anilist":42,"site":{"id":"inkwell","url":"https://inkwell.example/title/moon"},"names":[{"name":"Salem","arabic":"سالم","gender":"m"}],"chapters":[
{"kind":"pages","number":4.5,"name":"Chapter 4.5","url":"https://inkwell.example/chapter/45","pages":3,"shapes":[0.7031,0,1.41],"lines":{"1":[{"box":[0.12346,0.2,0.7,0.3],"text":"مرحبا يا سالم"}],"2":[]}},
{"kind":"text","number":null,"name":"Extra: Rain","paragraphs":2,"text":{"0":"مطر","2":"كان المطر\\nيهطل."},"marks":{"0":"a1b2","2":"c3d4"},"names":{"Salem":"سالم"}}
]}
`
const FIRST_READ: TranslationFile = {
  language: 'ar', title: 'Paper Moon', also: ['Kami no Tsuki'], anilist: 42, site: { id: 'inkwell', url: 'https://inkwell.example/title/moon' }, names: [{ name: 'Salem', written: 'سالم', gender: 'm' }],
  chapters: [
    { kind: 'pages', number: 4.5, name: 'Chapter 4.5', url: 'https://inkwell.example/chapter/45', shapes: [0.7031, 0, 1.41], translation: { version: 1, pageCount: 3, pages: { 1: [line('مرحبا يا سالم', [0.12346, 0.2, 0.7, 0.3])], 2: [] } } },
    { kind: 'text', number: null, name: 'Extra: Rain', translation: { version: 1, count: 2, paragraphs: { 0: 'مطر', 2: 'كان المطر\nيهطل.' }, marks: { 0: 'a1b2', 2: 'c3d4' }, names: { Salem: 'سالم' } } }
  ]
}
describe('version 1', () => {
  it('is read, today and by every later version', () => {
    expect(readTranslationFile(FIRST)).toEqual({ ok: true, file: FIRST_READ })
  })
  it('is what the app writes', () => {
    expect(writeTranslationFile(FIRST_READ)).toBe(FIRST)
  })
  it('may have more in it than this app knows', () => {
    const more = JSON.parse(FIRST)
    Object.assign(more, { mood: 'rainy', chapters: [...more.chapters.map((chapter: object) => ({ ...chapter, voices: [1, 2] })), { kind: 'sound', number: 9, name: 'Chapter 9' }] })
    expect(readTranslationFile(JSON.stringify(more))).toEqual({ ok: true, file: FIRST_READ })
  })
})

describe('what stands in it', () => {
  it('is the text, its places, the shapes of the pages and the names, and nothing else', () => {
    const raw = JSON.parse(writeTranslationFile(file([
      { ...pages(3), absolutePath: 'C:/Users/me/Manga/ch307.cbz', translator: 'claude' } as PagesInFile, text()
    ], { notes: 'Soften swearing.' } as Partial<TranslationFile>)))
    expect(Object.keys(raw).sort()).toEqual(['also', 'chapters', 'format', 'language', 'names', 'title', 'version'])
    expect(Object.keys(raw.chapters[0]).sort()).toEqual(['kind', 'lines', 'name', 'number', 'pages', 'shapes'])
    expect(Object.keys(raw.chapters[1]).sort()).toEqual(['kind', 'marks', 'name', 'names', 'number', 'paragraphs', 'text'])
  })

  it('is no address that tells about the person or their home', () => {
    for (const url of ['manga://zip/C%3A%2FUsers%2Fme', 'http://192.168.1.5/manga/1', 'http://nas/manga/1', 'http://nas.local/1', 'https://me:secret@site.com/1', 'https://site.com:8443/1', 'https://site.com/1?token=abc', 'https://site.com/1?PHPSESSID=9', 'https://site.com/1?%74oken=abc', 'https://site.com/1;jsessionid=9?page=2', 'https://site.com/1#access_token=9', 'https://somebody.duckdns.org/1', 'https://pc.tail12.ts.net/1', 'http://[::1]/1', 'http://2130706433/1']) {
      expect(publicAddress(url), url).toBeNull()
      const { chapters: [chapter], site } = again(file([pages(3, { url })], { site: { id: 'inkwell', url } }))
      expect([chapter.url, site], url).toEqual([undefined, undefined])
    }
    for (const url of ['https://inkwell.example/chapter/5e7a3c3c-1', 'https://site.com/read.php?manga=12&chapter=3', 'https://site.com/titan#chapter=3', 'https://site.com/keys-of-the-house/1?chapter=3', 'https://site.com/1?user', 'https://duckdns.org/1', 'https://site.com/manga/الفصل-1/']) expect(publicAddress(url)).toBe(url)
  })
})

describe('a file from somebody else', () => {
  const problem = (raw: string) => { const read = readTranslationFile(raw); return read.ok ? null : read.problem }

  it('is told apart from other files, from one that was cut off, and from one of a newer version', () => {
    const whole = writeTranslationFile(file([pages(3)]))
    expect(problem('PK\u0003\u0004 no text')).toBe('other')
    expect(problem('{"hello":1}')).toBe('other')
    expect(problem('null')).toBe('other')
    expect(problem(whole.slice(0, whole.length - 40))).toBe('damaged')
    expect(problem(`\ufeff${whole}`)).toBeNull()
    for (const change of [{ version: 2 }, { language: 'zz' }, { language: undefined }]) expect(problem(JSON.stringify({ ...JSON.parse(whole), ...change }))).toBe('newer')
    for (const version of ['1', 0, 1.5, null]) expect(problem(JSON.stringify({ ...JSON.parse(whole), version }))).toBe('other')
  })

  it('still opens with fields and kinds of chapters this version does not know', () => {
    const read = strange((raw) => { raw.voice = 'x'; raw.chapters[0].more = { a: 1 }; raw.chapters.push({ kind: 'song', number: 1 }) })
    expect(read.ok && read.file.chapters.map(({ kind }) => kind)).toEqual(['pages', 'text'])
  })

  it('without a single line in it is no translation', () => {
    expect(problem(writeTranslationFile(file([])))).toBe('empty')
    expect(problem(writeTranslationFile(file([pages(3, { translation: { version: 1, pageCount: 3, pages: { 1: [], 2: [] } } })])))).toBe('empty')
    expect(strange((raw) => { raw.chapters = 'x' as never })).toEqual({ ok: false, problem: 'empty' })
  })

  it('gives plain text only', () => {
    const read = first(strange((raw) => {
      raw.title = '\u202eBerserk\u0007'
      raw.chapters[0].name = `<b>${'x'.repeat(400)}</b>`
      ;(raw.chapters[0].lines as Record<string, unknown>)[1] = [{ box: [0.1, 0.1, 0.2, 0.2], text: 'أ\u202e\nب' }, { box: [0.1, 0.1, 0.2, 0.2], text: 'x'.repeat(601) }, { box: [0.1, 0.1, 0.2, 0.2], text: { toString: 1 } }]
    }))
    expect(read.translation.pages[1]).toEqual([{ box: [0.1, 0.1, 0.2, 0.2], text: 'أ ب' }])
    expect(read.name).toHaveLength(120)
    const novel = strange((raw) => { Object.assign(raw.chapters[1].text as object, { 1: 'سطر\u202e\u0000 أول', 2: ['x'], 99: 'behind the last', '-1': 'x', x: 'x' }) })
    expect(novel.ok && (novel.file.chapters[1].translation as NovelTranslation).paragraphs).toEqual({ 0: 'الفصل 12', 1: 'سطر أول', 3: 'النهاية' })
  })

  it('has its places inside the page', () => {
    const read = first(strange((raw) => {
      const boxes = [[-0.1, 0.1, 0.2, 0.2], [0.1, 0.1, 1.2, 0.2], [0.5, 0.1, 0.4, 0.2], [0.1, 0.1, 0.1001, 0.2], ['0', 0.1, 0.2, 0.2], [0.1, 0.1, 0.2], [null, 0.1, 0.2, 0.2], [0.4, 0.4, 0.6, 0.5]]
      ;(raw.chapters[0].lines as Record<string, unknown>)[1] = boxes.map((box, index) => ({ box, text: `سطر ${index}` }))
    }))
    expect(read.translation.pages[1].map(({ text }) => text)).toEqual(['سطر 7'])
  })

  it('cannot cover a page many times over: what is drawn is kept in memory', () => {
    const covered = (shape: number, box: number[], many = 50) => first(strange((raw) => {
      raw.chapters[0].shapes = [shape, 0.7, 0.7]
      ;(raw.chapters[0].lines as Record<string, unknown>)[1] = Array.from({ length: many }, () => ({ box, text: 'سطر' }))
    })).translation.pages[1]?.length ?? 0
    expect(covered(0.7, [0, 0, 1, 1])).toBe(1)
    expect(covered(0.7, [0.1, 0.1, 0.3, 0.2])).toBe(50)
    // A strip is many windows long: one bubble in it is never longer than a part that is sent for translation.
    expect(covered(0.03, [0, 0, 1, 0.5])).toBe(0)
    expect(covered(0.03, [0.1, 0.1, 0.5, 0.11])).toBe(50)
    expect(covered(0.03, [0.1, 0.1, 0.2, 0.11], 2000)).toBe(FILE_LIMITS.lines)
  })

  it('has only so many chapters, and pages that are counted', () => {
    const many = strange((raw) => { raw.chapters = Array.from({ length: FILE_LIMITS.chapters + 5 }, () => raw.chapters[0]) })
    expect(many.ok && many.file.chapters).toHaveLength(FILE_LIMITS.chapters)
    for (const count of [0, -1, 2.5, 6000, '3', null]) expect(strange((raw) => { raw.chapters.pop(); raw.chapters[0].pages = count })).toEqual({ ok: false, problem: 'empty' })
    // Lines for a page that is not there.
    expect(Object.keys(first(strange((raw) => { (raw.chapters[0].lines as Record<string, unknown>)[9] = [line('سطر')] })).translation.pages)).toEqual(['1', '2', '3'])
  })

  it('has only so much text in a chapter', () => {
    const long = (more: number) => strange((raw) => { raw.chapters.shift(); raw.chapters[0].paragraphs = 200; raw.chapters[0].text = Object.fromEntries(Array.from({ length: 200 }, (_, n) => [n + 1, 'ا'.repeat(FILE_LIMITS.letters / 200 + more)])) })
    expect(long(0).ok).toBe(true)
    expect(long(1)).toEqual({ ok: false, problem: 'empty' })
  })

  it('takes shapes and numbers only when they are some', () => {
    expect(first(strange((raw) => { raw.chapters[0].shapes = [0.7, 'x', -1] })).shapes).toEqual([0.7, 0, 0])
    expect(first(strange((raw) => { raw.chapters[0].shapes = [0.7] })).shapes).toEqual([])
    for (const number of ['5', -3, 1e9, null, {}]) expect(first(strange((raw) => { raw.chapters[0].number = number })).number).toBeNull()
  })

  it('leaves out names, addresses and an AniList entry that are none', () => {
    const read = strange((raw) => {
      Object.assign(raw, { names: [{ name: 'Guts', arabic: 'غاتس' }, { name: 5, arabic: 'x' }, 'x'], anilist: '30002', also: ['A', 7, ''], site: { id: 'No Site', url: 'https://site.com/' } })
      raw.chapters[0].url = 'file:///C:/Windows'
    })
    expect(read.ok && [read.file.names, read.file.anilist, read.file.also, read.file.site, read.file.chapters[0].url]).toEqual([[{ name: 'Guts', written: 'غاتس' }], undefined, ['A'], undefined, undefined])
  })
})

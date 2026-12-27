import { describe, expect, it } from 'vitest'
import { compare, type Look, type Work } from '../src/renderer/src/translation-files/compare'
import { novelRefKey } from '../src/shared/novel'
import type { SourceId } from '../src/shared/sources'
import { textHash } from '../src/shared/text-hash'
import type { FileChapter, TranslationFile } from '../src/shared/translation-file'
import type { Chapter } from '../src/shared/types'

const SHAPES = [0.689, 0.7012, 0.6987, 0.7051, 0.6998, 0.7034]
const pages = (number: number | null, more: Partial<FileChapter> = {}): FileChapter => ({
  kind: 'pages', number, name: `Chapter ${number}`, shapes: SHAPES,
  translation: { version: 1, pageCount: 6, pages: Object.fromEntries([1, 2, 3, 4, 5, 6].map((page) => [page, [{ box: [0.1, 0.1, 0.2, 0.2], text: 'سطر' }]])) }, ...more
}) as FileChapter
const story = (chapter: number): string[] => [`Part ${chapter}`, ...Array.from({ length: 12 }, (_, at) => `Sentence ${at} of ${chapter}.`)]
const text = (number: number | null, from: number, more: Partial<FileChapter> = {}): FileChapter => ({
  kind: 'text', number, name: `Part ${from}`,
  translation: { version: 1, count: 12, paragraphs: Object.fromEntries(story(from).map((_, n) => [n, 'فقرة'])), marks: Object.fromEntries(story(from).map((words, n) => [n, textHash(words)])), names: {} }, ...more
}) as FileChapter
const file = (chapters: FileChapter[], more: Partial<TranslationFile> = {}): TranslationFile => ({ language: 'ar', title: 'Berserk', also: [], names: [], chapters, ...more })

const chapter = (number: number, more: Partial<Chapter> = {}): Chapter => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}.cbz`, kind: 'zip', variants: [], ...more })
const work = (more: Partial<Work> = {}): Work => ({ id: 'berserk', title: 'Berserk', rootPath: 'D:\\Manga\\Berserk', volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 0, chapters: [chapter(1), chapter(2), chapter(3)], ...more })
const SITE = 'https://inkwell.example'
const onSite = (more: Partial<Work> = {}, sourceId: SourceId = 'inkwell', base = SITE): Work => work({
  id: 'web', rootPath: `${base}/title/b/`, web: { sourceId, url: `${base}/title/b/`, thumbnail: null, shelved: true, checkedAt: 0 },
  chapters: [1, 2, 3].map((number) => chapter(number, { file: `${base}/chapter/${number}/`, kind: undefined })), ...more
})
const from = { site: { id: 'inkwell' as const, url: `${SITE}/title/b/` } }
const sites = new Set<string>(['inkwell'])

/** What lies on the disk: every chapter has the pages of the file, unless it is said. */
function disk(other: Record<string, { count: number; shapes: number[] } | null | 'gone'> = {}, books: Record<string, string[]> = {}): Look & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    pages: async (_work, { key }, variant) => {
      const name = variant ? `${key} ${variant}` : key
      asked.push(name)
      const found = other[name]
      if (found === 'gone') throw new Error('gone')
      return found === undefined ? { count: 6, shapes: SHAPES } : found
    },
    texts: async (_work, { key }) => { asked.push(key); return books[key] ?? null }
  }
}
const at = (compared: Awaited<ReturnType<typeof compare>>) => compared.fits.map(({ chapter: { number }, targets }) => `${number}: ${targets.map(({ key }) => (key.kind === 'pages' ? decodeURIComponent(key.sourceUrl) : key.chapter)).join(' + ')}`)
const why = (compared: Awaited<ReturnType<typeof compare>>) => compared.misfits.map(({ chapter: { number }, why: reason, here }) => `${number}: ${reason}${here === undefined ? '' : ` ${here}`}`)

describe('a translation from the same site', () => {
  it('fits at once, without a look at the pages', async () => {
    const look = disk()
    const compared = await compare(file([pages(1, { url: `${SITE}/chapter/1/` }), pages(2, { url: `${SITE}/chapter/2/` })], from), { works: [onSite()], sites }, look)
    expect(at(compared)).toEqual([`1: ${SITE}/chapter/1/`, `2: ${SITE}/chapter/2/`])
    expect([compared.misfits, look.asked, compared.works.map(({ id }) => id)]).toEqual([[], [], ['web']])
    expect(compared.fits[0].targets[0].key).toEqual({ kind: 'pages', language: 'ar', sourceUrl: `${SITE}/chapter/1/`, pageCount: 6 })
  })
  it('fits before the work was ever opened here', async () => {
    const compared = await compare(file([pages(9, { url: `${SITE}/chapter/9/` })], from), { works: [], sites }, disk())
    expect(at(compared)).toEqual([`9: ${SITE}/chapter/9/`])
  })
  it('puts the chapters of an English file under English keys', async () => {
    const compared = await compare(file([pages(1, { url: `${SITE}/chapter/1/` }), pages(2, { url: `${SITE}/chapter/2/` })], { ...from, language: 'en' }), { works: [onSite()], sites }, disk())
    expect(compared.fits.map(({ targets }) => targets.map(({ key }) => key.language))).toEqual([['en'], ['en']])
  })
  it('goes to the address the site has here now', async () => {
    const old = { site: { id: 'custom:old.com' as const, url: 'https://old.com/title/b' } }
    const compared = await compare(file([pages(1, { url: 'https://old.com/chapter/1' })], old), { works: [onSite({}, 'custom:old.com', 'https://new.net')], sites: new Set(['custom:old.com']) }, disk())
    expect(at(compared)).toEqual(['1: https://new.net/chapter/1/'])
  })
  it('does not fit a chapter that has other pages on the site by now', async () => {
    const compared = await compare(file([pages(1, { url: `${SITE}/chapter/1/` })], from), { works: [onSite({ chapters: [chapter(1, { file: `${SITE}/chapter/1/`, pageCount: 9 })] })], sites }, disk())
    expect([at(compared), why(compared)]).toEqual([[], ['1: count 9']])
  })
  it('does not say that it fits when the chapter has another address here: another upload, or the site calls it otherwise now', async () => {
    const elsewhere = onSite({ chapters: [chapter(1, { file: `${SITE}/chapter/1-again/`, kind: undefined })] })
    const there = (look: Look, more: Partial<TranslationFile> = {}) => compare(file([pages(1, { url: `${SITE}/chapter/1/` }), pages(2, { url: `${SITE}/chapter/2/` })], { ...from, ...more }), { works: [elsewhere], sites }, look)
    // The second chapter is not in the list yet: its address is all there is to know.
    expect(await there(disk({ 1: null })).then((compared) => [at(compared), why(compared)])).toEqual([[`2: ${SITE}/chapter/2/`], ['1: elsewhere']])
    // Open in the reader, its pages can be compared.
    expect(at(await there(disk()))).toEqual([`1: ${SITE}/chapter/1-again/`, `2: ${SITE}/chapter/2/`])
  })
  it('is of no use without the site', async () => {
    const compared = await compare(file([pages(1, { url: 'https://nowhere.com/1/' })], { site: { id: 'custom:nowhere.com', url: 'https://nowhere.com/' } }), { works: [], sites }, disk())
    expect(why(compared)).toEqual(['1: site'])
  })
  it('that has a novel is kept under the name the reader of novels gives it', async () => {
    const url = 'https://larkspur.example/12/'
    const compared = await compare(file([text(12, 12, { url })], { site: { id: 'larkspur', url: 'https://larkspur.example/series/a/' } }), { works: [], sites: new Set(['larkspur']) }, disk())
    expect(at(compared)).toEqual([`12: ${novelRefKey({ from: 'site', sourceId: 'larkspur', url })}`])
  })
})

describe('a translation for files', () => {
  it('goes to the chapters with this number, these pages and these shapes', async () => {
    const compared = await compare(file([pages(1), pages(2), pages(3), pages(4)]), { works: [work()], sites }, disk({ 2: { count: 7, shapes: [...SHAPES, 0.7] }, 3: { count: 6, shapes: SHAPES.map((shape) => shape * 1.1) } }))
    expect(at(compared)).toEqual(['1: manga://zip/D:\\Manga\\Berserk\\Chapter 1.cbz'])
    expect(why(compared)).toEqual(['2: count 7', '3: shapes', '4: chapter'])
  })
  it('goes to every edition that has these pages', async () => {
    const color = work({ chapters: [chapter(1, { variants: [{ name: 'upscaled', file: 'x', kind: 'images', absolutePath: 'E:\\Up\\1' }, { name: 'color', file: 'Chapter 1 color.cbz', kind: 'zip' }] })] })
    const compared = await compare(file([pages(1)]), { works: [color], sites }, disk({ '1 color': { count: 8, shapes: [] } }))
    expect(compared.fits[0].targets.map(({ variant }) => variant)).toEqual([null, 'upscaled'])
    expect(compared.misfits).toEqual([])
  })
  it('goes to the chapter of its season, though the other season has one with the same number and as many pages', async () => {
    const seasons = work({ chapters: [chapter(5, { key: '5' }), chapter(5, { key: 's2', label: 'Season 2 Chapter 5', file: 'S2 Chapter 5.cbz' })] })
    expect(at(await compare(file([pages(5, { name: 'Season 2 Chapter 5' })]), { works: [seasons], sites }, disk()))).toEqual(['5: manga://zip/D:\\Manga\\Berserk\\S2 Chapter 5.cbz'])
  })
  it('says when nothing tells whether the pages are the same', async () => {
    expect(why(await compare(file([pages(1, { shapes: [] } as Partial<FileChapter>)]), { works: [work()], sites }, disk()))).toEqual(['1: unknown'])
  })
  it('does not take a whole volume for the chapter with its number', async () => {
    const volume = { count: 200, shapes: [] }
    expect(why(await compare(file([pages(3, { name: 'Volume 3' })]), { works: [work()], sites }, disk({ 3: { count: 20, shapes: [] } })))).toEqual(['3: chapter'])
    const books = work({ chapters: [chapter(3, { label: 'Volume 3' })] })
    expect(why(await compare(file([pages(3)]), { works: [books], sites }, disk({ 3: volume })))).toEqual(['3: chapter'])
    expect(why(await compare(file([pages(3, { name: 'Volume 3' })]), { works: [books], sites }, disk({ 3: volume })))).toEqual(['3: count 200'])
    // Its pages say that it is the same, whatever it is called.
    expect((await compare(file([pages(3)]), { works: [books], sites }, disk())).fits).toHaveLength(1)
  })
  it('says so when a file cannot be opened', async () => {
    expect(why(await compare(file([pages(1)]), { works: [work()], sites }, disk({ 1: 'gone' })))).toEqual(['1: gone'])
  })
  it('finds the work by another title, and leaves works alone that are only alike', async () => {
    const works = [work({ id: 'other', title: 'Berserk of Gluttony' }), work({ id: 'mine', title: 'برسيرك', aliases: ['BERSERK'] })]
    expect((await compare(file([pages(1)]), { works, sites }, disk())).works.map(({ id }) => id)).toEqual(['mine'])
  })
  it('goes by the page it was opened on only when no other work is meant', async () => {
    const [mine, open] = [work({ id: 'mine' }), work({ id: 'open', title: 'Vagabond' })]
    const there = (works: Work[]) => compare(file([pages(1)]), { works, sites, at: open }, disk()).then(({ works: found }) => found.map(({ id }) => id))
    expect(await there([open, mine])).toEqual(['mine'])
    expect(await there([open])).toEqual(['open'])
  })
  it('knows no work: nothing is compared', async () => {
    const compared = await compare(file([pages(1)]), { works: [work({ title: 'Vagabond' })], sites }, disk())
    expect([compared.works, why(compared)]).toEqual([[], ['1: work']])
  })
})

describe('a translation from elsewhere, for a work that is read on a site', () => {
  it('is only compared with the chapter whose pages are here', async () => {
    const look = disk({ 2: null })
    const compared = await compare(file([pages(1), pages(2)]), { works: [onSite()], sites }, look)
    expect([at(compared), why(compared)]).toEqual([[`1: ${SITE}/chapter/1/`], ['2: elsewhere']])
  })
  it('for files and from a site goes to both', async () => {
    const compared = await compare(file([pages(1, { url: `${SITE}/chapter/1/` })], from), { works: [work(), onSite()], sites }, disk())
    expect(compared.fits[0].targets.map(({ work: found }) => found?.id)).toEqual(['berserk', 'web'])
  })
  it('that does not fit the files is still good on its site', async () => {
    const compared = await compare(file([pages(1, { url: `${SITE}/chapter/1/` })], from), { works: [work()], sites }, disk({ 1: { count: 9, shapes: [] } }))
    expect([at(compared), compared.misfits]).toEqual([[`1: ${SITE}/chapter/1/`], []])
  })
})

describe('a novel', () => {
  const book = (numbers: number[]): Work => work({ id: 'novel', chapters: numbers.map((number) => ({ key: `v1-${number}`, number, label: `Part ${number}`, file: `Berserk.epub#c${number}`, kind: 'text' as const, variants: [] })) })
  it('goes by the marks of its paragraphs, also when the book counts its chapters otherwise', async () => {
    const books = Object.fromEntries([1, 2, 3, 4].map((number) => [`v1-${number}`, story(number + 10)]))
    const look = disk({}, books)
    const compared = await compare(file([text(3, 14), text(4, 13), text(9, 99)]), { works: [book([1, 2, 3, 4])], sites }, look)
    expect(at(compared)).toEqual(['3: file:d:/manga/berserk/berserk.epub#c4', '4: file:d:/manga/berserk/berserk.epub#c3'])
    expect(why(compared)).toEqual(['9: text'])
    // Every chapter of the book was read once, however many were looked for.
    expect(look.asked.sort()).toEqual(['v1-1', 'v1-2', 'v1-3', 'v1-4'])
  })
  it('without marks goes to the chapter with its number, and to no other one with as many paragraphs', async () => {
    const look = disk({}, { 'v1-1': story(1), 'v1-2': story(2).slice(0, 5) })
    const bare = (number: number) => text(number, number, { translation: { version: 1, count: 12, paragraphs: { 1: 'فقرة' }, marks: {}, names: {} } } as Partial<FileChapter>)
    const compared = await compare(file([bare(1), bare(2)]), { works: [book([1, 2])], sites }, look)
    expect([at(compared), why(compared)]).toEqual([['1: file:d:/manga/berserk/berserk.epub#c1'], ['2: text']])
  })
  it('is the chapter with the most of it, where two say much of the same', async () => {
    const [mine, before] = [story(20), [...story(20).slice(0, 9), 'And then', 'nothing', 'of this', 'happened.']]
    const compared = await compare(file([text(1, 20)]), { works: [book([1, 2])], sites }, disk({}, { 'v1-1': before, 'v1-2': mine }))
    expect(at(compared)).toEqual(['1: file:d:/manga/berserk/berserk.epub#c2'])
  })
  it('never takes the lines of its manga, nor the manga those of the novel', async () => {
    const both = [book([1]), work()]
    const compared = await compare(file([pages(1), text(1, 11)]), { works: both, sites }, disk({}, { 'v1-1': story(11) }))
    expect(compared.fits.map(({ targets }) => targets.map(({ work: found }) => found?.id))).toEqual([['berserk'], ['novel']])
  })
})

it('tells how far it is', async () => {
  const steps: string[] = []
  await compare(file([pages(1), pages(2)]), { works: [work()], sites }, disk(), (done, of) => { steps.push(`${done}/${of}`); return true })
  expect(steps.at(-1)).toBe('2/2')
})

it('looks no further when nobody waits any more', async () => {
  const look = disk()
  await compare(file([pages(1), pages(2), pages(3)]), { works: [work()], sites }, look, (done) => done < 1)
  expect(look.asked).toEqual(['1'])
})

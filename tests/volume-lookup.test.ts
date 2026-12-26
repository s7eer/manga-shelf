/** What one's own sites say of a work of the library: its name in Latin letters, which chapters are in which volume, covers of volumes. */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CoverStore } from '../src/main/covers'
import { dataOf } from '../src/main/sources/data-answers'
import { coversIn, volumesIn } from '../src/main/sources/data-volumes'
import { VolumeLookup, type VolumeLookupOptions } from '../src/main/volume-lookup'
import { readCoverWish, readSplitWish } from '../src/main/volume-lookup-ipc'
import {
  chapterNumber, coverPerVolume, fullestSplit, likeness, mergeVolumes, pickWork, splitByList, volumeNumber, type NamedWork, type VolumeChapters, type VolumeCover
} from '../src/shared/volume-lists'
import { knowingSite, offline } from './knowing-site'

const PNG = new Uint8Array(readFileSync(resolve(import.meta.dirname, 'fixtures/lookup/images/re-01.png')))
const temps: string[] = []
const tempDir = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-volumes-')); temps.push(dir); return dir }
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const WORK = { id: 'aaaaaaaa-bbbb', attributes: { title: { en: 'Tokyo Ghoul:re', ja: '東京喰種:re' }, altTitles: [{ en: 'Tokyo Ghoul Re' }, { ja: '東京喰種:re' }], numbers: { aniList: '30013' }, year: 2014, originalLanguage: 'ja' } }
const OTHER = { id: '11111111-2222', attributes: { title: { en: 'Tokyo Ghoul' }, altTitles: [], numbers: {}, year: 2011 } }
const URL_OF = (id: string): string => `https://inkwell.example/title/${id}`
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)
/** As such sites say it: volumes by their name, and in each the chapters by theirs. */
const listed = (volumes: Record<string, (string | number)[]>) => ({
  result: 'ok', volumes: Object.fromEntries(Object.entries(volumes).map(([volume, chapters]) => [volume, { volume, count: chapters.length, chapters: Object.fromEntries(chapters.map((chapter) => [`${volume}-${chapter}`, { chapter: String(chapter), others: [] }])) }]))
})
const cover = (volume: number, language: string, name = `v${volume}-${language}.png`): VolumeCover => ({ volume, language, url: `https://uploads.inkwell.example/covers/x/${name}` })

describe('what a site says of volumes', () => {
  it('has the chapters of each, with extras, and nothing of what is in no volume', () => {
    expect(volumesIn(listed({ 1: [1, 2, 3], 2: ['3.5', 4], none: ['12.5', 'Extra'] }))).toEqual([{ volume: 1, chapters: [1, 2, 3] }, { volume: 2, chapters: [3.5, 4] }])
    // As lists, by name or by number, and in the middle of something else.
    expect(volumesIn({ data: { books: [{ number: 2, chapters: [4, 5] }, { number: 1, chapters: [{ number: 1 }, { number: '2' }, { number: 3 }] }], authors: [{ id: 1 }] } })).toEqual([{ volume: 1, chapters: [1, 2, 3] }, { volume: 2, chapters: [4, 5] }])
    for (const nothing of [null, undefined, [], {}, { volumes: [] }, { volumes: { 1: { chapters: null } } }, 'text', 7]) expect(volumesIn(nothing).filter(({ chapters }) => chapters.length)).toEqual([])
  })
  it('has numbers in many forms', () => {
    expect(['1', '01', '1.5', ' 007 ', 3, null, '', 'extra', '0', '-1'].map(volumeNumber)).toEqual([1, 1, 1.5, 7, 3, null, null, null, null, null])
    expect(['12.5', ' 007 ', 0, 'Extra', null, '1.2.3'].map(chapterNumber)).toEqual([12.5, 7, 0, null, null, null])
  })
  it('has covers, and the original one counts first', () => {
    const list = [[1, 'en', 'v1-en.png'], ['01', 'ja', 'v1-ja.png'], ['1', 'fr', 'v1-fr.png'], ['2', 'fr', 'v2-fr.png'], ['2', 'en', 'v2-en.png'], ['3', 'es', 'v3-es.png'], [null, 'en', 'none.png'], ['1.5', 'ja', 'half.png']]
    const found = coversIn({ data: list.map(([volume, locale, fileName]) => ({ attributes: { volume, locale, fileName } })) }, { volume: 'attributes.volume', language: 'attributes.locale', file: 'attributes.fileName' }, (said) => ({ url: `https://x.example/${said('file')}` }))
    expect(found).toHaveLength(7)
    expect([...coverPerVolume(found)].map(([volume, { url }]) => [volume, url.split('/').pop()])).toEqual([[1, 'v1-ja.png'], [2, 'v2-en.png'], [3, 'v3-es.png'], [1.5, 'half.png']])
    // It is always the same one, whatever order they come in.
    const [a, b] = [cover(1, 'fr', 'a.png'), cover(1, 'fr', 'b.png')]
    expect([coverPerVolume([a, b]).get(1), coverPerVolume([b, a]).get(1), coverPerVolume([cover(1, 'pl'), a]).get(1)]).toEqual([a, a, a])
  })
})

describe('a split out of such a list', () => {
  const volumes = (sizes: Record<string, (string | number)[]>): VolumeChapters[] => volumesIn(listed(sizes))
  it('counts whole chapters, and an extra goes along with the one before it', () => {
    expect(splitByList(volumes({ 1: range(1, 12), 2: ['12.5', ...range(13, 22)] }), [...range(1, 22), 12.5])).toEqual([12, 10])
    // The last volume may be here in part, and later chapters are in none yet.
    expect(splitByList(volumes({ 1: range(1, 10), 2: range(11, 15) }), range(1, 20))).toEqual([10, 5])
  })
  it('is none where a volume is missing, chapters go back, or too few are known', () => {
    expect(splitByList(volumes({ 1: range(1, 5), 3: range(11, 15) }), [...range(1, 5), ...range(11, 15)])).toBeNull()
    expect(splitByList(volumes({ 1: range(5, 9), 2: range(1, 4) }), range(1, 9))).toBeNull()
    expect(splitByList(volumes({ 1: range(1, 5), 2: [5, 6] }), range(1, 6))).toBeNull()
    expect(splitByList(volumes({ 1: range(1, 4) }), range(1, 20))).toBeNull()
    expect(splitByList([], range(1, 4))).toBeNull()
  })
  it('is the fullest of several, and what they say together where they agree', () => {
    const english = volumes({ 1: range(1, 5), 2: range(6, 10) }), all = volumes({ 1: range(1, 5), 2: range(6, 10), 3: range(11, 15) })
    expect(fullestSplit([english, all], range(1, 15))).toEqual({ volumeMap: [5, 5, 5], volumes: [1, 2, 3], chapters: 15 })
    expect(mergeVolumes([english, all]).map(({ volume, chapters }) => [volume, chapters.length])).toEqual([[1, 5], [2, 5], [3, 5]])
    expect(fullestSplit([english, volumes({ 1: range(6, 10), 2: range(11, 15) })], range(1, 15))?.volumeMap).toEqual([5, 5])
    expect(fullestSplit([], range(1, 15))).toBeNull()
  })
})

describe('the work that is meant', () => {
  const work: NamedWork = { url: URL_OF('a'), title: 'Tokyo Ghoul:re', names: ['Tokyo Ghoul:re', 'Tokyo Ghoul Re', '東京喰種:re'], aniList: 30013, year: 2014 }
  const other: NamedWork = { url: URL_OF('b'), title: 'Tokyo Ghoul', names: ['Tokyo Ghoul'], aniList: null, year: 2011 }
  it('is the one with the same number at AniList, whatever the others are called', () => {
    expect(pickWork([{ ...other, title: 'Tokyo Ghoul:re' }, work], { title: 'Tokyo Ghoul:re', anilistId: 30013 })).toBe(work)
  })
  it('is the one with the very name, never one that is only called alike', () => {
    expect(pickWork([other, work], { title: 'Tokyo Ghoul Re' })).toBe(work)
    expect(pickWork([other], { title: 'x', folderName: 'TokyoGhoul' })).toBe(other)
    expect(pickWork([other], { title: 'x', aliases: ['tokyo ghoul'] })).toBe(other)
    expect([likeness(work, { title: 'Tokyo Ghoul' }), likeness(work, { title: 'Completely Different' })]).toEqual([75, 0])
    expect([pickWork([work], { title: 'Tokyo Ghoul' }), pickWork([], { title: 'Tokyo Ghoul:re' })]).toEqual([null, null])
    // Two of one name: the older one is the known one.
    expect(pickWork([{ ...other, url: URL_OF('new'), year: 2020 }, other], { title: 'Tokyo Ghoul' })).toBe(other)
  })
})

/** The site with both works, the volumes of the first, and covers of it. */
const sizes = (count: number): Record<string, number[]> => Object.fromEntries(Array.from({ length: count }, (_, index) => [index + 1, range(index * 5 + 1, index * 5 + 5)]))
const COVERS = { total: 5, data: [['1', 'en'], ['1', 'ja'], ['2', 'ja'], ['3', 'ja'], ['4', 'ja']].map(([volume, locale]) => ({ attributes: { volume, locale, fileName: `v${volume}-${locale}.png` } })) }
const answers = (withoutSmall: string[] = []) => ({ pathname, searchParams }: URL): object | Uint8Array | undefined =>
  (pathname === '/works' ? { data: [OTHER, WORK] }
    : pathname === `/works/${WORK.id}/volumes` ? listed(sizes(searchParams.get('language') ? 2 : 3))
      : pathname === '/covers' ? COVERS
        : pathname.startsWith(`/covers/${WORK.id}/`) && !withoutSmall.some((name) => pathname.endsWith(`${name}.512.jpg`)) ? PNG : undefined)
const lookup = (library: ReturnType<typeof knowingSite>['library'], more: Partial<VolumeLookupOptions> = {}): VolumeLookup => new VolumeLookup({ directory: tempDir(), sites: () => [library], ...more })

describe('asking for the volumes of a work', () => {
  const wish = { title: 'TokyoGhoulRe', anilistId: 30013, chapterNumbers: range(1, 15) }
  it('goes by the work itself, takes the fuller of two answers and keeps them', async () => {
    const { library, asked, agents } = knowingSite(answers()), directory = tempDir()
    const found = await lookup(library, { directory }).findVolumeSplit(wish)
    expect(found).toEqual({ ok: true, value: { volumeMap: [5, 5, 5], volumes: [1, 2, 3], chapters: 15, title: 'Tokyo Ghoul:re', site: 'Inkwell — المحبرة', language: 'ja' } })
    expect(asked).toEqual(['api./works?title=Tokyo Ghoul Re&limit=10&order[likeness]=desc', `api./works/${WORK.id}/volumes?language=en`, `api./works/${WORK.id}/volumes`])
    // The name of the app, and nothing about a person.
    expect([...agents]).toEqual(['MangaShelf/1.3'])
    expect((await lookup(library, { directory }).findVolumeSplit(wish)).ok).toBe(true)
    expect(asked).toHaveLength(3)
  })
  it('asks again after a day, and for one that was not found', async () => {
    let now = Date.parse('2026-12-26T10:00:00Z')
    const { library, asked } = knowingSite(answers()), kept = lookup(library, { now: () => now }), volumes = () => asked.filter((one) => one.includes('/volumes')).length, searches = () => asked.filter((one) => one.includes('title=')).length
    await kept.findVolumeSplit(wish)
    now += 25 * 60 * 60_000
    await kept.findVolumeSplit(wish)
    expect([searches(), volumes()]).toEqual([1, 4])
    // The clock was set back: an answer from tomorrow is none.
    now -= 3 * 24 * 60 * 60_000
    await kept.findVolumeSplit(wish)
    expect([searches(), volumes()]).toEqual([2, 6])
  })
  it('says nothing where the list does not fit or nobody knows the work, and why where nobody answered', async () => {
    const short = knowingSite((url) => (url.pathname.endsWith('/volumes') ? listed({ 1: [1, 2] }) : answers()(url)))
    expect(await lookup(short.library).findVolumeSplit({ title: 'TokyoGhoulRe', chapterNumbers: range(1, 15) })).toEqual({ ok: true, value: null })
    expect(await lookup(knowingSite(answers()).library).findVolumeSplit({ title: 'Something Else', chapterNumbers: range(1, 15) })).toEqual({ ok: true, value: null })
    expect(await lookup(knowingSite(offline).library).findVolumeSplit(wish)).toMatchObject({ ok: false, error: 'offline' })
    expect(await lookup(knowingSite(answers()).library, { sites: () => [] }).findVolumeSplit(wish)).toEqual({ ok: true, value: null })
  })
  it('goes on with the next site where the first one does not answer', async () => {
    const first = knowingSite(offline, {}, {}, 'first'), second = knowingSite(answers(), {}, {}, 'second')
    expect(await lookup(first.library, { sites: () => [first.library, second.library] }).findVolumeSplit(wish)).toMatchObject({ ok: true, value: { chapters: 15 } })
  })
  it('asks a site only for what its recipe says it knows', async () => {
    const { library, asked } = knowingSite(answers(), {}, { volumes: { covers: 'https://api.{host}/covers?work={2}' } })
    expect([library.hasChapters, library.hasCovers]).toEqual([false, true])
    await lookup(library).findVolumeSplit(wish)
    expect(asked).toEqual([])
  })
})

describe('covers for volumes that have none', () => {
  it('are the original ones, and the whole picture where there is no small copy', async () => {
    const directory = tempDir(), store = new CoverStore(join(directory, 'covers')), { library, asked } = knowingSite(answers(['v3-ja.png']))
    const kept = lookup(library, { directory, covers: store })
    const result = await kept.fillMissingCovers({ seriesId: 'series-1', title: 'TokyoGhoulRe', anilistId: 30013, volumes: [2, 3, 9] })
    if (!result.ok) throw new Error(result.message)
    expect([Object.keys(result.value.covers), result.value.failed, result.value.language]).toEqual([['2', '3'], 1, 'ja'])
    expect(result.value.covers['2']).toMatch(/^series-1_v2_[0-9a-f]{10}\.png$/)
    expect(readdirSync(store.directory).sort()).toEqual(Object.values(result.value.covers).sort())
    expect(asked.slice(-3)).toEqual([`uploads./covers/${WORK.id}/v2-ja.png.512.jpg`, `uploads./covers/${WORK.id}/v3-ja.png.512.jpg`, `uploads./covers/${WORK.id}/v3-ja.png`])
    expect(existsSync(kept.file)).toBe(true)
    // Volume 9 may have come since: the list of covers is asked for once more, the work is not.
    await kept.fillMissingCovers({ seriesId: 'series-2', title: 'TokyoGhoulRe', anilistId: 30013, volumes: [9] })
    expect([asked.filter((one) => one.startsWith('api./covers')).length, asked.filter((one) => one.includes('title=')).length]).toEqual([2, 1])
  })
  it('come from a second site where the first one lacks them', async () => {
    const store = new CoverStore(join(tempDir(), 'covers'))
    const few = knowingSite((url) => (url.pathname === '/covers' ? { data: [COVERS.data[2]] } : answers()(url)), {}, {}, 'few'), more = knowingSite(answers(), {}, {}, 'more')
    const result = await lookup(few.library, { covers: store, sites: () => [few.library, more.library] }).fillMissingCovers({ seriesId: 's', title: 'TokyoGhoulRe', volumes: [2, 3] })
    expect(result.ok && [Object.keys(result.value.covers), result.value.failed]).toEqual([['2', '3'], 0])
    expect(more.asked.filter((one) => one.startsWith('uploads.'))).toEqual([`uploads./covers/${WORK.id}/v3-ja.png.512.jpg`])
  })
  it('say why there are none', async () => {
    const covers = new CoverStore(join(tempDir(), 'covers')), wish = { seriesId: 's', title: 'Tokyo Ghoul:re', volumes: [1] }
    expect(await lookup(knowingSite(offline).library, { covers }).fillMissingCovers(wish)).toMatchObject({ ok: false, error: 'offline' })
    expect(await lookup(knowingSite(answers()).library, { covers }).fillMissingCovers({ ...wish, title: 'Something Else' })).toMatchObject({ ok: false, error: 'not-found' })
    expect(await lookup(knowingSite(() => new Promise<never>(() => {}), { timeoutMs: 20 }).library, { covers }).fillMissingCovers(wish)).toMatchObject({ ok: false, error: 'timeout' })
    expect(await lookup(knowingSite(answers()).library, { covers, sites: () => [] }).fillMissingCovers(wish)).toMatchObject({ ok: false, error: 'not-found' })
    // What comes in place of a picture is not stored.
    expect(await lookup(knowingSite((url) => (url.host.startsWith('uploads.') ? new Uint8Array(Buffer.from('<html>')) : answers()(url))).library, { covers }).fillMissingCovers(wish)).toMatchObject({ ok: false })
    expect(existsSync(covers.directory) ? readdirSync(covers.directory) : []).toEqual([])
  })
  it('that are small copies give way to the whole pictures, and nothing else does', async () => {
    /** The start of a JPEG file that says it is this wide. */
    const jpeg = (width: number, mark: number): Uint8Array => { const bytes = new Uint8Array(64).fill(mark); bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 3, 0x20, width >> 8, width & 255, 3]); return bytes }
    const { library, asked } = knowingSite(answers()), store = new CoverStore(join(tempDir(), 'covers')), sides: boolean[] = []
    const sharp = lookup(library, { covers: store, prepareCover: (_bytes, spineRight) => { sides.push(spineRight); return { bytes: jpeg(1400, 9), width: 1400 } } })
    const files = {
      '1': await store.importBytes('series-6', 1, jpeg(512, 1)),
      '2': await store.importBytes('series-6', 2, jpeg(630, 2)), // the reader's own picture
      '3': await store.importBytes('series-6', 3, PNG),
      '9': await store.importBytes('series-6', 9, jpeg(512, 3)) // no site has it
    }
    const result = await sharp.sharpenCovers({ seriesId: 'series-6', title: 'TokyoGhoulRe', volumes: [1, 2, 3, 9], files })
    if (!result.ok) throw new Error(result.message)
    expect([Object.keys(result.value.covers), result.value.small, sides]).toEqual([['1'], 2, [true]])
    expect(await store.jpegWidth(result.value.covers['1'])).toBe(1400)
    expect(asked.filter((one) => one.startsWith('uploads.'))).toEqual([`uploads./covers/${WORK.id}/v1-ja.png`])
    expect(await sharp.sharpenCovers({ seriesId: 'series-6', title: 'TokyoGhoulRe', volumes: [1], files: result.value.covers })).toEqual({ ok: true, value: { covers: {}, small: 0 } })
  })
})

describe('what is kept of the answers', () => {
  it('is read with care: what is not whole is asked for again', async () => {
    const directory = tempDir(), { library, asked } = knowingSite(answers()), first = lookup(library, { directory, now: () => 5 })
    await first.findVolumeSplit({ title: 'TokyoGhoulRe', chapterNumbers: range(1, 15) })
    const whole = JSON.parse(readFileSync(first.file, 'utf8'))
    for (const broken of ['{', '[]', JSON.stringify({ ...whole, version: 2 }), JSON.stringify({ ...whole, works: { 'inkwell tokyoghoulre': { at: 5, found: [{ url: 7 }] } } }), JSON.stringify({ version: 1, works: 'x', volumes: null })]) {
      writeFileSync(first.file, broken)
      asked.length = 0
      expect((await lookup(library, { directory, now: () => 5 }).findVolumeSplit({ title: 'TokyoGhoulRe', chapterNumbers: range(1, 15) })).ok).toBe(true)
      expect(asked[0]).toContain('title=')
    }
  })
})

describe('what the window asks for', () => {
  it('is checked', () => {
    expect(readCoverWish({ seriesId: 'a-1', title: ' Berserk ', folderName: ' ', aliases: ['B', 7, ' '], anilistId: '5', volumes: [2, 2, 0, 1.5, 'x', 3] })).toEqual({ seriesId: 'a-1', title: 'Berserk', aliases: ['B'], anilistId: 5, volumes: [2, 3] })
    for (const wrong of [null, 7, [], {}, { seriesId: '../x', title: 'a', volumes: [1] }, { seriesId: 'a', title: '', volumes: [1] }, { seriesId: 'a', title: 'a', volumes: [] }]) expect(readCoverWish(wrong)).toBeNull()
    expect(readSplitWish({ title: 'Berserk', chapterNumbers: [1, 1, 2.5, -1, Infinity, 'x'], numbered: true, anilistId: -3 })).toEqual({ title: 'Berserk', chapterNumbers: [1, 2.5], numbered: true })
    for (const wrong of [null, {}, { title: 'a' }, { title: 'a', chapterNumbers: ['1'] }]) expect(readSplitWish(wrong)).toBeNull()
  })
  it('gets data, and never a page, for data', () => expect([dataOf('<html>'), dataOf('{"a":1}')]).toEqual([undefined, { a: 1 }]))
})

import { cpSync, existsSync, mkdirSync, mkdtempSync, promises as fsp, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LookupError } from '../src/main/lookup'
import { PICTURE_ENDINGS, pictureKind } from '../src/main/picture-kind'
import { SiteTexts } from '../src/main/novel/site-texts'
import { SavedChapters } from '../src/main/saved-chapters'
import { workFromNotes } from '../src/main/saved-works'
import { chapterFolderName, downloadProblem, normalizeDownloadJobs, siteNumber, SourceDownloadManager, type SourceDownloadManagerOptions } from '../src/main/source-downloads'
import { SourceService } from '../src/main/sources/service'
import { readDownloadRequest } from '../src/main/source-download-ipc'
import { NoPicture, RANK } from '../src/main/web-pictures'
import { safeFolderName } from '../src/shared/folder-name'
import { parseDownloadChapterName } from '../src/shared/scan-rules'
import type { SourceDownloadRequest } from '../src/shared/sources'

// Every page goes to the drive before it counts, and that takes its time on a busy PC.
vi.setConfig({ testTimeout: 20_000 })

const dirs: string[] = []
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const folder = (): string => { const dir = mkdtempSync(join(tmpdir(), 'manga-queue-')); dirs.push(dir); return dir }
const until = async (check: () => boolean, ms = 15_000): Promise<void> => {
  for (const end = Date.now() + ms; !check();) {
    if (Date.now() > end) throw new Error('waited too long')
    await new Promise((done) => setTimeout(done, 5))
  }
}

const WORK = 'https://site.test/work/a'
/** The smallest whole one: a beginning, a mark to know it by, and an end. */
const jpeg = (mark = 1) => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, mark, 0xff, 0xd9]), contentType: 'image/jpeg' })
const page = { bytes: new TextEncoder().encode('<html>Too many requests</html>'), contentType: 'image/jpeg' }
const request = (number: number | null, extra: Partial<SourceDownloadRequest> = {}): SourceDownloadRequest => ({
  sourceId: 'hazelwood', seriesTitle: 'Work', chapterTitle: `Chapter ${number}`, chapterUrl: `${WORK}/${number}`, number, maxRealNumber: 200, workUrl: WORK, ...extra
})
const joiningOne = (number: number): SourceDownloadRequest => request(number, { joins: true })
const pagesOf = (url: string, count = 4): string[] => Array.from({ length: count }, (_, index) => `${url.replace('site.test', 'img.site.test')}/${index + 1}.jpg`)

function queue(options: Partial<SourceDownloadManagerOptions> & { dir?: string } = {}) {
  const dir = options.dir ?? folder()
  const saved = new SavedChapters(dir)
  const discarded: string[] = []
  const manager = new SourceDownloadManager({
    directory: dir, getRoot: () => join(dir, 'root'), saved,
    chapterPages: async (_id, url) => ({ ok: true, images: pagesOf(url) }),
    fetchImage: async () => jpeg(),
    discard: async (path) => { discarded.push(path); rmSync(path, { recursive: true }) },
    ...options
  })
  manager.startProcessing()
  const settled = () => until(() => manager.list().every((job) => job.status === 'done' || job.status === 'error'))
  return { dir, saved, manager, discarded, settled, series: join(dir, 'root', 'Work') }
}

describe('while a chapter downloads', () => {
  it('numbers wait for the download, whichever site it is on', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((done) => { release = done })
    const at = queue({ fetchImage: async () => { await held; return jpeg() } })
    expect(at.manager.busyForNumbers('paper-moon')).toBe(false)
    await at.manager.enqueue(request(5))
    await until(() => at.manager.list()[0].status === 'running')
    expect(at.manager.busyForNumbers('paper-moon')).toBe(true)
    expect(at.manager.busyForNumbers('blue-harbour')).toBe(true)
    release()
    await at.settled()
    expect(at.manager.busyForNumbers('paper-moon')).toBe(false)
  })
})

describe('a chapter arrives whole or not at all', () => {
  it('a web page in place of a picture stops it, and the folder never appears', async () => {
    let broken = true
    const asked: string[] = []
    const at = queue({ fetchImage: async (url) => { asked.push(url); return broken && url.endsWith('/3.jpg') ? page : jpeg() } })
    await at.manager.enqueue(request(5))
    await at.settled()
    expect(at.manager.list()[0]).toMatchObject({ status: 'error', pagesTotal: 4 })
    expect(at.manager.list()[0].error).toMatch(/something other than a picture for page 3/)
    expect(readdirSync(at.series).every((name) => name.startsWith('.part-'))).toBe(true)
    // Trying again asks only for what is missing.
    broken = false
    asked.length = 0
    expect(at.manager.retry([at.manager.list()[0].id])).toBe(1)
    await at.settled()
    expect(at.manager.list()).toHaveLength(1)
    expect(at.manager.list()[0].status).toBe('done')
    expect(readdirSync(join(at.series, 'Chapter 5')).sort()).toEqual(['.manga-shelf.json', '001.jpg', '002.jpg', '003.jpg', '004.jpg'])
    expect(asked.length).toBeLessThan(4)
    expect(readdirSync(at.series)).toEqual(['Chapter 5'])
  })
  it('goes on where it stopped after the app was closed, also when the site hands out new addresses', async () => {
    const dir = folder()
    let release = (): void => {}
    const held = new Promise<void>((done) => { release = done })
    const first = queue({ dir, fetchImage: async (url) => { if (/\/[34]\.jpg/.test(url)) await held; return jpeg() } })
    await first.manager.enqueue(request(7))
    await until(() => first.manager.list()[0].pagesDone === 2)
    first.manager.quit()
    release()
    expect(JSON.parse(readFileSync(join(dir, 'source-downloads.json'), 'utf8')).jobs[0].status).toBe('queued')
    await new Promise((done) => setTimeout(done, 50))
    const asked: string[] = []
    const second = queue({
      dir, fetchImage: async (url) => { asked.push(url); return jpeg() },
      // The same files on another server, as Inkwell does it.
      chapterPages: async (_id, url) => ({ ok: true, images: pagesOf(url).map((image) => image.replace('https://img.site.test', 'https://other.site.test/token-2')) })
    })
    await second.settled()
    expect(second.manager.list()[0].status).toBe('done')
    expect(asked.length).toBeLessThanOrEqual(2)
    expect(readdirSync(join(second.series, 'Chapter 7')).filter((name) => name.endsWith('.jpg'))).toHaveLength(4)
  })
  it('pages of two different lists are never mixed', async () => {
    let version = 'old'
    const at = queue({
      chapterPages: async () => ({ ok: true, images: ['a', 'b', 'c'].map((name) => `https://img.site.test/${version}/${name}.jpg`) }),
      fetchImage: async (url) => (url.includes('old/c') ? null : jpeg(url.includes('new') ? 2 : 1))
    })
    await at.manager.enqueue(request(1))
    await at.settled()
    version = 'new'
    at.manager.retry([at.manager.list()[0].id])
    await at.settled()
    for (const name of ['001.jpg', '002.jpg', '003.jpg']) expect(readFileSync(join(at.series, 'Chapter 1', name))[3]).toBe(2)
  })
  it('says the same when the store of pictures finds out that it is none', async () => {
    const at = queue({ fetchImage: async (url) => { if (url.endsWith('/3.jpg')) throw new NoPicture(); return jpeg() } })
    await at.manager.enqueue(request(5))
    await at.settled()
    expect(at.manager.list()[0].error).toMatch(/something other than a picture for page 3/)
  })
  it('the name of a file follows what it really is', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const at = queue({ fetchImage: async () => ({ bytes: png, contentType: 'image/jpeg' }) })
    await at.manager.enqueue(request(1))
    await at.settled()
    expect(readdirSync(join(at.series, 'Chapter 1')).filter((name) => !name.startsWith('.'))[0]).toBe('001.png')
    expect(PICTURE_ENDINGS[pictureKind(new TextEncoder().encode('RIFF1234WEBPxxxx'))!]).toBe('.webp')
    expect(pictureKind(page.bytes)).toBeNull()
  })
})

describe('what is on disk already', () => {
  it('cancelling a second download leaves the finished chapter alone', async () => {
    let slow = false
    const at = queue({ fetchImage: async () => { if (slow) await new Promise((done) => setTimeout(done, 40)); return jpeg() } })
    await at.manager.enqueue(request(1))
    await at.settled()
    slow = true
    const again = await at.manager.enqueue(request(1))
    await until(() => at.manager.list().some((job) => job.id === again.id && job.status === 'running'))
    at.manager.cancel([again.id])
    await until(() => !at.manager.list().some((job) => job.id === again.id))
    await until(() => readdirSync(at.series).length === 1)
    expect(readdirSync(join(at.series, 'Chapter 1')).filter((name) => name.endsWith('.jpg'))).toHaveLength(4)
  })
  it('a new download replaces its own older copy through the Recycle Bin, and nothing else', async () => {
    const at = queue()
    await at.manager.enqueue(request(1))
    await at.settled()
    await at.manager.enqueue(request(1))
    await at.settled()
    expect(at.discarded).toEqual([join(at.series, 'Chapter 1')])
    // Another chapter with the same name, and a folder the person made, both stay.
    await at.manager.enqueue(request(1, { chapterUrl: `${WORK}/other-upload` }))
    mkdirSync(join(at.series, 'Chapter 9'))
    writeFileSync(join(at.series, 'Chapter 9', 'mine.txt'), 'x')
    await at.manager.enqueue(request(9))
    await at.settled()
    expect(readdirSync(at.series).sort()).toEqual(['Chapter 1', 'Chapter 1 (2)', 'Chapter 9', 'Chapter 9 (2)'])
    expect(readdirSync(join(at.series, 'Chapter 9'))).toEqual(['mine.txt'])
    expect(at.discarded).toHaveLength(1)
  })
  it('keeps the old folder and opens the new copy when the Recycle Bin refuses', async () => {
    const at = queue({ discard: async () => { throw new Error('no bin on this drive') } })
    await at.manager.enqueue(request(1))
    await at.settled()
    const note = join(at.series, 'Chapter 1', 'mine.txt')
    writeFileSync(note, 'mine')
    mkdirSync(join(at.series, 'Chapter 1 (2)'))
    await at.manager.enqueue(request(1))
    await at.settled()
    expect(readFileSync(note, 'utf8')).toBe('mine')
    const next = join(at.series, 'Chapter 1 (3)')
    expect(at.saved.get(request(1).chapterUrl)?.folder).toBe(next)
    expect(readdirSync(next).filter((name) => name.endsWith('.jpg'))).toHaveLength(4)
  })

  it('two works whose long names begin alike get two folders', async () => {
    const long = 'The very long name of a work that goes on and on until nobody remembers how it began'
    const at = queue()
    await at.manager.enqueue(request(1, { seriesTitle: `${long}: First Part` }))
    await at.manager.enqueue(request(1, { seriesTitle: `${long}: Second Part`, workUrl: `${WORK}-2`, chapterUrl: `${WORK}-2/1` }))
    await at.settled()
    expect(readdirSync(join(at.dir, 'root'))).toHaveLength(2)
  })
})

describe('a work the library has as a folder of the same name', () => {
  const joining = (number: number, extra: Partial<SourceDownloadRequest> = {}) => request(number, { joins: true, ...extra })
  it('its page on the site knows every chapter that was saved from there, and none is written twice', async () => {
    const at = queue()
    at.manager.enqueueAll(Array.from({ length: 40 }, (_, index) => joining(index + 1)))
    await at.settled()
    // The list of downloads forgets after thirty; the list of what is on disk does not.
    expect(at.manager.list()).toHaveLength(30)
    const saved = await new SavedChapters(at.dir).list(WORK)
    expect(saved).toHaveLength(40)
    expect(saved.every((entry) => entry.joined)).toBe(true)
    // Plain folders of pictures, without a note that would make them chapters of the site's work.
    expect(readdirSync(join(at.series, 'Chapter 1')).sort()).toEqual(['001.jpg', '002.jpg', '003.jpg', '004.jpg'])
    at.manager.enqueueAll([joining(1), joining(2)])
    await at.settled()
    expect(readdirSync(at.series)).toHaveLength(40)
    expect(at.discarded).toEqual([join(at.series, 'Chapter 1'), join(at.series, 'Chapter 2')])
  })
  it('chapters of another site join the same folder, a work of its own does not', async () => {
    const at = queue()
    await at.manager.enqueue(joining(1))
    await at.manager.enqueue(joining(1, { workUrl: 'https://other.test/a', chapterUrl: 'https://other.test/a/1' }))
    await at.manager.enqueue(request(1, { workUrl: 'https://third.test/a', chapterUrl: 'https://third.test/a/1' }))
    await at.settled()
    expect(readdirSync(at.series).sort()).toEqual(['Chapter 1', 'Chapter 1 (2)'])
    expect(readdirSync(join(at.dir, 'root'))).toHaveLength(2)
  })
})

describe('chapters in a plain folder, without a note of the app', () => {
  const offline = (dir: string) => new SourceService({ connectors: [], saved: new SavedChapters(dir) })
  it('that joined a folder series are read from there too, without a connection', async () => {
    const at = queue()
    await at.manager.enqueue(joiningOne(3))
    await at.settled()
    const service = offline(at.dir)
    const answer = await service.chapterPages('hazelwood', `${WORK}/3`)
    const pages = answer.ok ? answer.value.images : []
    expect(pages).toEqual([1, 2, 3, 4].map((page) => `${WORK}/3#${page}`))
    expect([(await service.webImageResponse(pages[3]))!.status, service.webImageHosts().includes('site.test'), service.notSaved(pages)]).toEqual([200, true, []])
    // Somebody took a page out: then the site is asked, as for a chapter with a note.
    rmSync(join(at.series, 'Chapter 3', '002.jpg'))
    expect(await new SavedChapters(at.dir).pages(`${WORK}/3`)).toBeNull()
  })
  it('that version 1.9.3 downloaded are known by the work they came from, once that is known', async () => {
    const dir = folder()
    const job = (number: number, more: Record<string, unknown> = {}) => ({ id: `old-${number}`, sourceId: 'hazelwood', seriesTitle: 'Work', chapterTitle: `Chapter ${number}`, chapterUrl: `${WORK}/${number}`, number, maxRealNumber: 9, folder: join(dir, 'root', 'Work', `Chapter ${number}`), error: null, status: 'done', pagesTotal: 2, pagesDone: 2, createdAt: 1, updatedAt: 2, ...more })
    for (const number of [1, 2]) {
      mkdirSync(join(dir, 'root', 'Work', `Chapter ${number}`), { recursive: true })
      for (const page of ['001.jpg', '002.jpg']) writeFileSync(join(dir, 'root', 'Work', `Chapter ${number}`, page), Buffer.from([0xff, 0xd8, 0xff, number]))
    }
    writeFileSync(join(dir, 'source-downloads.json'), JSON.stringify({ version: 1, jobs: [job(1), job(2), job(3, { chapterUrl: 'https://elsewhere.test/3' }), job(4, { status: 'error', folder: null, error: 'offline' })] }))
    let told = 0
    const at = queue({ dir, onJobs: () => { told++ } })
    told = 0
    at.manager.adopt([{ url: WORK, chapters: [1, 2, 3, 4, 5].map((number) => `${WORK}/${number}`) }, { url: 'https://other.test/w', chapters: [] }])
    expect(told).toBe(1)
    expect(at.manager.list().map((entry) => [entry.chapterTitle, entry.workUrl, entry.joins])).toEqual([['Chapter 1', WORK, true], ['Chapter 2', WORK, true], ['Chapter 3', undefined, undefined], ['Chapter 4', undefined, undefined]])
    expect((await new SavedChapters(dir).list(WORK)).map((entry) => [entry.chapterUrl, entry.joined])).toEqual([[`${WORK}/1`, true], [`${WORK}/2`, true]])
    expect(await offline(dir).chapterPages('hazelwood', `${WORK}/2`)).toMatchObject({ ok: true, value: { images: [`${WORK}/2#1`, `${WORK}/2#2`] } })
    // Once is enough.
    at.manager.adopt([{ url: WORK, chapters: [`${WORK}/1`] }])
    expect(told).toBe(1)
  })
})

describe('a half chapter that version 1.9.3 left in the library', () => {
  /** The list of downloads and a chapter folder as that version wrote them. */
  const left = (job: Record<string, unknown>, files: string[]): string => {
    const dir = folder()
    const chapter = join(dir, 'root', 'Work', 'Chapter 3')
    mkdirSync(chapter, { recursive: true })
    for (const file of files) writeFileSync(join(chapter, file), 'old')
    writeFileSync(join(dir, 'source-downloads.json'), JSON.stringify({ version: 1, jobs: [{ id: 'old-1', sourceId: 'hazelwood', seriesTitle: 'Work', chapterTitle: 'Chapter 3', chapterUrl: `${WORK}/3`, number: 3, maxRealNumber: 9, folder: null, error: 'offline', status: 'error', pagesTotal: 4, pagesDone: 2, createdAt: 1, updatedAt: 2, ...job }] }))
    return dir
  }
  const names = (at: ReturnType<typeof queue>): string[] => readdirSync(at.series).filter((name) => !name.startsWith('.')).sort()

  it('is replaced by the whole one when it is tried again', async () => {
    const at = queue({ dir: left({}, ['001.jpg', '002.png']) })
    at.manager.retry(['old-1'])
    await at.settled()
    expect(names(at)).toEqual(['Chapter 3'])
    expect(readdirSync(join(at.series, 'Chapter 3')).filter((name) => name.endsWith('.jpg'))).toHaveLength(4)
    expect(at.discarded).toEqual([join(at.series, 'Chapter 3')])
  })
  it('also when the site is silent at the first try, and the app is closed in between', async () => {
    const dir = left({}, ['001.jpg', '003.jpg'])
    const first = queue({ dir, chapterPages: async () => ({ ok: false, message: 'x', error: 'offline' }) })
    first.manager.retry(['old-1'])
    await until(() => first.manager.list()[0].waitsFor === 'answer')
    first.manager.quit()
    const second = queue({ dir })
    await second.settled()
    expect(names(second)).toEqual(['Chapter 3'])
  })
  it('also when that version was closed in the middle: its pages were written while the job ran', async () => {
    const now = Date.now()
    const at = queue({ dir: left({ status: 'queued', pagesTotal: null, pagesDone: 0, error: null, createdAt: now - 60_000, updatedAt: now + 1000 }, ['001.jpg', '002.jpg', '004.jpg']) })
    await at.settled()
    expect(names(at)).toEqual(['Chapter 3'])
    expect(at.discarded).toHaveLength(1)
  })
  it('also when it was closed before the first page: the empty folder makes room', async () => {
    const at = queue({ dir: left({ status: 'running', pagesTotal: null, pagesDone: 0, error: null, createdAt: 10, updatedAt: 20 }, []) })
    await at.settled()
    expect(names(at)).toEqual(['Chapter 3'])
    expect(readdirSync(join(at.series, 'Chapter 3')).filter((name) => name.endsWith('.jpg'))).toHaveLength(4)
  })
  it('stays where it is when the Recycle Bin does not take it', async () => {
    const at = queue({ dir: left({}, ['001.jpg', '002.jpg']), discard: async () => { throw new Error('no bin on this drive') } })
    at.manager.retry(['old-1'])
    await at.settled()
    expect(names(at)).toEqual(['Chapter 3', 'Chapter 3 (2)'])
    expect(readdirSync(join(at.series, 'Chapter 3'))).toHaveLength(2)
  })
  it.each([
    ['a file of somebody else', {}, ['001.jpg', '002.jpg', 'notes.txt']],
    ['another number of pages than that job had saved', {}, ['001.jpg', '002.jpg', '003.jpg']],
    ['a whole chapter', { pagesDone: 4 }, ['001.jpg', '002.jpg', '003.jpg', '004.jpg']],
    ['pages that were there before the job', { status: 'queued', pagesTotal: null, pagesDone: 0, createdAt: Date.now() + 60_000, updatedAt: Date.now() + 90_000 }, ['001.jpg', '002.jpg']],
    ['a job that never began', { status: 'queued', pagesTotal: null, pagesDone: 0, createdAt: 5, updatedAt: 5 }, ['001.jpg']]
  ])('a folder with %s is not touched', async (_name, job, files) => {
    const at = queue({ dir: left(job, files) })
    at.manager.retry(['old-1'])
    await at.settled()
    expect(names(at)).toEqual(['Chapter 3', 'Chapter 3 (2)'])
    expect(readdirSync(join(at.series, 'Chapter 3')).sort()).toEqual(files)
    expect(at.discarded).toEqual([])
  })
  it('a chapter that was tried several times stands in the list once', () => {
    const job = (id: string, extra = {}) => ({ id, sourceId: 'hazelwood', seriesTitle: 'Work', chapterTitle: 'Chapter 3', chapterUrl: `${WORK}/3`, status: 'error', pagesTotal: 9, pagesDone: 3, createdAt: 10, updatedAt: 20, ...extra })
    const jobs = normalizeDownloadJobs({ version: 1, jobs: [job('a', { pagesDone: 5 }), job('b', { createdAt: 30, updatedAt: 40 }), job('c', { chapterUrl: `${WORK}/4` })] })
    expect(jobs.map((entry) => entry.id)).toEqual(['a', 'c'])
  })
})

describe('many chapters', () => {
  it('that failed all stay, however many they are', async () => {
    const at = queue({ chapterPages: async () => ({ ok: false, message: 'x', error: 'human-check' }) })
    expect(at.manager.enqueueAll(Array.from({ length: 1345 }, (_, index) => request(index + 1)))).toBe(1345)
    await at.settled()
    expect(at.manager.list()).toHaveLength(1345)
    expect(new SourceDownloadManager({ directory: at.dir, getRoot: () => null, chapterPages: async () => ({ ok: true, images: [] }), fetchImage: async () => null }).list()).toHaveLength(1345)
  })
  it('are cancelled, or cleared away, in one go', async () => {
    let told = 0
    const at = queue({ onJobs: () => { told++ }, chapterPages: () => new Promise(() => {}) })
    at.manager.enqueueAll(Array.from({ length: 1200 }, (_, index) => request(index + 1)))
    await until(() => at.manager.list()[0].status === 'running')
    told = 0
    // The running one and all that wait.
    expect(at.manager.cancel(at.manager.list().map((job) => job.id))).toBe(1200)
    expect(told).toBeLessThan(3)
    expect(at.manager.list().length).toBeLessThan(2)
  })
  it('are written and announced once, not once for each', async () => {
    let told = 0
    const at = queue({ onJobs: () => { told++ }, chapterPages: () => new Promise(() => {}) })
    told = 0
    expect(at.manager.enqueueAll(Array.from({ length: 800 }, (_, index) => request(index + 1)))).toBe(800)
    expect(told).toBeLessThan(4)
    expect(at.manager.enqueueAll([request(1), request(2)])).toBe(0)
    expect(at.manager.list()).toHaveLength(800)
  })
  it('are counted together, also those the list has let go of', async () => {
    const at = queue()
    const counted = (work = WORK): number => at.manager.list().filter((job) => job.status === 'done' && job.workUrl === work).reduce((sum, job) => sum + 1 + (job.more ?? 0), 0)
    at.manager.enqueueAll(Array.from({ length: 70 }, (_, index) => request(index + 1)))
    await at.settled()
    expect([at.manager.list().length, counted()]).toEqual([30, 70])
    // Another work goes through: the first one is still told whole, as long as one of its chapters is on the list.
    at.manager.enqueueAll(Array.from({ length: 20 }, (_, index) => request(index + 1, { seriesTitle: 'Other', workUrl: `${WORK}-2`, chapterUrl: `${WORK}-2/${index + 1}` })))
    await at.settled()
    expect([counted(), counted(`${WORK}-2`)]).toEqual([70, 20])
    expect(new SourceDownloadManager({ directory: at.dir, getRoot: () => null, chapterPages: async () => ({ ok: true, images: [] }), fetchImage: async () => null }).list().reduce((sum, job) => sum + 1 + (job.more ?? 0), 0)).toBe(90)
  })
  it('a site that refuses is left alone after three, and all of them can be tried again', async () => {
    let down = true
    let asked = 0
    const at = queue({ chapterPages: async (_id, url) => { asked++; return down ? { ok: false, message: 'The site had a problem.', error: 'server' } : { ok: true, images: pagesOf(url) } } })
    at.manager.enqueueAll(Array.from({ length: 60 }, (_, index) => request(index + 1)))
    await at.settled()
    expect(asked).toBe(3)
    // None of them left the list without a word.
    expect(at.manager.list()).toHaveLength(60)
    expect(at.manager.list()[59].error).toMatch(/Not tried/)
    down = false
    expect(at.manager.retry(at.manager.list().map((job) => job.id))).toBe(60)
    await at.settled()
    expect(readdirSync(at.series)).toHaveLength(60)
    // The list keeps the last thirty; the disk knows them all.
    expect(at.manager.list()).toHaveLength(30)
    expect(await at.saved.list(WORK)).toHaveLength(60)
  })
  it('a locked chapter is no reason to stop', async () => {
    const at = queue({ chapterPages: async (_id, url) => (Number(url.split('/').pop()) <= 4 ? { ok: true, images: [] } : { ok: true, images: pagesOf(url) }) })
    at.manager.enqueueAll([1, 2, 3, 4, 5].map((number) => request(number)))
    await at.settled()
    expect(at.manager.list().map((job) => job.status)).toEqual(['error', 'error', 'error', 'error', 'done'])
  })
})

describe('a virus scanner that holds fresh files', () => {
  /** For `ms` after it was tried first, nobody may give a file that `isHeld` its name. */
  const scanner = (isHeld: (path: string) => boolean, ms: number, code = 'EPERM'): void => {
    const { rename } = fsp
    const since = new Map<string, number>()
    vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
      const path = String(from)
      if (!since.has(path)) since.set(path, Date.now())
      if (isHeld(path) && Date.now() - since.get(path)! < ms) throw Object.assign(new Error(`${code}: rename '${path}'`), { code })
      return rename(from, to)
    })
  }
  it('costs no chapter when it lets go after a moment', async () => {
    scanner((path) => /00[13]\.jpg\.tmp$/.test(path), 100)
    const at = queue()
    at.manager.enqueueAll([1, 2, 3, 4, 5].map((number) => request(number)))
    await at.settled()
    expect(at.manager.list().map((job) => job.error ?? job.status)).toEqual(Array(5).fill('done'))
    expect(readdirSync(join(at.series, 'Chapter 5')).filter((name) => name.endsWith('.jpg'))).toHaveLength(4)
  })
  it('that never lets go of one is named, and the chapters after it are tried', async () => {
    let chapter = ''
    scanner((path) => path.startsWith(chapter) && path.endsWith('002.jpg.tmp'), 60_000)
    const at = queue({ chapterPages: async (_id, url) => { chapter = Number(url.split('/').pop()) <= 3 ? join(at.dir, 'root') : 'nothing'; return { ok: true, images: pagesOf(url) } } })
    at.manager.enqueueAll([1, 2, 3, 4, 5].map((number) => request(number)))
    await at.settled()
    // It says what is wrong: the app may write there very well.
    const held = 'A virus scanner or another program has the new files open. Try again.'
    expect(at.manager.list().map((job) => job.error ?? job.status)).toEqual([held, held, held, 'done', 'done'])
    vi.restoreAllMocks()
    at.manager.retry(at.manager.list().map((job) => job.id))
    await at.settled()
    expect(readdirSync(at.series).sort()).toEqual([1, 2, 3, 4, 5].map((number) => `Chapter ${number}`))
  })
  it('is not blamed for a drive that fails', async () => {
    scanner((path) => path.endsWith('.jpg.tmp'), 60_000, 'EIO')
    const at = queue()
    await at.manager.enqueue(request(1))
    await at.settled()
    expect(at.manager.list()[0].error).toBe('This chapter could not be written to the drive. Try again.')
  })
  it('a folder nobody may write into is something else, and ends the queue as before', async () => {
    const { writeFile } = fsp
    vi.spyOn(fsp, 'writeFile').mockImplementation(async (path, ...rest) => { if (/\.jpg\.tmp$/.test(String(path))) throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); return writeFile(path, ...rest) })
    const at = queue()
    at.manager.enqueueAll([1, 2, 3, 4, 5].map((number) => request(number)))
    await at.settled()
    const [first, , , fourth] = at.manager.list()
    expect([first.error, fourth.error]).toEqual(['Manga Shelf may not write into your download folder. Choose another folder.', 'Not tried. Manga Shelf may not write into your download folder. Choose another folder.'])
  })
})

describe('a drive that was chosen as the folder for downloads', () => {
  it('takes chapters, although Windows refuses to make a drive', async () => {
    const at = queue()
    mkdirSync(join(at.dir, 'root'))
    const { mkdir } = fsp
    // What Windows answers for "E:\\", though the drive is there.
    vi.spyOn(fsp, 'mkdir').mockImplementation(async (path, ...rest) => { if (String(path) === join(at.dir, 'root')) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return mkdir(path, ...rest) })
    await at.manager.enqueue(request(1))
    await at.settled()
    expect(at.manager.list().map((job) => job.error ?? job.status)).toEqual(['done'])
    expect(readdirSync(at.series)).toEqual(['Chapter 1'])
  })
})

describe('without a connection', () => {
  const silent = { ok: false as const, message: 'The site could not be reached.', error: 'offline' as const }
  /** A site that can go away, and what it was asked for. */
  function shaky(options: Partial<SourceDownloadManagerOptions> & { dir?: string } = {}) {
    const site = { gone: true, asked: [] as string[], pictures: [] as string[] }
    const at = queue({
      restMs: 10,
      chapterPages: async (_id, url) => { site.asked.push(url); return site.gone ? silent : { ok: true, images: pagesOf(url) } },
      // As the line of pictures passes on what the network says.
      fetchImage: async (url) => { site.pictures.push(url); if (site.gone) throw new TypeError('net::ERR_INTERNET_DISCONNECTED'); return jpeg() },
      ...options
    })
    return Object.assign(at, { site })
  }
  const states = (at: { manager: SourceDownloadManager }): string[] => [...new Set(at.manager.list().map((job) => job.status))]
  const numbers = (count: number): SourceDownloadRequest[] => Array.from({ length: count }, (_, index) => request(index + 1))

  it('nothing fails: what waits goes on by itself when the connection is back', async () => {
    const at = shaky()
    at.manager.enqueueAll(numbers(12))
    // Every chapter was asked for in vain, some more than once.
    await until(() => at.site.asked.length > 14)
    expect(at.manager.list().filter((job) => job.status === 'error')).toEqual([])
    // One line says what it waits for, not twelve.
    await until(() => at.manager.list()[0].waitsFor === 'answer')
    expect(at.manager.list().filter((job) => job.waitsFor)).toHaveLength(1)
    at.site.gone = false
    await at.settled()
    expect(states(at)).toEqual(['done'])
    expect(at.manager.list().some((job) => job.waitsFor)).toBe(false)
    expect(readdirSync(at.series)).toHaveLength(12)
  })
  it('a chapter that broke off in the middle keeps its pages and goes on with the missing ones', async () => {
    let once = true
    const at = shaky({ fetchImage: async (url) => { at.site.pictures.push(url); if (at.site.gone) throw new TypeError('net::ERR_NETWORK_CHANGED'); if (once && url.endsWith('/1/2.jpg')) { once = false; at.site.gone = true } return jpeg() } })
    at.site.gone = false
    at.manager.enqueueAll(numbers(3))
    await until(() => at.site.gone && at.site.asked.length > 3)
    expect(states(at)).not.toContain('error')
    const here = at.site.pictures.length
    at.site.gone = false
    at.site.pictures.length = 0
    await until(() => at.manager.list()[0].status === 'done' || at.site.gone)
    at.site.gone = false
    await at.settled()
    expect(states(at)).toEqual(['done'])
    expect(here).toBeGreaterThan(1)
    // The two that were here are not asked for again.
    expect(at.site.pictures.filter((url) => url.endsWith('/1/1.jpg'))).toEqual([])
  })
  it('also when the app is started before the connection is there', async () => {
    const before = shaky()
    before.manager.enqueueAll(numbers(5))
    await until(() => before.site.asked.length > 5)
    before.manager.quit()
    const at = shaky({ dir: before.dir })
    await until(() => at.site.asked.length > 5)
    expect(states(at)).not.toContain('error')
    at.site.gone = false
    await at.settled()
    expect(states(at)).toEqual(['done'])
  })
  it('a site that is silent is asked for one chapter now and then, and less and less often', async () => {
    const times: number[] = []
    const at = queue({ restMs: 20, chapterPages: async () => { times.push(Date.now()); return silent } })
    at.manager.enqueueAll(numbers(50))
    await until(() => times.length >= 5)
    at.manager.quit()
    const gaps = times.slice(1).map((time, index) => time - times[index])
    expect(gaps[0]).toBeGreaterThanOrEqual(18)
    expect(gaps[3]).toBeGreaterThan(gaps[0] * 3)
  })
  it('while one site is silent the chapters of another arrive', async () => {
    const at = queue({ restMs: 60_000, chapterPages: async (id, url) => (id === 'hazelwood' ? silent : { ok: true, images: pagesOf(url) }) })
    at.manager.enqueueAll([request(1), request(2), request(1, { sourceId: 'inkwell', chapterUrl: 'https://other.test/1', workUrl: 'https://other.test' })])
    await until(() => at.manager.list()[2].status === 'done')
    expect(at.manager.list().map((job) => job.status)).toEqual(['queued', 'queued', 'done'])
    at.manager.quit()
  })
  it('one page that hangs is not the site: the others arrive, and it alone fails', async () => {
    const at = queue({ restMs: 5, chapterPages: async (_id, url) => (url.endsWith('/2') ? { ok: false, message: 'The site took too long.', error: 'timeout' } : { ok: true, images: pagesOf(url) }) })
    at.manager.enqueueAll(numbers(6))
    await at.settled()
    expect(at.manager.list().map((job) => job.status)).toEqual(['done', 'error', 'done', 'done', 'done', 'done'])
    expect(at.manager.list()[1].error).toBe('The site took too long.')
  })
  it.each([
    ['nobody answers', () => new LookupError('offline'), 'answer'], ['their server has too much to do', () => new LookupError('rate-limited'), 'pause'],
    ['the site sends words in their place', () => new NoPicture(), 'pictures']
  ] as const)('pictures that do not come for a while cost no chapter, though the pages of the site answer: %s', async (_name, trouble, waitsFor) => {
    let broken = false
    const asked: string[] = []
    const at = queue({ restMs: 10, fetchImage: async (url) => { asked.push(url); if (broken) throw trouble(); return jpeg() } })
    at.manager.enqueueAll(numbers(40))
    await until(() => readdirSync(at.dir).includes('root') && at.manager.list().filter((job) => job.status === 'done').length >= 5)
    broken = true
    asked.length = 0
    await until(() => at.manager.list().some((job) => job.waitsFor === waitsFor))
    // Several rests go by, each longer than the one before.
    await new Promise((done) => setTimeout(done, 400))
    expect(at.manager.list().filter((job) => job.status === 'error')).toEqual([])
    // The chapter that broke off in the middle, and then one picture now and then.
    expect(asked.length).toBeLessThan(25)
    broken = false
    await at.settled()
    expect(states(at)).toEqual(['done'])
    expect(readdirSync(at.series)).toHaveLength(40)
  })
  it('a single chapter goes on after a rest as well, with the pages it has', async () => {
    let gone = false
    const came: string[] = []
    // Its list of pages is still known, so the site itself seems to answer.
    const at = queue({ restMs: 10, chapterPages: async (_id, url) => ({ ok: true, images: pagesOf(url, 12) }), fetchImage: async (url) => { if (came.length >= 5 && !came.includes('back')) gone = true; if (gone) throw new LookupError('offline'); came.push(url); return jpeg() } })
    await at.manager.enqueue(request(8))
    await until(() => at.manager.list()[0].waitsFor === 'answer')
    await new Promise((done) => setTimeout(done, 150))
    expect(at.manager.list()[0].status).not.toBe('error')
    const here = came.length
    came.push('back')
    gone = false
    await at.settled()
    expect(at.manager.list()[0].status).toBe('done')
    expect(here).toBeGreaterThanOrEqual(5)
    // Only what was missing, and one page to see whether the site is back.
    expect(came.length - here - 1).toBeLessThanOrEqual(12 - here + 1)
  })
  it.each([1, 6])('one page that never comes fails its chapter alone, and does not wait for ever: %i in the queue', async (count) => {
    const at = queue({ restMs: 5, fetchImage: async (url) => { if (url.endsWith('/1/3.jpg')) throw new LookupError('timeout'); return jpeg() } })
    at.manager.enqueueAll(numbers(count))
    await at.settled()
    expect(at.manager.list().map((job) => job.status)).toEqual(['error', ...Array(count - 1).fill('done')])
    expect(at.manager.list()[0]).toMatchObject({ error: 'The site took too long to answer.', pagesDone: 3, pagesTotal: 4 })
  })
  it('a line that breaks again and again costs no chapter', async () => {
    let asked = 0
    let gone = 0
    // Every ninth request for a picture finds no connection, and then the next page does not either.
    const at = queue({
      restMs: 2,
      chapterPages: async (_id, url) => (gone-- > 0 ? silent : { ok: true, images: pagesOf(url) }),
      fetchImage: async () => { if (++asked % 9 === 0) { gone = 2; throw new LookupError('offline') } return jpeg() }
    })
    at.manager.enqueueAll(numbers(25))
    await at.settled()
    expect(states(at)).toEqual(['done'])
    expect(readdirSync(at.series)).toHaveLength(25)
  })
  it('a site that asked for a pause gets one, and then the chapters go on', async () => {
    let busy = true
    const at = queue({ restMs: 5, chapterPages: async (_id, url) => (busy ? { ok: false, message: 'Too many requests.', error: 'rate-limited' } : { ok: true, images: pagesOf(url) }) })
    at.manager.enqueueAll(numbers(4))
    await until(() => at.manager.list().some((job) => job.waitsFor === 'pause'))
    busy = false
    await at.settled()
    expect(states(at)).toEqual(['done'])
  })
  it('a site under repair is waited for like one that is silent', async () => {
    let repair = true
    const at = queue({ restMs: 5, chapterPages: async (_id, url) => (repair ? { ok: false, message: 'Down.', error: 'down' } : { ok: true, images: pagesOf(url) }) })
    at.manager.enqueueAll(numbers(4))
    await until(() => at.manager.list().some((job) => job.waitsFor === 'answer'))
    repair = false
    await at.settled()
    expect(states(at)).toEqual(['done'])
  })
  it('nobody has to wait for the end of a rest: a chapter that is asked for now is tried now', async () => {
    const at = shaky({ restMs: 60_000 })
    at.manager.enqueueAll(numbers(2))
    await until(() => at.manager.list()[0].waitsFor === 'answer')
    at.site.gone = false
    await at.manager.enqueue(request(3))
    await at.settled()
    expect(states(at)).toEqual(['done'])
  })
  it.each(['pictures', 'pages'] as const)('a chapter whose %s take for ever is gone at once when it is cancelled, and the next one begins', async (slow) => {
    const never = (signal?: AbortSignal): Promise<never> => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new LookupError('cancelled'))))
    const at = queue({
      chapterPages: async (_id, url) => (slow === 'pages' && url.endsWith('/1') ? never() : { ok: true, images: pagesOf(url) }),
      fetchImage: async (url, options) => (slow === 'pictures' && /\/1\/[234]\.jpg/.test(url) ? never(options?.signal) : jpeg())
    })
    at.manager.enqueueAll(numbers(2))
    await until(() => (slow === 'pages' ? at.manager.list()[0].status === 'running' : at.manager.list()[0].pagesDone === 1))
    const from = Date.now()
    at.manager.cancel([at.manager.list()[0].id])
    await until(() => at.manager.list().length === 1)
    expect(Date.now() - from).toBeLessThan(1000)
    await at.settled()
    expect(at.manager.list().map((job) => [job.chapterTitle, job.status])).toEqual([['Chapter 2', 'done']])
    await until(() => readdirSync(at.series).length === 1)
  })
  it('the only chapter of a work that is cancelled leaves no empty folder', async () => {
    const at = queue({ fetchImage: async (url, options) => (url.endsWith('/1.jpg') ? jpeg() : new Promise((_, reject) => options?.signal?.addEventListener('abort', () => reject(new LookupError('cancelled'))))) })
    await at.manager.enqueue(request(1))
    await until(() => at.manager.list()[0].pagesDone === 1)
    expect(existsSync(at.series)).toBe(true)
    at.manager.cancel(at.manager.list().map((job) => job.id))
    await until(() => !existsSync(at.series))
    // The folder for downloads itself stays, and so does a work's folder with anything in it.
    expect(existsSync(join(at.dir, 'root'))).toBe(true)
  })
  it('what waits can be cancelled', async () => {
    const at = shaky()
    at.manager.enqueueAll(numbers(3))
    await until(() => at.manager.list()[0].waitsFor === 'answer')
    at.manager.cancel(at.manager.list().map((job) => job.id))
    await until(() => at.manager.list().length === 0)
  })
})

describe('the folder for downloads', () => {
  const FIVE = [1, 2, 3, 4, 5].map((number) => request(number))
  /** A file stands where the folder should be: nothing can be written there, as on a drive that is gone. */
  function blocked(options: Partial<SourceDownloadManagerOptions> = {}) {
    const dir = folder()
    writeFileSync(join(dir, 'taken'), '')
    const place = { root: join(dir, 'taken') as string | null }
    const at = queue({ dir, getRoot: () => place.root, ...options })
    return Object.assign(at, { place, troubles: () => at.manager.list().map((job) => !!job.folderTrouble) })
  }
  it('another one is chosen: what could not be written goes on there by itself, what the site refused does not', async () => {
    const at = blocked({ chapterPages: async (_id, url) => (url.endsWith('/9') ? { ok: false, message: 'This chapter is locked on its site.', error: 'locked' } : { ok: true, images: pagesOf(url) }) })
    at.manager.enqueueAll([request(9), ...FIVE])
    await at.settled()
    // The last two were not even tried, because of the three before them.
    expect(at.troubles()).toEqual([false, true, true, true, true, true])
    at.place.root = join(at.dir, 'other')
    expect(at.manager.folderChanged()).toBe(5)
    await at.settled()
    expect(at.manager.list().map((job) => job.status)).toEqual(['error', 'done', 'done', 'done', 'done', 'done'])
    expect(readdirSync(join(at.dir, 'other', 'Work'))).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4', 'Chapter 5'])
    expect(at.troubles()).not.toContain(true)
  })
  it('none is chosen: that is said, and it goes on once there is one, also after a new start', async () => {
    const at = blocked()
    at.place.root = null
    at.manager.enqueueAll(FIVE)
    await at.settled()
    expect(at.manager.list()[0].error).toBe('No download folder has been chosen yet.')
    at.manager.quit()
    const later = queue({ dir: at.dir })
    expect(later.manager.list().map((job) => [job.status, job.folderTrouble])).toEqual(FIVE.map(() => ['error', true]))
    expect(later.manager.folderChanged()).toBe(5)
    await later.settled()
    expect(readdirSync(later.series)).toHaveLength(5)
  })
  it('another one is chosen while a chapter is on its way: it goes on there, however late the one before gives up', async () => {
    let give = (): void => {}
    const held = new Promise<void>((done) => { give = done })
    const at = blocked({ chapterPages: async (_id, url) => { await held; return { ok: true, images: pagesOf(url) } } })
    await at.manager.enqueue(request(1))
    await until(() => at.manager.list()[0].status === 'running')
    at.place.root = join(at.dir, 'other')
    at.manager.folderChanged()
    give()
    await at.settled()
    expect(at.manager.list()[0]).toMatchObject({ status: 'done', folder: join(at.dir, 'other', 'Work', 'Chapter 1') })
  })
  it('nothing is left behind in the one before', async () => {
    let broken = true
    const at = blocked({ fetchImage: async (url) => (broken && url.endsWith('/3.jpg') ? page : jpeg()) })
    at.place.root = join(at.dir, 'first')
    await at.manager.enqueue(request(5))
    await at.settled()
    expect(readdirSync(join(at.dir, 'first', 'Work'))).toEqual([expect.stringMatching(/^\.part-/)])
    expect(at.troubles()).toEqual([false])
    broken = false
    at.place.root = join(at.dir, 'second')
    at.manager.retry([at.manager.list()[0].id])
    await at.settled()
    expect(readdirSync(join(at.dir, 'second', 'Work', 'Chapter 5')).filter((name) => name.endsWith('.jpg'))).toHaveLength(4)
    await until(() => !existsSync(join(at.dir, 'first', 'Work')))
  })
})

describe('the folder of a work with a long name', () => {
  // Its 80th letter is a space: a real work, like 16 of 300 looked at on Inkwell.
  const LONG = 'Saikyou no Maou ni Kitaerareta Yuusha, Isekai Kikansha-tachi no Gakuen de Musou Suru'
  const CUT = 'Saikyou no Maou ni Kitaerareta Yuusha, Isekai Kikansha-tachi no Gakuen de Musou'
  it.each([
    [LONG, CUT], [`${'a'.repeat(79)}. And more`, 'a'.repeat(79)], [`${'a'.repeat(76)} ...and more`, 'a'.repeat(76)], [`${'ا'.repeat(79)} تكملة`, 'ا'.repeat(79)],
    // Cut in the middle of one sign, half of it would be left.
    [`${'a'.repeat(79)}\u{1F431} cat`, 'a'.repeat(79)], [`${'a'.repeat(78)}\u{1F431} cat`, `${'a'.repeat(78)}\u{1F431}`],
    ['One Piece.', 'One Piece'], ['Re:Zero / "x"', 'Re Zero x'], ['nul', 'Series'], ['...', 'Series'], [`con${' '.repeat(90)}x`, 'con x']
  ])('is one that Windows can handle: %s', (title, name) => expect(safeFolderName(title, 'Series')).toBe(name))

  it('chapters in the folder older versions made are still read, new ones go into the tidy one', async () => {
    const dir = folder()
    const old = join(dir, 'root', `${CUT} `, 'Chapter 1')
    mkdirSync(old, { recursive: true })
    const note = { version: 1, sourceId: 'hazelwood', workUrl: WORK, workTitle: LONG, chapterUrl: `${WORK}/1`, chapterTitle: 'Chapter 1', pages: pagesOf(`${WORK}/1`) }
    writeFileSync(join(old, '.manga-shelf.json'), JSON.stringify(note))
    for (const page of [1, 2, 3, 4]) writeFileSync(join(old, `00${page}.jpg`), jpeg(7).bytes)
    writeFileSync(join(dir, 'saved-chapters.json'), JSON.stringify({ version: 1, chapters: [{ sourceId: 'hazelwood', workUrl: WORK, chapterUrl: `${WORK}/1`, folder: old }] }))
    // One was in the middle when the app was closed for the update.
    const part = join(dir, 'root', `${CUT} `, '.part-half-1')
    mkdirSync(part)
    writeFileSync(join(dir, 'source-downloads.json'), JSON.stringify({ version: 2, jobs: [{ ...request(2, { seriesTitle: LONG }), id: 'half-1', part, status: 'running', pagesTotal: 4, pagesDone: 1, folder: null, error: null, createdAt: 1, updatedAt: 2 }] }))
    const at = queue({ dir })
    await at.settled()
    expect(readdirSync(join(dir, 'root')).sort()).toEqual([CUT, `${CUT} `])
    expect([readdirSync(join(dir, 'root', CUT)), readdirSync(join(dir, 'root', `${CUT} `))]).toEqual([['Chapter 2'], ['Chapter 1']])
    const saved = new SavedChapters(dir)
    expect((await saved.list(WORK)).map((entry) => entry.folder)).toEqual([old, join(dir, 'root', CUT, 'Chapter 2')])
    expect((await saved.picture((await saved.pages(`${WORK}/1`))![0]))?.bytes[3]).toBe(7)
  })
  it('a second copy of a chapter does not take the place of the one that is known', async () => {
    const at = queue()
    await at.manager.enqueue(request(1))
    await at.settled()
    const [first, second] = [join(at.series, 'Chapter 1'), join(at.series, 'Chapter 1 (2)')]
    cpSync(first, second, { recursive: true })
    const saved = new SavedChapters(at.dir)
    expect((await saved.learn(second))?.folder).toBe(first)
    expect((await saved.list(WORK)).map((entry) => entry.folder)).toEqual([first])
    // Once the first is gone, the other one counts.
    rmSync(first, { recursive: true })
    expect((await saved.learn(second))?.folder).toBe(second)
    expect((await saved.list(WORK)).map((entry) => entry.folder)).toEqual([second])
  })
})

describe('what a chapter folder is called', () => {
  it.each([
    ['828 - 1 & 2', 828, /^Chapter 828 - 1 & 2$/], ['12 - 3 أيام', 12, /^Chapter 12 - 3/], ['Chapter 83 - Vol2 Ch3', 83, /^Chapter 83\b/],
    ['0B - A name', 0, /^Chapter 0 - 0B - A name$/], ['Chapter 1044', 1044, /^Chapter 1044$/], ['الفصل 7', 7, /^Chapter 7 - الفصل 7$|^الفصل 7$/]
  ])('%s', (title, number, expected) => {
    const name = chapterFolderName(title, number, 1100)
    expect(name).toMatch(expected)
    // The download folder has to read the same chapter in it.
    expect(parseDownloadChapterName(name)?.number).toBe(number)
  })
  it('an extra stands right after the chapter it came with', () => {
    const name = chapterFolderName('Side story', null, 200, 12)
    const number = Number(/^Chapter ([\d.]+) - Side story$/.exec(name)?.[1])
    expect(number).toBeGreaterThan(12)
    expect(number).toBeLessThan(12.5)
  })
})

describe('what went wrong is a sentence', () => {
  it.each([
    [new LookupError('offline'), /connection/], [new LookupError('human-check'), /prove they are human/], [Object.assign(new Error('x'), { code: 'ENOSPC' }), /drive.*full/],
    [Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }), /download folder is not there/], [new Error('boom'), /Try again/],
    [Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }), /may not write.*another folder/]
  ])('%s', (error, expected) => expect(downloadProblem(error)).toMatch(expected))
})

describe('the chapters on disk', () => {
  it('are read from there, with their addresses, also when the site is gone', async () => {
    const at = queue()
    await at.manager.enqueue(request(5))
    await at.settled()
    // Another start of the app, without the site.
    const saved = new SavedChapters(at.dir)
    const service = new SourceService({ connectors: [], saved })
    const pages = await service.chapterPages('hazelwood', `${WORK}/5`)
    expect(pages).toEqual({ ok: true, value: { chapterUrl: `${WORK}/5`, images: pagesOf(`${WORK}/5`) } })
    expect(service.webImageHosts()).toContain('img.site.test')
    const picture = await service.webImageResponse(pagesOf(`${WORK}/5`)[1])
    expect([picture!.status, picture!.headers.get('content-type'), (await picture!.arrayBuffer()).byteLength]).toEqual([200, 'image/jpeg', 6])
    // Downloading it again asks the site, not the disk: for the pages, and for each of them.
    expect((await service.fetchImageBytes(pagesOf(`${WORK}/5`)[1]))?.bytes).toHaveLength(6)
    expect(await service.fetchImageBytes(pagesOf(`${WORK}/5`)[1], RANK.download)).toBeNull()
    expect(await service.chapterPages('hazelwood', `${WORK}/5`, { fresh: true })).toMatchObject({ ok: false })
  })
  it('count only while their folder is there and whole', async () => {
    const at = queue()
    at.manager.enqueueAll([request(1), request(2)])
    await at.settled()
    rmSync(join(at.series, 'Chapter 1'), { recursive: true })
    expect((await at.saved.list()).map((entry) => entry.chapterUrl)).toEqual([`${WORK}/2`])
    expect(await Promise.all([1, 2, 3].map((n) => at.saved.isHere(`${WORK}/${n}`)))).toEqual([false, true, false])
    rmSync(join(at.series, 'Chapter 2', '003.jpg'))
    expect(await at.saved.pages(`${WORK}/2`)).toBeNull()
  })
  it('are read from their upscaled pages once those are there, and from the first ones when they are gone', async () => {
    const at = queue()
    await at.manager.enqueue(request(4))
    await at.settled()
    const better = join(at.dir, 'upscaled')
    mkdirSync(better)
    for (const name of ['001.jpg', '002.jpg', '003.jpg']) writeFileSync(join(better, name), Buffer.from([0xff, 0xd8, 0xff, 9]))
    at.saved.upscaled(`${WORK}/4`, better)
    const saved = new SavedChapters(at.dir)
    const second = async (): Promise<number> => { const pages = await saved.pages(`${WORK}/4`); return (await saved.picture(pages![1]))!.bytes[3] }
    // One page is missing, so the whole chapter stays as it was.
    expect(await second()).toBe(1)
    writeFileSync(join(better, '004.jpg'), Buffer.from([0xff, 0xd8, 0xff, 9]))
    expect(await second()).toBe(9)
    rmSync(better, { recursive: true })
    expect(await second()).toBe(1)
  })
  it('are known again on another computer by the note in their folder', async () => {
    const at = queue()
    await at.manager.enqueue(request(3))
    await at.settled()
    const fresh = new SavedChapters(folder())
    expect(await fresh.learn(join(at.series, 'Chapter 3'))).toEqual({ sourceId: 'hazelwood', workUrl: WORK, chapterUrl: `${WORK}/3`, folder: join(at.series, 'Chapter 3') })
    expect(await fresh.learn(at.dir)).toBeNull()
  })
  it('go along when their site moves', async () => {
    const at = queue()
    await at.manager.enqueue(request(3))
    await at.settled()
    at.saved.move('hazelwood', 'https://new.test/')
    expect(await at.saved.list('https://new.test/work/a')).toHaveLength(1)
    expect(await at.saved.pages('https://new.test/work/a/3')).toHaveLength(4)
  })
  it('go along from the addresses the site had before, and only from there', async () => {
    const at = queue()
    at.manager.enqueueAll([request(1), request(2), request(3), request(1, { sourceId: 'larkspur', chapterUrl: `${WORK}/other` }), request(9, { chapterUrl: 'https://pages.test/work/a/9' })])
    await at.settled()
    // Chapter 2 was saved from the new address as well.
    const twice = { ...at.saved.get(`${WORK}/2`)!, workUrl: 'https://new.test/work/a', chapterUrl: 'https://new.test/work/a/2' }
    at.saved.add(twice)
    at.saved.move('hazelwood', 'https://new.test', ['https://site.test', 'https://first.test'])
    const kept = new SavedChapters(at.dir)
    expect((await kept.list()).map((entry) => entry.chapterUrl).sort()).toEqual([
      'https://new.test/work/a/1', 'https://new.test/work/a/2', 'https://new.test/work/a/3', 'https://pages.test/work/a/9', `${WORK}/2`, `${WORK}/other`
    ])
    expect(kept.get('https://new.test/work/a/1')!.workUrl).toBe('https://new.test/work/a')
    expect(await kept.pages('https://new.test/work/a/1')).toHaveLength(4)
    const written = readFileSync(join(at.dir, 'saved-chapters.json'), 'utf8')
    kept.move('hazelwood', 'https://new.test', ['https://site.test', 'https://first.test'])
    expect(readFileSync(join(at.dir, 'saved-chapters.json'), 'utf8')).toBe(written)
  })
  it('and what is still to come goes along too: the one that runs, the ones that wait, and the ones that failed', async () => {
    let open = (): void => {}
    const gate = new Promise<void>((done) => { open = done })
    const asked: string[] = []
    const at = queue({
      restMs: 60_000,
      chapterPages: async (_id, url) => { asked.push(url); return url.startsWith('https://site.test') && !url.endsWith('/1') ? { ok: false, message: 'gone', error: 'offline' as const } : { ok: true, images: pagesOf(url) } },
      fetchImage: async () => { await gate; return jpeg() }
    })
    at.manager.enqueueAll([request(1), request(2), request(3)])
    await until(() => at.manager.list()[0].status === 'running' && at.manager.list()[0].pagesTotal === 4)
    at.manager.move('hazelwood', 'https://new.test', ['https://site.test'])
    expect(at.manager.list().map((job) => [job.chapterUrl, job.workUrl])).toEqual([1, 2, 3].map((number) => [`https://new.test/work/a/${number}`, 'https://new.test/work/a']))
    open()
    await at.settled()
    expect(at.manager.list().map((job) => job.status)).toEqual(['done', 'done', 'done'])
    expect(asked).toEqual([`${WORK}/1`, 'https://new.test/work/a/2', 'https://new.test/work/a/3'])
    expect((await at.saved.list('https://new.test/work/a')).map((entry) => entry.chapterUrl)).toHaveLength(3)
    expect(await at.saved.pages('https://new.test/work/a/1')).toHaveLength(4)
    expect(normalizeDownloadJobs(JSON.parse(readFileSync(join(at.dir, 'source-downloads.json'), 'utf8'))).every((job) => job.chapterUrl.startsWith('https://new.test/'))).toBe(true)
  })
  it('what failed because its site was gone is tried again at the new address, and nothing else', async () => {
    const at = queue({
      chapterPages: async (_id, url) => (url.endsWith('/9') ? { ok: false, message: 'This chapter is locked.', error: 'locked' as const }
        : url.startsWith('https://site.test') ? { ok: false, message: 'This site has another address now.', error: 'moved' as const } : { ok: true, images: pagesOf(url) })
    })
    at.manager.enqueueAll([9, 1, 2, 3, 4, 5].map((number) => request(number)))
    await at.settled()
    expect(at.manager.list().map((job) => job.status)).toEqual(Array.from({ length: 6 }, () => 'error'))
    // The app was closed in between.
    at.manager.quit()
    const later = queue({ dir: at.dir })
    later.manager.move('hazelwood', 'https://new.test', ['https://site.test'])
    await later.settled()
    expect(later.manager.list().map((job) => job.status)).toEqual(['error', 'done', 'done', 'done', 'done', 'done'])
    expect(later.manager.list()[0].error).toMatch(/locked/)
  })
  it('a site that was silent at its old address is asked at once at the new one', async () => {
    const at = queue({
      restMs: 60_000,
      chapterPages: async (_id, url) => (url.startsWith('https://site.test') ? { ok: false, message: 'gone', error: 'offline' as const } : { ok: true, images: pagesOf(url) })
    })
    await at.manager.enqueue(request(1))
    await until(() => at.manager.list()[0].waitsFor === 'answer')
    at.manager.move('hazelwood', 'https://new.test', ['https://site.test'])
    await at.settled()
    expect(at.manager.list()[0].status).toBe('done')
  })
  it('of a site that has closed nothing is waited for', async () => {
    const asked: string[] = []
    const at = queue({ chapterPages: async (_id, url) => { asked.push(url); return { ok: false, message: 'This site has closed.', error: 'closed' as const } } })
    at.manager.enqueueAll([1, 2, 3, 4, 5].map((number) => request(number)))
    await at.settled()
    expect(asked).toHaveLength(3)
    expect(at.manager.list()[0].error).toMatch(/has closed/)
    expect(downloadProblem(new LookupError('closed'))).toBe('The site has closed.')
  })
})

describe('a work of a site that the library does not know any more', () => {
  it('is told by the notes in its chapters: its name, and every chapter with the number its site gave it', async () => {
    const at = queue()
    at.manager.enqueueAll([
      request(3, { seriesTitle: 'Re:Zero / Silver', chapterTitle: '3 - مشروع' }), request(12.5, { seriesTitle: 'Re:Zero / Silver' }),
      request(null, { seriesTitle: 'Re:Zero / Silver', chapterTitle: 'Side story', chapterUrl: `${WORK}/side`, after: 12.5 }), request(1, { seriesTitle: 'Re:Zero / Silver' })
    ])
    await at.settled()
    // Another PC, whose list learned the folders by their notes.
    const saved = new SavedChapters(folder())
    for (const name of readdirSync(join(at.dir, 'root', 'Re Zero Silver'))) await saved.learn(join(at.dir, 'root', 'Re Zero Silver', name))
    const chapters = [
      { url: `${WORK}/side`, title: 'Side story', number: null, dateText: null }, { url: `${WORK}/12.5`, title: 'Chapter 12.5', number: 12.5, dateText: null },
      { url: `${WORK}/3`, title: '3 - مشروع', number: 3, dateText: null }, { url: `${WORK}/1`, title: 'Chapter 1', number: 1, dateText: null }
    ]
    expect(await workFromNotes(saved, WORK)).toMatchObject({ sourceId: 'hazelwood', url: WORK, title: 'Re:Zero / Silver', chapters })
    // Versions up to 1.9.5 did not write the number down. Then the name of the folder says it, unless it was made up there.
    const root = join(at.dir, 'root', 'Re Zero Silver')
    for (const name of readdirSync(root)) {
      const path = join(root, name, '.manga-shelf.json')
      const { number: _number, ...note } = JSON.parse(readFileSync(path, 'utf8'))
      writeFileSync(path, JSON.stringify(note))
    }
    expect(siteNumber(chapterFolderName('Side story', null, 200, 12), 'Side story').number).toBeNull()
    expect(((await workFromNotes(saved, WORK))!.chapters.filter((chapter) => chapter.title !== 'Side story'))).toMatchObject(chapters.slice(1))
    expect(await workFromNotes(saved, 'https://other.test/x')).toBeNull()
    // A site that moved since: the notes say the old address, the list knows the new one.
    saved.move('hazelwood', 'https://new.test/')
    expect((await workFromNotes(saved, 'https://new.test/work/a'))?.chapters.map((chapter) => chapter.url)).toContain('https://new.test/work/a/3')
  })
})

describe('a novel', () => {
  it('keeps its text without any folder', async () => {
    const texts: string[] = []
    const at = queue({ getRoot: () => null, saveText: (_id, url) => { texts.push(url); return Promise.resolve({ ok: true }) } })
    await at.manager.enqueue(request(1))
    await at.settled()
    expect(at.manager.list()[0]).toMatchObject({ status: 'done', folder: null })
    expect(texts).toEqual([`${WORK}/1`])
    expect(await at.saved.list(WORK)).toEqual([{ sourceId: 'hazelwood', workUrl: WORK, chapterUrl: `${WORK}/1`, folder: null }])
    expect(existsSync(join(at.dir, 'root'))).toBe(false)
  })
  it('is not called saved when its text could not be written', async () => {
    const dir = folder()
    mkdirSync(join(dir, 'novel-texts'))
    // Nothing can be written there, as on a drive that is full.
    writeFileSync(join(dir, 'novel-texts', 'saved'), '')
    const texts = new SiteTexts(join(dir, 'novel-texts'))
    let asked = 0
    const connector = { info: { id: 'larkspur', name: 'K', baseUrl: 'https://larkspur.example', language: 'ar', hasSearch: true, novels: true }, imageHostSuffixes: [], novelChapter: async () => { asked++; return { title: 'T', blocks: [{ k: 'p', t: 'Hello.' }], lang: null, dir: 'ltr' } } }
    const service = new SourceService({ connectors: [connector as never], texts })
    const at = queue({ dir, saveText: (id, url) => service.novelChapter(id, url, { pin: true }) })
    at.manager.enqueueAll(Array.from({ length: 9 }, (_, index) => request(index + 1, { sourceId: 'larkspur' })))
    await at.settled()
    expect(at.manager.list().map((job) => job.status)).toEqual(Array(9).fill('error'))
    expect(at.manager.list()[0].error).toBe('This chapter could not be written to the drive. Try again.')
    // The site is not asked for the other six in vain.
    expect(asked).toBe(3)
    expect(await at.saved.list(WORK)).toEqual([])
    // Only reading it goes on as if nothing had happened.
    expect(await service.novelChapter('larkspur', `${WORK}/1`)).toMatchObject({ ok: true })
  })
})

describe('a site with comics and novels', () => {
  /** Chapter 1 is text, the others are pictures; `asked` says what the site was asked. */
  const both = (options: Parameters<typeof queue>[0] = {}) => {
    const asked: string[] = []
    const at = queue({
      saveText: (_id, url, novel) => { if (!novel) return null; asked.push(`text ${url}`); return Promise.resolve({ ok: true }) },
      chapterPages: async (_id, url) => { asked.push(`pages ${url}`); return url.endsWith('/1') ? { ok: true, images: [], text: true } : { ok: true, images: pagesOf(url) } },
      ...options
    })
    return { ...at, asked }
  }
  it('a chapter of a novel is asked for once, one of a comic as always', async () => {
    const at = both()
    expect(at.manager.enqueueAll([request(1, { novel: true }), request(2)])).toBe(2)
    await at.settled()
    expect(at.asked).toEqual([`text ${WORK}/1`, `pages ${WORK}/2`])
    expect(at.manager.list().map((job) => [job.status, job.novel, job.folder && 'folder'])).toEqual([['done', true, null], ['done', undefined, 'folder']])
    expect(readdirSync(at.series)).toEqual(['Chapter 2'])
  })
  it('a chapter that failed as a comic before the app read novels there is saved when it is tried again', async () => {
    const dir = folder()
    const job = { ...request(1), id: 'old-1', status: 'error', error: 'This chapter has no pages. It may be locked on the site.', pagesTotal: null, pagesDone: 0, folder: null, createdAt: 1, updatedAt: 2 }
    writeFileSync(join(dir, 'source-downloads.json'), JSON.stringify({ version: 2, jobs: [job] }))
    const at = both({ dir })
    expect(at.manager.list()[0].status).toBe('error')
    expect(at.manager.retry(['old-1'])).toBe(1)
    await at.settled()
    expect(at.asked).toEqual([`pages ${WORK}/1`, `text ${WORK}/1`])
    expect(at.manager.list()[0]).toMatchObject({ status: 'done', novel: true, folder: null })
    expect(await at.saved.list(WORK)).toEqual([{ sourceId: 'hazelwood', workUrl: WORK, chapterUrl: `${WORK}/1`, folder: null }])
    expect(existsSync(at.series)).toBe(false)
    // The list remembers it, so the site is not asked twice again.
    expect(normalizeDownloadJobs(JSON.parse(readFileSync(join(dir, 'source-downloads.json'), 'utf8')))[0].novel).toBe(true)
  })
  it('a locked chapter says so, and the ones after it are tried', async () => {
    const message = 'This chapter is locked on its site. It may need an account there, or open later.'
    const at = both({ saveText: (_id, url) => Promise.resolve(url.endsWith('/9') ? { ok: true } : { ok: false, error: 'locked', message }) })
    at.manager.enqueueAll([5, 6, 7, 8, 9].map((number) => request(number, { novel: true })))
    await at.settled()
    expect(at.manager.list().map((job) => job.error)).toEqual([message, message, message, message, null])
  })
})

describe('what the window may ask for', () => {
  it('only whole requests for known sites get through', () => {
    expect(readDownloadRequest(request(1))).toEqual(request(1))
    expect(readDownloadRequest({ ...request(null), after: 4 })).toMatchObject({ number: null, after: 4 })
    expect(readDownloadRequest({ ...request(1), joins: true })).toEqual(request(1, { joins: true }))
    expect(readDownloadRequest({ ...request(1), joins: true, workUrl: undefined })).not.toHaveProperty('joins')
    expect(readDownloadRequest({ ...request(1), novel: true })).toEqual(request(1, { novel: true }))
    expect(readDownloadRequest({ ...request(1), novel: 'yes' })).not.toHaveProperty('novel')
    for (const bad of [null, [], {}, { ...request(1), sourceId: '../x' }, { ...request(1), chapterUrl: 'file:///c:/x' }, { ...request(1), seriesTitle: '' }]) expect(readDownloadRequest(bad)).toBeNull()
    expect(readDownloadRequest({ ...request(1), workUrl: 'javascript:1' })).not.toHaveProperty('workUrl')
  })
})

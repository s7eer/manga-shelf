/** What the app keeps, after a power cut in the wrong moment. The cut is played, see power-cut.ts. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CoverStore } from '../src/main/covers'
import { EnhanceCache } from '../src/main/enhance-cache'
import { removeIfBlank } from '../src/main/flushed'
import { isWholePicture } from '../src/main/picture-kind'
import { ThumbnailStore } from '../src/main/thumbnails'
import { SiteTexts } from '../src/main/novel/site-texts'
import { NovelTranslator } from '../src/main/novel/translate'
import { SavedChapters } from '../src/main/saved-chapters'
import { SiteStore } from '../src/main/site-store'
import { SourceDownloadManager, type SourceDownloadManagerOptions } from '../src/main/source-downloads'
import { Translator } from '../src/main/translate'
import { UpscaleJobManager } from '../src/main/upscale-jobs'
import { WorkNames } from '../src/main/work-names'
import type { SiteDefinition } from '../src/shared/sites'
import type { SourceDownloadRequest } from '../src/shared/sources'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import type { Library } from '../src/shared/types'
import { jpeg } from './picture-bytes'
import { watchWrites, type PowerCut } from './power-cut'

vi.setConfig({ testTimeout: 20_000 })

let dir: string
let power: PowerCut
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'manga-power-')); power = watchWrites() })
afterEach(() => { power.stop(); rmSync(dir, { recursive: true, force: true }) })

const until = async (check: () => boolean, ms = 15_000): Promise<void> => {
  for (const end = Date.now() + ms; !check();) {
    if (Date.now() > end) throw new Error('waited too long')
    await new Promise((done) => setTimeout(done, 5))
  }
}
const isZeros = (path: string): boolean => { const bytes = readFileSync(path); return bytes.length > 0 && bytes.every((byte) => byte === 0) }

const WORK = 'https://site.test/work/a'
const PAGES = 6
const request = (number: number, extra: Partial<SourceDownloadRequest> = {}): SourceDownloadRequest => ({
  sourceId: 'hazelwood', seriesTitle: 'Work', chapterTitle: `Chapter ${number}`, chapterUrl: `${WORK}/${number}`, number, maxRealNumber: 200, workUrl: WORK, ...extra
})
const numbers = (count: number): SourceDownloadRequest[] => Array.from({ length: count }, (_, index) => request(index + 1))

/** The queue as the app starts it. `asked` holds the pictures the site was asked for. */
function start(options: Partial<SourceDownloadManagerOptions> = {}) {
  const asked: string[] = []
  const discarded: string[] = []
  const saved = new SavedChapters(dir)
  const manager = new SourceDownloadManager({
    directory: dir, getRoot: () => join(dir, 'root'), saved,
    chapterPages: async (_id, url) => ({ ok: true, images: Array.from({ length: PAGES }, (_, index) => `${url.replace('site.test', 'img.site.test')}/${index + 1}.jpg`) }),
    fetchImage: async (url) => { asked.push(url); return { bytes: jpeg(700, 1000, 3000), contentType: 'image/jpeg' } },
    discard: async (path) => { discarded.push(path); rmSync(path, { recursive: true }) },
    ...options
  })
  const settled = (): Promise<void> => until(() => manager.list().every((job) => job.status === 'done' || job.status === 'error'))
  const states = (): Record<string, number> => { const count: Record<string, number> = {}; for (const { status } of manager.list()) count[status] = (count[status] ?? 0) + 1; return count }
  return { manager, saved, asked, discarded, settled, states, series: join(dir, 'root', 'Work') }
}
const chaptersIn = (series: string): string[] => readdirSync(series).filter((name) => !name.startsWith('.'))
const pagesIn = (folder: string): string[] => readdirSync(folder).filter((name) => /\.jpg$/.test(name)).map((name) => join(folder, name))

/** A night of downloads that ends in the middle of a chapter: its first three pages are there, and the next ones never come. */
async function night(finished: number, all = 40) {
  const picture = { bytes: jpeg(700, 1000, 3000), contentType: 'image/jpeg' }
  const at = start({ fetchImage: async (url) => { const [chapter, page] = url.split('/').slice(-2).map(parseFloat); return chapter > finished && page > 3 ? new Promise<never>(() => {}) : picture } })
  at.manager.startProcessing()
  at.manager.enqueueAll(numbers(all))
  await until(() => at.manager.list().some((job) => job.pagesDone === 3 && job.status === 'running' && job.chapterUrl.endsWith(`/${finished + 1}`)))
  return at
}

describe('a power cut in a night of downloads', () => {
  it('costs no chapter of the list, and none that was finished', async () => {
    const at = await night(7)
    power.cut()
    const after = start()
    expect(after.states()).toEqual({ done: 7, queued: 33 })
    expect(after.manager.takeNotice()).toBeUndefined()
    // Every chapter that has its name is whole, its note too, and the app knows it as saved.
    expect(chaptersIn(at.series)).toHaveLength(7)
    for (const name of chaptersIn(at.series)) expect(pagesIn(join(at.series, name)).filter(isZeros)).toEqual([])
    expect(await after.saved.list(WORK)).toHaveLength(7)
    expect((await new SavedChapters(join(dir, 'other-pc')).learn(join(at.series, 'Chapter 1')))?.workUrl).toBe(WORK)
  })
  it('the chapter it hit goes on, and only the pages that were lost are fetched again', async () => {
    const at = await night(1, 3)
    // Two of its pages were on the drive already.
    const [part] = readdirSync(at.series).filter((name) => name.startsWith('.part-'))
    power.cut()
    writeFileSync(join(at.series, part, '001.jpg'), jpeg(700, 1000, 3000))
    writeFileSync(join(at.series, part, '002.jpg'), jpeg(700, 1000, 3000))
    const running = at.manager.list().find((job) => job.status === 'running')!
    const after = start()
    after.manager.startProcessing()
    await after.settled()
    expect(after.states()).toEqual({ done: 3 })
    expect(after.asked.filter((url) => url.startsWith(running.chapterUrl.replace('site.test', 'img.site.test')))).toHaveLength(PAGES - 2)
    for (const name of chaptersIn(at.series)) expect([name, pagesIn(join(at.series, name)).length, pagesIn(join(at.series, name)).filter(isZeros).length]).toEqual([name, PAGES, 0])
    expect(readdirSync(at.series).filter((name) => name.startsWith('.part-'))).toEqual([])
  })
})

describe('a power cut in the moment a chapter is finished', () => {
  /** The first chapter is finished, the second never comes. Answers with the list of downloads as it was before. */
  const finishOne = async (extra: Partial<SourceDownloadRequest> = {}) => {
    let before = ''
    let second = false
    const at = start({ fetchImage: async (url) => {
      if (url.includes('/2/')) { second = true; return new Promise<never>(() => {}) }
      before = readFileSync(join(dir, 'source-downloads.json'), 'utf8')
      return { bytes: jpeg(700, 1000, 3000), contentType: 'image/jpeg' }
    } })
    at.manager.startProcessing()
    at.manager.enqueueAll([request(1, extra), request(2, extra)])
    await until(() => second)
    return { ...at, before }
  }
  it.each([['of a work on a site', {}], ['that joins a folder of the library', { joins: true as const }]])('a chapter %s is here, though the list still calls it unfinished', async (_which, extra) => {
    const at = await finishOne(extra)
    expect(JSON.parse(at.before).jobs[0].status).toBe('running')
    writeFileSync(join(dir, 'source-downloads.json'), at.before)
    const after = start({ chapterPages: async (_id, url) => (url.endsWith('/1') ? { ok: false, message: 'asked again', error: 'human-check' } : { ok: true, images: [] }) })
    after.manager.startProcessing()
    await after.settled()
    expect(after.manager.list()[0]).toMatchObject({ status: 'done', folder: join(at.series, 'Chapter 1'), pagesDone: PAGES, pagesTotal: PAGES })
    expect(chaptersIn(at.series)).toEqual(['Chapter 1'])
  })
  it('also when neither list knows of it, but not when it was here before and is wanted once more', async () => {
    const at = await finishOne()
    writeFileSync(join(dir, 'source-downloads.json'), at.before)
    for (const name of ['saved-chapters.json', 'saved-chapters.json.bak']) rmSync(join(dir, name), { force: true })
    const after = start()
    after.manager.startProcessing()
    await after.settled()
    expect(after.asked.some((url) => url.includes('/1/'))).toBe(false)
    expect((await after.saved.list(WORK)).map((entry) => entry.chapterUrl)).toEqual([`${WORK}/1`, `${WORK}/2`])
    // The job is younger than what is here.
    const again = JSON.parse(at.before)
    Object.assign(again.jobs[0], { createdAt: Date.now() + 5, updatedAt: Date.now() + 5 })
    writeFileSync(join(dir, 'source-downloads.json'), JSON.stringify(again))
    const once = start()
    once.manager.startProcessing()
    await once.settled()
    expect(once.asked.filter((url) => url.includes('/1/'))).toHaveLength(PAGES)
    expect(once.discarded).toContain(join(at.series, 'Chapter 1'))
    expect(chaptersIn(at.series)).toEqual(['Chapter 1', 'Chapter 2'])
  })
  it('gives a chapter its name back that the power cut took', async () => {
    const at = await finishOne()
    const { id, folder } = at.manager.list()[0]
    renameSync(folder!, join(at.series, `.part-${id}`))
    const after = start({ chapterPages: () => new Promise(() => {}) })
    after.manager.startProcessing()
    await until(() => existsSync(folder!))
    expect(pagesIn(folder!)).toHaveLength(PAGES)
    expect((await after.saved.list(WORK)).map((entry) => entry.chapterUrl)).toEqual([`${WORK}/1`])
  })
})

describe('what version 1.9.5 left behind after a power cut', () => {
  it('a chapter of nothing but zeros makes room for the whole one, and other folders do not', async () => {
    const [blank, mine] = ['Chapter 1', 'Chapter 2'].map((name) => join(dir, 'root', 'Work', name))
    for (const folder of [blank, mine]) mkdirSync(folder, { recursive: true })
    for (const name of ['.manga-shelf.json', '001.jpg', '002.jpg']) writeFileSync(join(blank, name), Buffer.alloc(3000))
    writeFileSync(join(mine, '001.jpg'), Buffer.alloc(3000))
    writeFileSync(join(mine, '002.jpg'), jpeg(700, 1000))
    const at = start()
    at.manager.startProcessing()
    at.manager.enqueueAll(numbers(2))
    await at.settled()
    expect(at.discarded).toEqual([blank])
    expect(chaptersIn(at.series)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 2 (2)'])
    expect(pagesIn(join(at.series, 'Chapter 1'))).toHaveLength(PAGES)
  })
  it('the hidden folder of a download that no list knows goes after a day', async () => {
    const series = join(dir, 'root', 'Work')
    const [old, fresh] = ['.part-6f0a3a52-6f7d-4b1e-9c55-0a1b2c3d4e5f', '.part-7f0a3a52-6f7d-4b1e-9c55-0a1b2c3d4e5f'].map((name) => join(series, name))
    for (const folder of [old, fresh, join(series, '.part-mine')]) mkdirSync(folder, { recursive: true })
    const longAgo = Date.now() / 1000 - 3 * 86_400
    for (const folder of [old, join(series, '.part-mine')]) utimesSync(folder, longAgo, longAgo)
    const at = start()
    at.manager.startProcessing()
    at.manager.enqueueAll(numbers(1))
    await at.settled()
    expect(readdirSync(series).sort()).toEqual(['.part-7f0a3a52-6f7d-4b1e-9c55-0a1b2c3d4e5f', '.part-mine', 'Chapter 1'])
  })
  it('a saved chapter that holds zeros does not count as saved any more once somebody opened it', async () => {
    const at = start()
    at.manager.startProcessing()
    at.manager.enqueueAll(numbers(2))
    await at.settled()
    for (const page of pagesIn(join(at.series, 'Chapter 1')).slice(1)) writeFileSync(page, Buffer.alloc(3000))
    const saved = new SavedChapters(dir)
    const pages = await saved.pages(`${WORK}/1`)
    expect(await saved.picture(pages![1])).toBeNull()
    expect((await saved.list(WORK)).map((entry) => entry.chapterUrl)).toEqual([`${WORK}/2`])
    expect(await Promise.all([1, 2].map((n) => saved.isHere(`${WORK}/${n}`)))).toEqual([false, true])
    // What is left of it is still read without a connection, also after another start.
    const later = new SavedChapters(dir)
    expect(await later.pages(`${WORK}/1`)).toHaveLength(PAGES)
    expect((await later.picture(pages![0]))?.contentType).toBe('image/jpeg')
    // With nothing left, its site is asked.
    writeFileSync(pagesIn(join(at.series, 'Chapter 1'))[0], Buffer.alloc(3000))
    expect(await new SavedChapters(dir).pages(`${WORK}/1`)).toBeNull()
    // Downloaded again, it is one like the others.
    const again = start()
    again.manager.startProcessing()
    await again.manager.enqueue(request(1))
    await again.settled()
    expect(await again.saved.list(WORK)).toHaveLength(2)
    expect(again.discarded).toEqual([join(at.series, 'Chapter 1')])
    expect((await again.saved.picture((await again.saved.pages(`${WORK}/1`))![3]))?.contentType).toBe('image/jpeg')
  })
  it('a damaged upscaled edition gives way to the pages it was made from', async () => {
    const at = start()
    at.manager.startProcessing()
    at.manager.enqueueAll(numbers(1))
    await at.settled()
    const better = join(dir, 'upscaled')
    mkdirSync(better)
    for (const page of pagesIn(join(at.series, 'Chapter 1'))) writeFileSync(join(better, basename(page)), Buffer.alloc(9000))
    at.saved.upscaled(`${WORK}/1`, better)
    const pages = await at.saved.pages(`${WORK}/1`)
    expect((await at.saved.picture(pages![2]))?.bytes).toHaveLength(3000)
    expect(await at.saved.list(WORK)).toEqual([{ sourceId: 'hazelwood', workUrl: WORK, chapterUrl: `${WORK}/1`, folder: join(at.series, 'Chapter 1') }])
  })
})

describe('a power cut while chapters are enlarged', () => {
  const chapter = (number: number) => ({ key: String(number), number, label: `Chapter ${number}`, file: `Chapter ${number}`, kind: 'images', variants: [] })
  /** `comes`: how many chapters the program finishes before the power goes. */
  const enlarge = (comes: number) => {
    let runs = 0
    return new UpscaleJobManager({
      directory: dir, defaultOutputRoot: join(dir, 'out'), freeBytes: async () => 1e12,
      readLibrary: () => ({ version: 1, series: [{ id: 's', title: 'Work', rootPath: join(dir, 'manga'), volumeMap: null, spreadOffset: false, readingDirection: 'rtl', chapters: [1, 2, 3].map(chapter) }] }) as unknown as Library,
      getModel: () => ({ model: 'realesr-animevideov3', scale: 2 }),
      engine: {
        detectUpscaler: async () => ({ available: true }), setPaused: () => {}, cancel: () => false,
        start: async (raw) => {
          if (++runs > comes) return new Promise(() => {})
          const { id, inputs, outputDir } = raw as { id: string; inputs: string[]; outputDir: string }
          mkdirSync(outputDir, { recursive: true })
          return { id, cancelled: false, files: inputs.map((input) => { const output = join(outputDir, basename(input)); writeFileSync(output, jpeg(1400, 2000, 9000)); return { input, output, ok: true } }) }
        }
      }
    })
  }
  beforeEach(() => { for (const number of [1, 2, 3]) { const at = join(dir, 'manga', `Chapter ${number}`); mkdirSync(at, { recursive: true }); for (const page of ['1.jpg', '2.jpg']) writeFileSync(join(at, page), jpeg(700, 1000)) } })

  it('costs no chapter that waits, and none that was finished', async () => {
    const before = enlarge(1)
    before.startProcessing()
    for (const key of ['1', '2', '3']) await before.start('s', key)
    await until(() => before.list()[0].status === 'done' && before.list()[1].stage === 'upscaling')
    expect(power.cut().filter((path) => !path.includes('manga'))).toEqual([])
    const after = enlarge(9)
    expect(after.list().map(({ status }) => status)).toEqual(['done', 'queued', 'queued'])
    expect(after.takeNotice()).toBeUndefined()
    expect(pagesIn(after.list()[0].outputDir)).toHaveLength(2)
    expect(pagesIn(after.list()[0].outputDir).filter(isZeros)).toEqual([])
  })
  it('nothing is written when the app closes and no chapter was at work', () => {
    enlarge(0).quit()
    expect(existsSync(join(dir, 'upscale-jobs.json'))).toBe(false)
  })
  it('a list that cannot be read is said, and one from before comes back', async () => {
    const before = enlarge(0)
    for (const key of ['1', '2']) await before.start('s', key)
    const file = join(dir, 'upscale-jobs.json')
    writeFileSync(file, Buffer.alloc(300))
    expect(enlarge(0).list()).toHaveLength(2)
    for (const path of [file, `${file}.bak`]) writeFileSync(path, '')
    const after = enlarge(0)
    expect([after.list(), after.takeNotice()]).toEqual([[], expect.stringMatching(/chapters to upscale was damaged/)])
  })
})

describe('a power cut while a novel is translated', () => {
  const BY_HAND = [['Kaneki', 'كانيكي'], ['Touka', 'توكا']] as const
  it('leaves the names book of the work as it was, what was corrected by hand too', async () => {
    const names = new WorkNames(dir)
    for (const [name, arabic] of BY_HAND) await names.set('Silver Road', name, arabic)
    await names.add('Silver Road', 'chapter-1', [{ name: 'Hide', written: 'هيدي', gender: 'm' }], { teller: { name: 'Kaneki', gender: 'm' } })
    power.cut()
    const after = new WorkNames(dir)
    expect((await after.of('Silver Road')).map(({ name, written }) => [name, written])).toEqual([['Touka', 'توكا'], ['Kaneki', 'كانيكي'], ['Hide', 'هيدي']])
    expect(await after.teller('Silver Road')).toEqual({ name: 'Kaneki', gender: 'm' })
  })
  it('a names book that is damaged comes back from its copy, and is never written over', async () => {
    const names = new WorkNames(dir)
    for (const [name, arabic] of BY_HAND) await names.set('Silver Road', name, arabic)
    const [file] = readdirSync(dir).filter((name) => name.endsWith('.json'))
    writeFileSync(join(dir, file), Buffer.alloc(400))
    const after = new WorkNames(dir)
    await after.add('Silver Road', 'chapter-2', [{ name: 'Hide', written: 'هيدي' }])
    expect((await after.of('Silver Road')).map(({ name }) => name)).toEqual(['Touka', 'Kaneki', 'Hide'])
    // Without a copy the book begins anew, and what could not be read stays beside it.
    for (const name of [file, `${file}.bak`]) writeFileSync(join(dir, name), '{"version":1,"names":[{"name":"Kan')
    const later = new WorkNames(dir)
    expect(await later.of('Silver Road')).toEqual([])
    await later.add('Silver Road', 'chapter-3', [{ name: 'Rize', written: 'ريزي' }])
    expect((await later.of('Silver Road')).map(({ name }) => name)).toEqual(['Rize'])
    expect(readdirSync(dir).filter((name) => name.startsWith(`${file}.corrupt-`)).map((name) => readFileSync(join(dir, name), 'utf8')).some((text) => text.includes('Kan'))).toBe(true)
  })
  it('what was translated is still there: chapters of pages, parts of novels, the texts themselves', async () => {
    const key = { language: 'ar' as const, sourceUrl: 'https://site.test/a/1', pageCount: 1 }
    const pages = { version: 1 as const, pageCount: 1, pages: { 1: [{ box: [0.1, 0.1, 0.3, 0.2] as [number, number, number, number], text: 'مرحبا' }] } }
    const engine = { state: async () => 'ready' as const, ask: async () => { throw new Error('not asked') }, askText: async () => { throw new Error('not asked') }, stopAll: () => {} }
    const parts = { engines: { claude: engine, chatgpt: engine }, names: new WorkNames(join(dir, 'names')), choice: { get: () => null, set: () => {} } }
    const comics = new Translator({ ...parts, directory: join(dir, 'comics'), prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
    const novels = new NovelTranslator({ ...parts, directory: join(dir, 'novels'), notes: () => '' })
    const texts = new SiteTexts(join(dir, 'texts'))
    const text = { title: 'One', blocks: [{ k: 'p' as const, t: 'Hello.' }], lang: 'en', dir: 'ltr' as const }
    await comics.save(key, pages)
    await comics.saveSample({ jpeg: jpeg(700, 1000), lines: pages.pages[1] }, 'ar')
    await novels.save('chapter', { version: 1, count: 2, paragraphs: { 1: 'مرحبا' }, marks: {}, names: {} })
    await texts.pin('https://site.test/n/1', text)
    const novel = await novels.load('chapter')
    expect(novel).not.toBeNull()
    power.cut()
    expect(await comics.load(key)).toEqual(pages)
    expect((await comics.loadSample('ar'))?.lines).toEqual(pages.pages[1])
    expect(await novels.load('chapter')).toEqual(novel)
    expect(await texts.get('https://site.test/n/1')).toEqual(text)
  })
})

describe('a power cut after a work was added', () => {
  it('leaves its covers and small pictures whole', async () => {
    const [covers, thumbnails] = [new CoverStore(join(dir, 'covers')), new ThumbnailStore(join(dir, 'thumbnails'))]
    const [old, cover] = await Promise.all([jpeg(400, 600, 5000), jpeg(400, 600, 6000)].map((bytes) => covers.importBytes('road', 1, bytes)))
    await covers.letGo(old)
    await thumbnails.save('road_1_x.webp', jpeg(480, 700))
    expect(power.cut()).toEqual([])
    expect(readFileSync(join(dir, 'covers', cover)).equals(jpeg(400, 600, 6000))).toBe(true)
    expect(readdirSync(join(dir, 'covers')).sort()).toEqual([old, cover, 'replaced.json'].sort())
    expect(new ThumbnailStore(join(dir, 'thumbnails')).list()).toEqual(['road_1_x.webp'])
  })
  it('one that holds zeros is not shown and goes: it is made again, or page 1 takes its place', async () => {
    const path = join(dir, 'thumb.webp')
    writeFileSync(path, Buffer.alloc(3000))
    expect([await removeIfBlank(path), existsSync(path)]).toEqual([true, false])
    expect(await removeIfBlank(path)).toBe(false)
    for (const bytes of [jpeg(480, 700), Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), Buffer.from('?')]) {
      writeFileSync(path, bytes)
      expect([await removeIfBlank(path), existsSync(path)]).toEqual([false, true])
    }
  })
  it.each([['zeros', () => new Uint8Array(3000)], ['a half that is zeros', () => jpeg(1400, 2000, 3000).fill(0, 1500)]])('an enhanced page with %s in it is made again', async (_what, bytes) => {
    const name = (letter: string): string => `${letter.repeat(40)}.jpg`
    mkdirSync(join(dir, 'enhanced'))
    writeFileSync(join(dir, 'enhanced', name('a')), bytes())
    writeFileSync(join(dir, 'enhanced', name('b')), jpeg(1400, 2000, 3000))
    const cache = new EnhanceCache({ directory: join(dir, 'enhanced') })
    expect(await cache.lookup(name('a'))).toBeNull()
    expect(await cache.lookup(name('b'))).toBe(join(dir, 'enhanced', name('b')))
    expect([cache.stats().count, readdirSync(join(dir, 'enhanced'))]).toEqual([1, [name('b')]])
    // One that was made now is believed, whatever the program wrote.
    writeFileSync(join(dir, 'made.jpg'), bytes())
    await cache.put(name('a'), join(dir, 'made.jpg'))
    expect(await cache.lookup(name('a'))).toBe(join(dir, 'enhanced', name('a')))
  })
  it('a picture of a site that lost its end is not a whole one', () => {
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0xf8, 0x1f, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(8176, 7)])
    const avif = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypavif'), Buffer.alloc(12, 1), Buffer.from([0, 0, 0x20, 0]), Buffer.from('mdat'), Buffer.alloc(8184, 9)])
    for (const [kind, bytes] of [['webp', webp], ['avif', avif]] as const) {
      expect([kind, isWholePicture(bytes, kind), isWholePicture(Buffer.from(bytes).fill(0, 4096), kind)]).toEqual([kind, true, false])
    }
  })
})

describe('a power cut after a change to the list of sites', () => {
  const file = (): string => join(dir, 'sites.json')
  const site = (host: string): SiteDefinition => ({ id: `custom:${host}`, name: host, baseUrl: `https://${host}`, language: 'en', recipe: { render: [], works: 'comic/*', list: null, search: null } })
  const names = (store: SiteStore): string[] => store.get().sites.map(({ name }) => name)
  it('loses none of them', () => {
    new SiteStore(file()).save({ sites: [site('old.test')] })
    power.cut()
    const store = new SiteStore(file())
    store.save({ sites: [site('old.test'), site('new.test')], removed: [site('gone.test')] })
    expect(power.cut()).toEqual([])
    const after = new SiteStore(file())
    expect([names(after), after.get().removed?.map(({ id }) => id), after.takeNotice()]).toEqual([['old.test', 'new.test'], ['custom:gone.test'], undefined])
  })
  it('a damaged list comes back with its last change, and a lost one is said', () => {
    const store = new SiteStore(file())
    for (const sites of [[site('a.test')], [site('a.test'), site('b.test')]]) store.save({ sites })
    for (const bytes of [Buffer.alloc(500), Buffer.from('{"version":1}'), Buffer.from('[]')]) {
      writeFileSync(file(), bytes)
      const back = new SiteStore(file())
      expect([names(back), back.takeNotice()]).toEqual([['a.test', 'b.test'], undefined])
      back.save(back.get())
    }
    for (const path of [file(), `${file()}.bak`]) writeFileSync(path, Buffer.alloc(500))
    const lost = new SiteStore(file())
    expect([names(lost), lost.takeNotice(), lost.takeNotice()]).toEqual([[], expect.stringMatching(/saved sites were damaged/), undefined])
  })
})

describe('the list of downloads', () => {
  it('comes back from its copy when the file itself is damaged', async () => {
    const before = start()
    before.manager.enqueueAll(numbers(5))
    const file = join(dir, 'source-downloads.json')
    expect(existsSync(`${file}.bak`)).toBe(true)
    writeFileSync(file, Buffer.alloc(500))
    const after = start()
    expect(after.states()).toEqual({ queued: 5 })
    expect(after.manager.takeNotice()).toBeUndefined()
    // What cannot be read is put aside, and never written over.
    expect(readdirSync(dir).filter((name) => name.startsWith('source-downloads.json.corrupt-'))).toHaveLength(1)
  })
  it('says so when nothing of it is left, once', () => {
    const file = join(dir, 'source-downloads.json')
    for (const path of [file, `${file}.bak`]) writeFileSync(path, Buffer.alloc(500))
    const { manager } = start()
    expect(manager.list()).toEqual([])
    expect(manager.takeNotice()).toMatch(/list of your downloads was damaged/)
    expect(manager.takeNotice()).toBeUndefined()
    expect(start().manager.takeNotice()).toBeUndefined()
  })
  it('that was never written is no loss', () => {
    expect(start().manager.takeNotice()).toBeUndefined()
    mkdirSync(join(dir, 'root'), { recursive: true })
  })
})

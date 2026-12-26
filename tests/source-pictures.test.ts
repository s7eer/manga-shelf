/** What a site says about its pictures: which cover to take, page sizes, addresses that change. */
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageLists } from '../src/main/page-lists'
import { BaseConnector, coverSrcsetUrl, largestSrcsetUrl, statedSize, type SourceFetcher } from '../src/main/sources/base'
import { SourceService } from '../src/main/sources/service'
import { findWorks, readPages } from '../src/main/sources/structure'
import type { WebPictures } from '../src/main/web-pictures'
import type { SourceInfo, SourceListing } from '../src/shared/sources'
import { madeUpSite, THEME } from './made-up-site'

const answer = (body: string): Response => new Response(body, { status: 200, headers: { 'content-type': 'text/html' } })
const srcset = (...widths: number[]): string => widths.map((width) => `https://a.test/${width}.jpg ${width}w`).join(', ')

describe('the cover that is taken', () => {
  it.each([
    [[6400, 209, 713, 768, 320, 480], 480],
    [[175, 110, 350, 525], 525],
    [[175, 110, 350], 350],
    [[110, 350, 6400], 350],
    [[110, 209, 6400], 6400]
  ])('of %j it is the smallest that is wide enough: %i', (offered, taken) => {
    expect(coverSrcsetUrl(srcset(...offered))).toBe(`https://a.test/${taken}.jpg`)
    expect(largestSrcsetUrl(srcset(...offered))).toBe(`https://a.test/${Math.max(...offered)}.jpg`)
  })

  it('is no lazy placeholder', () => expect(coverSrcsetUrl('https://a.test/dflazy.jpg 900w')).toBeNull())

  it('is found in a list whose addresses hold commas themselves', () => {
    // Cloudflare's own resizing, on many sites.
    const sized = (width: number): string => `https://a.test/cdn-cgi/image/width=${width},quality=80/cover.jpg`
    for (const between of [', ', ',', ' ,\n  ']) {
      expect(coverSrcsetUrl(`${sized(300)} 300w${between}${sized(600)} 600w${between}${sized(6000)} 6000w`)).toBe(sized(600))
      expect(largestSrcsetUrl(`${sized(300)} 300w${between}${sized(600)} 600w`)).toBe(sized(600))
    }
    expect(largestSrcsetUrl('https://a.test/1.jpg, https://a.test/2.jpg 2x')).toBe('https://a.test/2.jpg')
    expect(largestSrcsetUrl('https://a.test/only.jpg')).toBe('https://a.test/only.jpg')
    expect(largestSrcsetUrl(' , ,')).toBeNull()
  })

  it('is found among addresses without their site as well', () => {
    const sized = (width: number): string => `/_next/image?url=%2Fcover.webp&w=${width}&q=75`
    const image = `<img src="${sized(1920)}" srcset="${[384, 480, 1920].map((width) => `${sized(width)} ${width}w`).join(', ')}">`
    const list = Array.from({ length: 4 }, (_, n) => `<div><a href="/series/${n}/">${image}<h3>Work ${n}</h3></a></div>`).join('')
    expect(findWorks(list, 'https://a.test/browse')?.works[0].cover).toBe(`https://a.test${sized(480)}`)
  })

  it('is the next one an image offers when the first is only a stand-in', () => {
    const cover = (image: string): string | null | undefined => findWorks(Array.from({ length: 4 }, (_, n) => `<div><a href="/manga/work-${n}/"><img ${image}></a><a href="/manga/work-${n}/">Work ${n}</a></div>`).join(''), 'https://a.test/')?.works[0].cover
    expect(cover('srcset="https://a.test/img/blank.png 1w" data-src="https://a.test/up/c.jpg"')).toBe('https://a.test/up/c.jpg')
    expect(cover('data-srcset="https://a.test/loading.gif 480w" src="https://a.test/up/c.jpg"')).toBe('https://a.test/up/c.jpg')
  })

  it('is also the fitting one on an added site, while pages stay the largest', () => {
    const picture = `<img data-src="https://a.test/small-175.jpg" data-srcset="${srcset(175, 480, 6400)}">`
    const list = Array.from({ length: 4 }, (_, n) => `<div><a href="/manga/work-${n}/">${picture}</a><a href="/manga/work-${n}/">Work ${n}</a></div>`).join('')
    expect(findWorks(list, 'https://a.test/')?.works[0].cover).toBe('https://a.test/480.jpg')
    expect(readPages(`<div>${[1, 2, 3].map((n) => `<p><img srcset="https://a.test/p${n}-480.jpg 480w, https://a.test/p${n}.jpg 1800w"></p>`).join('')}</div>`, 'https://a.test/c/1/').images[0]).toBe('https://a.test/p1.jpg')
  })
})

describe('sizes a site states for its pages', () => {
  it('are read from the image, and placeholders are not believed', () => {
    expect(statedSize('690', '14275')).toEqual({ width: 690, height: 14_275 })
    for (const [width, height] of [['1', '1'], [null, '300'], ['100%', 'auto'], ['', '']]) expect(statedSize(width, height)).toBeNull()
  })

  it('come with the chapter', async () => {
    const tag = (n: number): string => `<img class="wp-manga-chapter-img" src="https://a.test/${n}.jpg" width="${800 + n}" height="1200">`
    const pages = (body: string) => madeUpSite('hazelwood.example', THEME, async () => answer(`<div class="reading-content">${body}</div>`)).chapterPages('https://hazelwood.example/manga/x/1/')
    expect((await pages(tag(1) + tag(2) + tag(3))).sizes).toEqual([1, 2, 3].map((n) => ({ width: 800 + n, height: 1200 })))
    // One of them does not say it.
    expect((await pages(tag(1) + '<img class="wp-manga-chapter-img" src="https://a.test/2.jpg">' + tag(3))).sizes).toEqual([{ width: 801, height: 1200 }, null, { width: 803, height: 1200 }])
    // Without a word about any there is nothing to tell.
    expect(await pages('<img class="wp-manga-chapter-img" src="https://a.test/1.jpg">')).toEqual({ chapterUrl: 'https://hazelwood.example/manga/x/1/', images: ['https://a.test/1.jpg'] })
  })
})

/** A site whose page addresses carry a token that is new each time. */
class MovingSite extends BaseConnector {
  readonly info: SourceInfo = { id: 'moving', name: 'Moving', baseUrl: 'https://a.test', language: 'en', hasSearch: false }
  readonly imageHostSuffixes = ['pictures.test']
  asked = 0
  pictureName = (url: string): string => url.replace(/t\d+/, '')
  browse = async (): Promise<SourceListing> => ({ items: [], hasMore: false, page: 1 })
  search = this.browse
  details = async (): Promise<never> => { throw new Error('not here') }
  chapterPages = async (chapterUrl: string) => {
    this.asked++
    return { chapterUrl, images: [1, 2].map((page) => `https://pictures.test/t${this.asked}/${page}.jpg`), sizes: [{ width: 800, height: 1200 }, null] }
  }
}

describe('page addresses', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const setUp = (fetch: SourceFetcher) => {
    const site = new MovingSite({ fetch, minIntervalMs: 0 }, 'https://a.test')
    const service = new SourceService({ connectors: [site] })
    return { site, service, open: (url: string) => service.openImage(url, { signal: new AbortController().signal }) }
  }

  it('are known for ten minutes, so a chapter opened again does not ask', async () => {
    const { site, service } = setUp(async () => answer(''))
    await service.chapterPages('moving', 'https://a.test/c/1')
    await service.chapterPages('moving', 'https://a.test/c/1')
    expect(await service.findChapterPages('https://a.test/c/1')).toHaveLength(2)
    expect(site.asked).toBe(1)
    vi.advanceTimersByTime(11 * 60_000)
    await service.chapterPages('moving', 'https://a.test/c/1')
    expect(site.asked).toBe(2)
  })

  it('are not believed for a year because the clock stood a year ahead when they came', async () => {
    const { site, service, open } = setUp(async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 }))
    await service.chapterPages('moving', 'https://a.test/c/1')
    vi.setSystemTime(Date.now() - 365 * 86_400_000)
    // They have stopped working since.
    expect((await open('https://pictures.test/t1/1.jpg')).status).toBe(200)
    expect(site.asked).toBe(2)
    vi.setSystemTime(Date.now() - 30 * 60_000)
    await service.chapterPages('moving', 'https://a.test/c/1')
    expect(site.asked).toBe(3)
  })

  it('are asked for once more when they have stopped working, for all pages together', async () => {
    const { site, open, service } = setUp(async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 }))
    await service.chapterPages('moving', 'https://a.test/c/1')
    // Just given out: the page is really not there.
    expect((await open('https://pictures.test/t1/1.jpg')).status).toBe(403)
    expect(site.asked).toBe(1)
    vi.advanceTimersByTime(20 * 60_000)
    const answers = await Promise.all([open('https://pictures.test/t1/1.jpg'), open('https://pictures.test/t1/2.jpg')])
    expect(answers.map(({ status }) => status)).toEqual([200, 200])
    expect(site.asked).toBe(2)
    expect((await open('https://pictures.test/t1/2.jpg')).status).toBe(200)
  })

  it('go to another server when one cannot be reached', async () => {
    const { open, service } = setUp(async (url) => { if (url.includes('/t1/')) throw new TypeError('net::ERR_CONNECTION_REFUSED'); return new Response('x') })
    await service.chapterPages('moving', 'https://a.test/c/1')
    vi.advanceTimersByTime(6000)
    expect((await open('https://pictures.test/t1/1.jpg')).status).toBe(200)
  })

  it('are kept for the next days: the chapter opens at once, without a connection too, and the site is asked meanwhile', async () => {
    vi.useRealTimers()
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    try {
      const first = setUp(async () => answer(''))
      first.service.lists = new PageLists(directory)
      await first.service.chapterPages('moving', 'https://a.test/c/1')
      await vi.waitFor(() => expect(readdirSync(directory).filter((name) => name.endsWith('.json'))).toHaveLength(1), 5000)
      const [file] = readdirSync(directory).filter((name) => name.endsWith('.json'))
      const yesterday = Date.now() / 1000 - 86_400
      utimesSync(join(directory, file), yesterday, yesterday)

      const later = setUp(async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 }))
      later.site.asked = 1
      later.service.lists = new PageLists(directory)
      const known = await later.service.chapterPages('moving', 'https://a.test/c/1', { atOnce: true })
      expect(known.ok && known.value.images[0]).toBe('https://pictures.test/t1/1.jpg')
      await vi.waitFor(() => expect(later.site.asked).toBe(2), 5000)
      // The window still asks for yesterday's address.
      await vi.waitFor(async () => expect((await later.open('https://pictures.test/t1/1.jpg')).status).toBe(200), 5000)
      // Today's list takes the place of yesterday's, before anything else is written there.
      await vi.waitFor(async () => expect((await new PageLists(directory).read('https://a.test/c/1'))?.value.images[0]).toBe('https://pictures.test/t2/1.jpg'), 5000)

      const offline = setUp(async () => answer(''))
      offline.site.chapterPages = async () => { throw new TypeError('net::ERR_INTERNET_DISCONNECTED') }
      offline.service.lists = new PageLists(directory)
      expect((await offline.service.chapterPages('moving', 'https://a.test/c/1', { atOnce: true })).ok).toBe(true)
      expect((await offline.service.chapterPages('moving', 'https://a.test/c/2', { atOnce: true })).ok).toBe(false)

      writeFileSync(join(directory, file), '{"chapterUrl":"https://a.test/c/1","images":["file:///C:/x"]}')
      expect(await new PageLists(directory).read('https://a.test/c/1')).toBeNull()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('that are known here are told without asking the site: many chapters are looked at when their translations leave as a file', async () => {
    vi.useRealTimers()
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    try {
      const lists = new PageLists(directory)
      await lists.write({ chapterUrl: 'https://a.test/c/1', images: ['https://pictures.test/t1/1.jpg'] })
      const { service, site } = setUp(async () => answer(''))
      expect(await service.pagesHere('moving', 'https://a.test/c/1')).toBeNull()
      service.lists = lists
      expect(await service.pagesHere('moving', 'https://a.test/c/1')).toEqual(['https://pictures.test/t1/1.jpg'])
      expect(await service.pagesHere('moving', 'https://a.test/c/2')).toBeNull()
      expect(site.asked).toBe(0)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('still open their chapter weeks later when pictures of it are here, whatever became of its site', async () => {
    vi.useRealTimers()
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    try {
      const chapterUrl = 'https://a.test/c/1'
      const lists = new PageLists(directory)
      await lists.write({ chapterUrl, images: ['https://pictures.test/t1/1.jpg', 'https://pictures.test/t1/2.jpg'] })
      const weeksAgo = Date.now() / 1000 - 21 * 86_400
      for (const name of readdirSync(directory)) utimesSync(join(directory, name), weeksAgo, weeksAgo)
      for (const here of [true, false]) {
        const { service, site } = setUp(async () => answer(''))
        site.chapterPages = async () => { throw new TypeError('net::ERR_INTERNET_DISCONNECTED') }
        service.lists = lists
        service.pictures = { makeWay: () => {}, sizes: async (urls: string[]) => urls.map((_, index) => (here && index === 1 ? { width: 800, height: 1200 } : null)) } as unknown as WebPictures
        expect((await service.chapterPages('moving', chapterUrl, { atOnce: true })).ok).toBe(here)
        // A download asks the site, always.
        expect((await service.chapterPages('moving', chapterUrl, { fresh: true })).ok).toBe(false)
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('that are more by now follow a moment later, and count for Enhance as well', async () => {
    vi.useRealTimers()
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    const lists = new PageLists(directory)
    try {
      const pages = (count: number): string[] => Array.from({ length: count }, (_, n) => `https://pictures.test/t1/${n + 1}.jpg`)
      for (const [chapter, before, now, told] of [['grown', 2, 3, true], ['same', 2, 2, false]] as const) {
        const chapterUrl = `https://a.test/c/${chapter}`
        await lists.write({ chapterUrl, images: pages(before) })
        const yesterday = Date.now() / 1000 - 86_400
        // The list of the round before may still be on its way to the disk, under another name.
        for (const name of readdirSync(directory).filter((file) => file.endsWith('.json'))) utimesSync(join(directory, name), yesterday, yesterday)
        const { service, site } = setUp(async () => answer(''))
        let giveAnswer = (): void => {}
        site.chapterPages = async () => { site.asked++; await new Promise<void>((resolve) => { giveAnswer = resolve }); return { chapterUrl, images: pages(now), sizes: [] } }
        service.lists = lists
        const news: string[][] = []
        service.onPagesChanged = ({ images }) => news.push(images)
        const known = await service.chapterPages('moving', chapterUrl, { atOnce: true })
        expect(known.ok && known.value.images).toHaveLength(before)
        // Enhance and translation name a page by its number: they wait for the same list the reader is about to show.
        const enhance = service.findChapterPages(chapterUrl)
        await vi.waitFor(() => expect(site.asked).toBe(1))
        giveAnswer()
        expect(await enhance).toHaveLength(now)
        expect(news.map((images) => images.length)).toEqual(told ? [now] : [])
        expect(site.asked).toBe(1)
      }
      await lists.clear()
      expect(await lists.read('https://a.test/c/grown')).toBeNull()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('of a site that hands out new ones every time stay the ones that the pictures here go by, and lead to where the others are now', async () => {
    vi.useRealTimers()
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    const chapterUrl = 'https://a.test/c/1'
    /** The same two files, or two others, under addresses with a key of their own for each visit. */
    const pages = (visit: number, folder = 'scans'): string[] => [1, 2].map((n) => `https://pictures.test/1/${folder}/${n}.jpg?key=${visit}`)
    const onDisk = async (): Promise<string[] | undefined> => (await new PageLists(directory).read(chapterUrl))?.value.images
    try {
      for (const [now, here, known] of [[pages(2), pages(1), pages(1)], [pages(2), [], pages(2)], [pages(2, 'better'), pages(1), pages(2, 'better')]] as const) {
        await new PageLists(directory).write({ chapterUrl, images: pages(1) })
        const opened: string[] = []
        const { service, site, open } = setUp(async (url) => { opened.push(url); return new Response('x', { status: url.endsWith(`key=${key}`) ? 200 : 403 }) })
        let key = 2
        delete (site as Partial<MovingSite>).pictureName
        site.chapterPages = async () => ({ chapterUrl, images: key === 2 ? [...now] : pages(key), sizes: [] })
        service.lists = new PageLists(directory)
        service.pictures = { makeWay: () => {}, sizes: async (urls: string[]) => urls.map((url) => ((here as readonly string[]).includes(url) ? { width: 800, height: 1200 } : null)) } as unknown as WebPictures
        const list = await service.chapterPages('moving', chapterUrl, { fresh: true })
        expect(list.ok && list.value.images).toEqual(known)
        await new Promise((done) => setTimeout(done, 100))
        expect(await onDisk()).toEqual(known)
        if (known[0] !== pages(1)[0]) continue
        // The page that is still missing comes from its new address, and an hour later from the one it has then.
        expect((await open(known[1])).status).toBe(200)
        expect(opened).toEqual([pages(2)[1]])
        key = 3
        vi.setSystemTime(Date.now() + 60 * 60_000)
        expect((await open(known[1])).status).toBe(200)
        expect(opened.at(-1)).toBe(pages(3)[1])
        vi.useRealTimers()
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('come with the sizes the site stated', async () => {
    const { service } = setUp(async () => answer(''))
    const list = await service.chapterPages('moving', 'https://a.test/c/1')
    expect(await service.pictureSizes(list.ok ? list.value.images : [])).toEqual([{ width: 800, height: 1200, stated: true }, null])
  })
})

describe('chapters that are kept ahead', () => {
  const setUp = (fetch: SourceFetcher = async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 })) => {
    const site = new MovingSite({ fetch, minIntervalMs: 0 }, 'https://a.test')
    const service = new SourceService({ connectors: [site] })
    const way = { made: 0, asked: [] as string[] }
    service.pictures = {
      makeWay: () => { way.made++ }, sizes: async (urls: string[]) => urls.map(() => null),
      ahead: async (url: string, signal: AbortSignal) => { way.asked.push(url); await service.openImage(url, { signal }) }
    } as unknown as WebPictures
    return { site, service, way }
  }
  const never = new AbortController().signal

  it('make way for whoever waits for a page of a site, until a moment after it came', async () => {
    vi.useFakeTimers()
    try {
      const { service, site, way } = setUp()
      let answer = (): void => {}
      site.browse = () => new Promise((resolve) => { answer = () => resolve({ items: [], hasMore: false, page: 1 }) })
      expect(service.busy()).toBe(false)
      const asked = service.browse('moving', 1)
      expect([service.busy(), way.made]).toEqual([true, 1])
      answer()
      await asked
      expect(service.busy()).toBe(true)
      vi.advanceTimersByTime(1600)
      expect(service.busy()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('are looked up without asking their site, also after a start', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    try {
      const { service, site } = setUp()
      service.lists = new PageLists(directory)
      expect(await service.pagesHere('moving', 'https://a.test/c/1')).toBeNull()
      expect(site.asked).toBe(0)
      await service.chapterPages('moving', 'https://a.test/c/1', { fresh: true })
      expect(await service.pagesHere('moving', 'https://a.test/c/1')).toHaveLength(2)
      await vi.waitFor(() => expect(readdirSync(directory).filter((name) => name.endsWith('.json'))).toHaveLength(1))
      const later = setUp()
      later.service.lists = new PageLists(directory)
      expect(await later.service.pagesHere('moving', 'https://a.test/c/1')).toHaveLength(2)
      expect(later.site.asked).toBe(0)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('have their pages looked up again when an address of theirs stopped working since', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    try {
      const chapterUrl = 'https://a.test/c/1'
      await new PageLists(directory).write({ chapterUrl, images: ['https://pictures.test/t1/1.jpg', 'https://pictures.test/t1/2.jpg'] })
      for (const name of readdirSync(directory)) utimesSync(join(directory, name), Date.now() / 1000 - 86_400, Date.now() / 1000 - 86_400)
      const { service, site, way } = setUp()
      site.asked = 1
      service.lists = new PageLists(directory)
      await service.fetchAhead('moving', chapterUrl, 'https://pictures.test/t1/2.jpg', never)
      expect(way.asked).toEqual(['https://pictures.test/t1/2.jpg'])
      // One question to the site, and the picture from where it is now.
      expect(site.asked).toBe(2)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('do not count as opened because their addresses had to be looked up again', async () => {
    vi.useFakeTimers()
    try {
      let old = 0
      const { service, site } = setUp(async (url) => new Response('x', { status: Number(/t(\d+)/.exec(url)![1]) <= old ? 403 : 200 }))
      await service.chapterPages('moving', 'https://a.test/c/open')
      const ahead = async (n: number): Promise<string> => { const list = await service.chapterPages('moving', `https://a.test/c/${n}`, { fresh: true, ahead: true }); return list.ok ? list.value.images[0] : '' }
      const pages: string[] = []
      for (let n = 0; n < 19; n++) pages.push(await ahead(n))
      // The servers have moved on.
      vi.advanceTimersByTime(20 * 60_000)
      old = site.asked
      for (const [n, page] of pages.entries()) await service.fetchAhead('moving', `https://a.test/c/${n}`, page, never)
      for (let n = 20; n < 30; n++) await ahead(n)
      expect((await service.openImage('https://pictures.test/t1/1.jpg', { signal: never })).status).toBe(200)
    } finally {
      vi.useRealTimers()
    }
  })

  it('never push the list of the chapter that is open out of the memory', async () => {
    vi.useFakeTimers()
    try {
      const { service, site } = setUp()
      await service.chapterPages('moving', 'https://a.test/c/open')
      for (let n = 0; n < 40; n++) await service.chapterPages('moving', `https://a.test/c/${n}`, { fresh: true, ahead: true })
      vi.advanceTimersByTime(20 * 60_000)
      const before = site.asked
      // Its server has moved on: the chapter is found by the address of its page, and asked for again.
      expect((await service.openImage('https://pictures.test/t1/1.jpg', { signal: never })).status).toBe(200)
      expect(site.asked).toBe(before + 1)
    } finally {
      vi.useRealTimers()
    }
  })
})

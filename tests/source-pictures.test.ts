/** What the sites' own code knows about pictures: which cover to take, page sizes, addresses that change. */
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageLists } from '../src/main/page-lists'
import { AzoraConnector } from '../src/main/sources/azorafly'
import { BaseConnector, coverSrcsetUrl, largestSrcsetUrl, statedSize, type SourceFetcher } from '../src/main/sources/base'
import { MangaDexConnector } from '../src/main/sources/mangadex'
import { SourceService } from '../src/main/sources/service'
import { findWorks, readPages } from '../src/main/sources/structure'
import { ThreeAsqConnector } from '../src/main/sources/three-asq'
import type { WebPictures } from '../src/main/web-pictures'
import type { SourceInfo, SourceListing } from '../src/shared/sources'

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

  it('come with the chapter from 3asq, Azora and added sites', async () => {
    const tag = (n: number): string => `<img class="wp-manga-chapter-img" src="https://a.test/${n}.jpg" width="${800 + n}" height="1200">`
    const asq = new ThreeAsqConnector({ fetch: async () => answer(tag(1) + tag(2)), minIntervalMs: 0 })
    expect((await asq.chapterPages('https://3asq.online/manga/x/1/')).sizes).toEqual([{ width: 801, height: 1200 }, { width: 802, height: 1200 }])
    const azora = new AzoraConnector({ fetch: async () => answer('<img src="https://storage.azorafly.com/a/1.webp" width="690" height="14275"><img src="https://storage.azorafly.com/a/2.webp">'), minIntervalMs: 0 })
    expect((await azora.chapterPages('https://azorafly.com/series/x/chapter-1')).sizes).toEqual([{ width: 690, height: 14_275 }, null])
    expect(readPages(`<div>${[1, 2, 3].map((n) => `<p>${tag(n).replace(/class="[^"]*"/, '')}</p>`).join('')}</div>`, 'https://a.test/c/1/').sizes?.[2]).toEqual({ width: 803, height: 1200 })
  })

  it('are left out when the site says nothing', async () => {
    const asq = new ThreeAsqConnector({ fetch: async () => answer('<img class="wp-manga-chapter-img" src="https://a.test/1.jpg">'), minIntervalMs: 0 })
    expect(await asq.chapterPages('https://3asq.online/manga/x/1/')).toEqual({ chapterUrl: 'https://3asq.online/manga/x/1/', images: ['https://a.test/1.jpg'] })
  })
})

it('a MangaDex page has one name, whatever server it comes from', () => {
  const connector = new MangaDexConnector({ fetch: async () => answer('') })
  const page = 'data/3303dd03ac8d27452cce3f2a882e94b2/1-f7a76de10d346de7ba01786762ebbedc666b412ad0d4b73baa330a2a392dbcdd.png'
  const names = [`https://cache1.mangadex.network/token-one/${page}`, `https://uploads.mangadex.org/${page}`].map((url) => connector.pictureName(url))
  expect(names[0]).toBe(names[1])
  expect(connector.pictureName('https://uploads.mangadex.org/covers/abc/def.jpg.512.jpg')).toBe('https://uploads.mangadex.org/covers/abc/def.jpg.512.jpg')
})

/** A site whose page addresses carry a token that is new each time. */
class MovingSite extends BaseConnector {
  readonly info: SourceInfo = { id: 'mangadex', name: 'Moving', baseUrl: 'https://a.test', language: 'en', hasSearch: false }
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
    const site = new MovingSite({ fetch, minIntervalMs: 0 })
    const service = new SourceService({ connectors: [site] })
    return { site, service, open: (url: string) => service.openImage(url, { signal: new AbortController().signal }) }
  }

  it('are known for ten minutes, so a chapter opened again does not ask', async () => {
    const { site, service } = setUp(async () => answer(''))
    await service.chapterPages('mangadex', 'https://a.test/c/1')
    await service.chapterPages('mangadex', 'https://a.test/c/1')
    expect(await service.findChapterPages('https://a.test/c/1')).toHaveLength(2)
    expect(site.asked).toBe(1)
    vi.advanceTimersByTime(11 * 60_000)
    await service.chapterPages('mangadex', 'https://a.test/c/1')
    expect(site.asked).toBe(2)
  })

  it('are asked for once more when they have stopped working, for all pages together', async () => {
    const { site, open, service } = setUp(async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 }))
    await service.chapterPages('mangadex', 'https://a.test/c/1')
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
    await service.chapterPages('mangadex', 'https://a.test/c/1')
    vi.advanceTimersByTime(6000)
    expect((await open('https://pictures.test/t1/1.jpg')).status).toBe(200)
  })

  it('are kept for the next days: the chapter opens at once, without a connection too, and the site is asked meanwhile', async () => {
    vi.useRealTimers()
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    try {
      const first = setUp(async () => answer(''))
      first.service.lists = new PageLists(directory)
      await first.service.chapterPages('mangadex', 'https://a.test/c/1')
      await vi.waitFor(() => expect(readdirSync(directory).filter((name) => name.endsWith('.json'))).toHaveLength(1))
      const [file] = readdirSync(directory)
      const yesterday = Date.now() / 1000 - 86_400
      utimesSync(join(directory, file), yesterday, yesterday)

      const later = setUp(async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 }))
      later.site.asked = 1
      later.service.lists = new PageLists(directory)
      const known = await later.service.chapterPages('mangadex', 'https://a.test/c/1', { atOnce: true })
      expect(known.ok && known.value.images[0]).toBe('https://pictures.test/t1/1.jpg')
      await vi.waitFor(() => expect(later.site.asked).toBe(2))
      // The window still asks for yesterday's address.
      await vi.waitFor(async () => expect((await later.open('https://pictures.test/t1/1.jpg')).status).toBe(200))

      const offline = setUp(async () => answer(''))
      offline.site.chapterPages = async () => { throw new TypeError('net::ERR_INTERNET_DISCONNECTED') }
      offline.service.lists = new PageLists(directory)
      expect((await offline.service.chapterPages('mangadex', 'https://a.test/c/1', { atOnce: true })).ok).toBe(true)
      expect((await offline.service.chapterPages('mangadex', 'https://a.test/c/2', { atOnce: true })).ok).toBe(false)

      writeFileSync(join(directory, file), '{"chapterUrl":"https://a.test/c/1","images":["file:///C:/x"]}')
      expect(await new PageLists(directory).read('https://a.test/c/1')).toBeNull()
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
        service.pictures = { sizes: async (urls: string[]) => urls.map((_, index) => (here && index === 1 ? { width: 800, height: 1200 } : null)) } as unknown as WebPictures
        expect((await service.chapterPages('mangadex', chapterUrl, { atOnce: true })).ok).toBe(here)
        // A download asks the site, always.
        expect((await service.chapterPages('mangadex', chapterUrl, { fresh: true })).ok).toBe(false)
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
        const known = await service.chapterPages('mangadex', chapterUrl, { atOnce: true })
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

  it('come with the sizes the site stated', async () => {
    const { service } = setUp(async () => answer(''))
    const list = await service.chapterPages('mangadex', 'https://a.test/c/1')
    expect(await service.pictureSizes(list.ok ? list.value.images : [])).toEqual([{ width: 800, height: 1200, stated: true }, null])
  })
})

it('a picture is asked for on the address its site uses now, one that lies elsewhere stays where it is', async () => {
  const asked: string[] = []
  const site = new ThreeAsqConnector({
    minIntervalMs: 0, backoffMs: 0,
    fetch: async (url) => { asked.push(url); if (url.startsWith('https://3asq.online')) throw new TypeError('net::ERR_NAME_NOT_RESOLVED'); return answer('<title>x</title>') }
  })
  await site.browse(1)
  asked.length = 0
  const signal = new AbortController().signal
  await site.openImage('https://3asq.online/wp-content/1.jpg', { signal })
  await site.openImage('https://pictures.test/2.jpg', { signal })
  expect(asked).toEqual(['https://3asq.org/wp-content/1.jpg', 'https://pictures.test/2.jpg'])
})

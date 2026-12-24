/** What the sites' own code knows about pictures: which cover to take, page sizes, addresses that change. */
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageLists } from '../src/main/page-lists'
import { BaseConnector, coverSrcsetUrl, largestSrcsetUrl, statedSize, type SourceFetcher } from '../src/main/sources/base'
import { SourceService } from '../src/main/sources/service'
import { findWorks, readPages } from '../src/main/sources/structure'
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

    const tag = (n: number): string => `<img class="wp-manga-chapter-img" src="https://a.test/${n}.jpg" width="${800 + n}" height="1200">`
    expect(readPages(`<div>${[1, 2, 3].map((n) => `<p>${tag(n).replace(/class="[^"]*"/, '')}</p>`).join('')}</div>`, 'https://a.test/c/1/').sizes?.[2]).toEqual({ width: 803, height: 1200 })
  })

  it('are left out when the site says nothing', async () => {
  })
})

  const page = 'data/3303dd03ac8d27452cce3f2a882e94b2/1-f7a76de10d346de7ba01786762ebbedc666b412ad0d4b73baa330a2a392dbcdd.png'
  expect(names[0]).toBe(names[1])
})

/** A site whose page addresses carry a token that is new each time. */
class MovingSite extends BaseConnector {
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
    expect(await service.findChapterPages('https://a.test/c/1')).toHaveLength(2)
    expect(site.asked).toBe(1)
    vi.advanceTimersByTime(11 * 60_000)
    expect(site.asked).toBe(2)
  })

  it('are asked for once more when they have stopped working, for all pages together', async () => {
    const { site, open, service } = setUp(async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 }))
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
    vi.advanceTimersByTime(6000)
    expect((await open('https://pictures.test/t1/1.jpg')).status).toBe(200)
  })

  it('are kept for the next days: the chapter opens at once, without a connection too, and the site is asked meanwhile', async () => {
    vi.useRealTimers()
    const directory = mkdtempSync(join(tmpdir(), 'web-chapters-'))
    try {
      const first = setUp(async () => answer(''))
      first.service.lists = new PageLists(directory)
      await vi.waitFor(() => expect(readdirSync(directory).filter((name) => name.endsWith('.json'))).toHaveLength(1))
      const [file] = readdirSync(directory)
      const yesterday = Date.now() / 1000 - 86_400
      utimesSync(join(directory, file), yesterday, yesterday)

      const later = setUp(async (url) => new Response('x', { status: url.includes('/t1/') ? 403 : 200 }))
      later.site.asked = 1
      later.service.lists = new PageLists(directory)
      expect(known.ok && known.value.images[0]).toBe('https://pictures.test/t1/1.jpg')
      await vi.waitFor(() => expect(later.site.asked).toBe(2))
      // The window still asks for yesterday's address.
      await vi.waitFor(async () => expect((await later.open('https://pictures.test/t1/1.jpg')).status).toBe(200))

      const offline = setUp(async () => answer(''))
      offline.site.chapterPages = async () => { throw new TypeError('net::ERR_INTERNET_DISCONNECTED') }
      offline.service.lists = new PageLists(directory)

      writeFileSync(join(directory, file), '{"chapterUrl":"https://a.test/c/1","images":["file:///C:/x"]}')
      expect(await new PageLists(directory).read('https://a.test/c/1')).toBeNull()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('come with the sizes the site stated', async () => {
    const { service } = setUp(async () => answer(''))
    expect(await service.pictureSizes(list.ok ? list.value.images : [])).toEqual([{ width: 800, height: 1200, stated: true }, null])
  })
})

it('a picture is asked for on the address its site uses now, one that lies elsewhere stays where it is', async () => {
  const asked: string[] = []
    minIntervalMs: 0, backoffMs: 0,
  })
  await site.browse(1)
  asked.length = 0
  const signal = new AbortController().signal
  await site.openImage('https://pictures.test/2.jpg', { signal })
})

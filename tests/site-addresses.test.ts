/**
 * A site with several addresses: what happens to it when a connection is lost, when it moves, and
 * when one of its addresses belongs to somebody else by now. No network.
 */
import { describe, expect, it, vi } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { BaseConnector, type SourceConnectorOptions } from '../src/main/sources/base'
import { createSourceConnector, createSourceConnectors } from '../src/main/sources'
import { SourceService } from '../src/main/sources/service'
import { BUILT_IN_SOURCES, type SourceInfo, type SourceListing } from '../src/shared/sources'

const FIRST = 'https://first.test'
const SECOND = 'https://second.test'
const MINUTE = 60_000

class TwoAddresses extends BaseConnector {
  readonly imageHostSuffixes = ['first.test', 'second.test']

  constructor(options: Omit<SourceConnectorOptions, 'mirrors'>) {
    super({ minIntervalMs: 0, backoffMs: 0, ...options, mirrors: [FIRST, SECOND] })
  }
  /** What the site shows at an address it has now, or at one that was kept. */
  page = (url = `${this.base}/list`): Promise<string> => this.get(url)
  async browse(): Promise<SourceListing> { return { items: [], hasMore: false, page: 1 } }
  async search(): Promise<SourceListing> { return { items: [], hasMore: false, page: 1 } }
  async details(): Promise<never> { throw new Error('not asked for') }
  async chapterPages(): Promise<never> { throw new Error('not asked for') }
}

/** A site at both addresses; `down` names the hosts that cannot be reached at the moment. */
function site(down: Set<string>) {
  const asked: string[] = []
  let now = 0
  const connector = new TwoAddresses({
    now: () => now,
    fetch: async (url) => {
      asked.push(url)
      if (down.has(new URL(url).host)) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
      return new Response(`answered by ${new URL(url).host}`)
    }
  })
  return { connector, asked, wait: (ms: number) => { now += ms } }
}

describe('a site with several addresses', () => {
  it('is asked at its first address again after a lost connection, not at the last one that was tried', async () => {
    const down = new Set(['first.test', 'second.test'])
    const { connector, asked } = site(down)
    await expect(connector.page()).rejects.toMatchObject({ code: 'offline' })
    down.clear()
    asked.length = 0
    expect(await connector.page()).toBe('answered by first.test')
    expect(asked).toEqual([`${FIRST}/list`])
  })

  it('goes on at its other address while the first cannot be reached, with addresses that were kept from the first too', async () => {
    const { connector, asked } = site(new Set(['first.test']))
    expect(await connector.page()).toBe('answered by second.test')
    asked.length = 0
    expect(await connector.page(`${FIRST}/work/9`)).toBe('answered by second.test')
    await connector.openImage(`${FIRST}/pages/1.png`, { signal: new AbortController().signal })
    await connector.openImage('https://pictures.test/2.png', { signal: new AbortController().signal })
    expect(asked).toEqual([`${SECOND}/work/9`, `${SECOND}/pages/1.png`, 'https://pictures.test/2.png'])
  })

  it('looks for the first address again after a while: the other one may answer everything and be somebody else', async () => {
    const down = new Set(['first.test'])
    const { connector, asked, wait } = site(down)
    await connector.page()
    down.clear()
    expect(await connector.page()).toBe('answered by second.test')
    wait(6 * MINUTE)
    asked.length = 0
    expect(await connector.page()).toBe('answered by first.test')
    expect(asked).toEqual([`${FIRST}/list`])
  })

  it('comes back to the first address when the other one stops answering', async () => {
    const down = new Set(['first.test'])
    const { connector } = site(down)
    await connector.page()
    down.clear()
    down.add('second.test')
    expect(await connector.page()).toBe('answered by first.test')
  })
})


  it('has its works again as soon as the connection is back, without a new start', async () => {
    let online = false
    const hosts = new Set<string>()
      minIntervalMs: 0, backoffMs: 0,
      fetch: async (url) => {
        hosts.add(new URL(url).host)
        if (!online) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
        // Its other names were given up long ago: one is nobody's, the other a forum that answers every address.
      }
    })
    await expect(connector.browse(1)).rejects.toMatchObject({ code: 'offline' })
    online = true
    expect((await connector.browse(1)).items.map((work) => work.title)).toEqual(['One Piece'])
  })

  it('stays where it is after one page that took too long', async () => {
    vi.useFakeTimers()
    try {
      let slow = true
        minIntervalMs: 0, backoffMs: 0, maxRetries: 0, timeoutMs: 1000,
        fetch: (url, { signal }) => (slow
          ? new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))) })
      })
      // The list that says more, then the one it always had.
      const first = expect(connector.browse(1)).rejects.toMatchObject({ code: 'timeout' })
      await vi.advanceTimersByTimeAsync(2100)
      await first
      slow = false
      expect((await connector.browse(1)).items).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a site that is somewhere else by now', () => {
  const NEW = 'https://new-home.test'
  const OLD = 'https://old-home.test'
  /** Answers nothing, and notes who was asked. */
  const asking = (asked: string[]): SourceConnectorOptions => ({ minIntervalMs: 0, backoffMs: 0, maxRetries: 0, fetch: async (url) => { asked.push(url); return new Response('', { status: 404 }) } })

  it.each(BUILT_IN_SOURCES)('%s is only asked there, and says so', async (id) => {
    const asked: string[] = []
    const site = createSourceConnector(id, { ...asking(asked), mirrors: [NEW], former: [OLD], pictures: ['cdn.test'] })
    expect(site.info.baseUrl).toBe(NEW)
    expect(new SourceService({ connectors: [site] }).webImageHosts()).toEqual(expect.arrayContaining(['new-home.test', 'old-home.test', 'cdn.test']))
    const uuid = '0b0c1d2e-0000-4000-8000-000000000001'
    for (const [work, chapter] of [[`${OLD}/manga/a/`, `${OLD}/manga/a/1/`], [`${OLD}/title/${uuid}`, `${OLD}/chapter/${uuid}`], [`${OLD}/series/a`, `${OLD}/chapters/a`], [`${OLD}/novel/a`, `${OLD}/novel/a/1`]]) {
      for (const question of [() => site.browse(1), () => site.newest?.(), () => site.mostRead?.(), () => site.search('a work'), () => site.details(work), () => site.chapterPages(chapter), () => site.novelChapter?.(chapter)]) await Promise.resolve(question()).catch(() => null)
    }
    expect(asked.length).toBeGreaterThan(4)
    expect([...new Set(asked.map((url) => new URL(url).hostname.replace(/^api\./, '')))]).toEqual(['new-home.test'])
  })
  it('without a word about it every one is where its connector says, in the order they are shown', () => {
    const asked: string[] = []
    expect(createSourceConnectors(asking(asked)).map(({ info }) => [info.id, info.baseUrl])).toEqual([
    ])
  })
  it('names its works, chapters and data by the new address', async () => {
    const uuid = '0b0c1d2e-0000-4000-8000-000000000001'
    const answers: Record<string, unknown> = {
      '/manga': { result: 'ok', data: [{ id: uuid, attributes: { title: { en: 'A Work' }, availableTranslatedLanguages: ['en'] }, relationships: [{ type: 'cover_art', attributes: { fileName: 'c.png' } }] }] },
      '/api/novels/': { results: [{ slug: 'a-work', arabic: 'عمل', num_chapters: 3 }] }
    }
    const fetch = async (url: string) => new Response(JSON.stringify(answers[new URL(url).pathname] ?? {}))
    expect((await dex.search('work')).items[0]).toMatchObject({ url: `${NEW}/title/${uuid}`, thumbnail: `https://uploads.new-home.test/covers/${uuid}/c.png.512.jpg` })
    expect((await club.search('عمل')).items[0].url).toBe('https://www.new-home.test/novel/a-work')
  })
  it('gives pages and pictures that were kept from before, and never knocks at the old address, also when the new one is silent', async () => {
    const asked: string[] = []
    const site = new AddedSiteConnector(
      { id: 'custom:old-home.test', name: 'Old', baseUrl: NEW, language: 'en', recipe: { render: [], works: 'work/*', list: '/?page={n}', search: null } },
      { minIntervalMs: 0, backoffMs: 0, maxRetries: 2, former: [OLD, 'https://first-home.test'], fetch: async (url) => { asked.push(url); throw new TypeError('fetch failed') } }
    )
    expect(new SourceService({ connectors: [site] }).webImageHosts()).toEqual(['new-home.test', 'old-home.test', 'first-home.test'])
    await expect(site.details(`${OLD}/work/a/`)).rejects.toMatchObject({ code: 'offline' })
    await expect(site.fetchImage('https://first-home.test/covers/a.jpg')).rejects.toMatchObject({ code: 'offline' })
    await expect(site.openImage(`${OLD}/covers/b.jpg`, { signal: new AbortController().signal })).rejects.toThrow()
    const shown: string[] = []
    const built = new AddedSiteConnector({ ...site.site, recipe: { ...site.site.recipe, render: ['work'] } }, { former: [OLD], fetch: async () => new Response(''), render: async (url) => { shown.push(url); return '' } })
    await built.details(`${OLD}/work/a/`).catch(() => null)
    expect(shown).toEqual([`${NEW}/work/a/`])
    // An address that only begins like one of its own belongs to somebody else.
    await expect(site.openImage(`${OLD}.example.com/c.jpg`, { signal: new AbortController().signal })).rejects.toThrow()
    expect([...new Set(asked)]).toEqual([`${NEW}/work/a/`, `${NEW}/covers/a.jpg`, `${NEW}/covers/b.jpg`, `${OLD}.example.com/c.jpg`])
  })
})

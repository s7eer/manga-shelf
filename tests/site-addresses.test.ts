/**
 * A site with several addresses: what happens to it when a connection is lost, when it moves, and
 * when one of its addresses belongs to somebody else by now. No network.
 */
import { describe, expect, it, vi } from 'vitest'
import { BaseConnector, type SourceConnectorOptions } from '../src/main/sources/base'
import type { SourceInfo, SourceListing } from '../src/shared/sources'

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

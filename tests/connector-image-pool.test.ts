/**
 * Unit tests for the shared connector plumbing: HTML requests stay serial with
 * a minimum gap between starts, while image downloads (covers, chapter pages)
 * run a small parallel pool that skips the gap. No network.
 */
import { describe, expect, it, vi } from 'vitest'
import { BaseConnector } from '../src/main/sources/base'
import type { SourceFetcher } from '../src/main/sources/base'
import type { SourceInfo, SourceListing } from '../src/shared/sources'
import { LookupError } from '../src/main/lookup'

class TestConnector extends BaseConnector {
  readonly info: SourceInfo = {
    id: 'hazelwood',
    name: 'pool test',
    baseUrl: 'https://x.test',
    language: 'ar',
    hasSearch: false
  }
  readonly imageHostSuffixes = ['x.test']

  /** Exposes the serial HTML path for testing. */
  fetchPage(name = 'page'): Promise<string> {
    return this.get(`https://x.test/${name}`)
  }

  async browse(): Promise<SourceListing> {
    return { items: [], hasMore: false, page: 1 }
  }
  async search(): Promise<SourceListing> {
    return { items: [], hasMore: false, page: 1 }
  }
  async details(): Promise<never> {
    throw new LookupError('not-found')
  }
  async chapterPages() {
    return { chapterUrl: 'x', images: [] }
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('connector request lanes', () => {
  it('runs image downloads in parallel up to the pool, skipping the minimum gap', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const fetcher: SourceFetcher = async () => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await delay(15)
      inFlight--
      return new Response(new Uint8Array([0xff, 0xd8]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' }
      })
    }
    // The large minIntervalMs must not slow images: all three start together.
    const connector = new TestConnector({ fetch: fetcher, minIntervalMs: 200, imageConcurrency: 3 }, 'https://x.test')
    const results = await Promise.all([
      connector.fetchImage('https://x.test/a.jpg'),
      connector.fetchImage('https://x.test/b.jpg'),
      connector.fetchImage('https://x.test/c.jpg'),
      connector.fetchImage('https://x.test/d.jpg')
    ])
    expect(results).toHaveLength(4)
    expect(results.every((image) => image.bytes.length > 0)).toBe(true)
    // The pool caps the overlap at three; the fourth waits for a free slot.
    expect(maxInFlight).toBe(3)
  })

  it('keeps HTML requests serial with a minimum gap between starts', async () => {
    const starts: number[] = []
    let inFlight = 0
    let maxInFlight = 0
    const fetcher: SourceFetcher = async () => {
      starts.push(Date.now())
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await delay(10)
      inFlight--
      return new Response('<html>ok</html>', { status: 200 })
    }
    const connector = new TestConnector({ fetch: fetcher, minIntervalMs: 30 }, 'https://x.test')
    await Promise.all([connector.fetchPage(), connector.fetchPage(), connector.fetchPage()])
    expect(maxInFlight).toBe(1)
    // Each request starts at least the minimum gap after the previous one.
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(25)
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(25)
  })

  it('lets the next page go when one has been silent for a while, and none past one that is answering', async () => {
    vi.useFakeTimers()
    try {
      const started: string[] = []
      const body = (text: string, ms: number) => new ReadableStream<Uint8Array>({ start: (controller) => { setTimeout(() => { controller.enqueue(new TextEncoder().encode(text)); controller.close() }, ms) } })
      const fetcher: SourceFetcher = (url, { signal }) => {
        const name = url.split('/').pop()!
        started.push(name)
        if (name === 'hangs') return new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))) })
        return Promise.resolve(name === 'busy' ? new Response('later', { status: 429 }) : new Response(body(name, name === 'large' ? 8000 : 0)))
      }
      const connector = new TestConnector({ fetch: fetcher }, 'https://x.test')
      // Somebody opened a work whose page never comes, went back and opened another one.
      const hangs = connector.fetchPage('hangs').catch((error) => error.code)
      const second = connector.fetchPage('large')
      await vi.advanceTimersByTimeAsync(2500)
      expect(started).toEqual(['hangs'])
      await vi.advanceTimersByTimeAsync(700)
      expect(started).toEqual(['hangs', 'large'])
      // A large page on a slow line has the line to itself.
      const third = connector.fetchPage('third')
      await vi.advanceTimersByTimeAsync(7000)
      expect(started.filter((name) => name !== 'hangs')).toEqual(['large'])
      await vi.advanceTimersByTimeAsync(1500)
      expect([await second, await third]).toEqual(['large', 'third'])
      // Neither does anybody pass a site that asked for patience.
      const busy = connector.fetchPage('busy').catch((error) => error.code)
      const after = connector.fetchPage('after')
      await vi.advanceTimersByTimeAsync(4000)
      expect(started).not.toContain('after')
      await vi.advanceTimersByTimeAsync(60_000)
      expect([await busy, await after, await hangs]).toEqual(['rate-limited', 'after', 'timeout'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks a second time for a page that gets no answer, and takes the first that comes', async () => {
    vi.useFakeTimers()
    try {
      const stopped: number[] = []
      let calls = 0
      const fetcher: SourceFetcher = (_url, { signal }) => {
        const call = ++calls
        signal.addEventListener('abort', () => stopped.push(call))
        return call === 1 ? new Promise(() => {}) : Promise.resolve(new Response('the page'))
      }
      const page = new TestConnector({ fetch: fetcher }, 'https://x.test').fetchPage()
      await vi.advanceTimersByTimeAsync(5900)
      expect(calls).toBe(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(await page).toBe('the page')
      expect(calls).toBe(2)
      expect(stopped).toEqual([1])
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries and mirror-rotation still work on the image lane', async () => {
    let calls = 0
    const fetcher: SourceFetcher = async (url) => {
      calls++
      if (calls === 1) return new Response('slow down', { status: 429 })
      return new Response(new Uint8Array([0x89, 0x50]), { status: 200, headers: { 'content-type': 'image/png' } })
    }
    const connector = new TestConnector({ fetch: fetcher, minIntervalMs: 0, backoffMs: 0, maxRetries: 2 }, 'https://x.test')
    const image = await connector.fetchImage('https://x.test/a.png')
    expect(calls).toBe(2)
    expect(image.contentType).toBe('image/png')
  })
})
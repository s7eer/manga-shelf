/**
 * Live smoke test for the Weeb Central connector against the real site. Opt-in:
 *   MANGA_SHELF_SOURCES_LIVE=1 npx vitest run tests/weeb-central-live.test.ts
 * Skipped otherwise, so `npm test` stays offline and fast.
 */
import { describe, expect, it } from 'vitest'
import { WeebCentralConnector } from '../src/main/sources/weeb-central'

const live = process.env.MANGA_SHELF_SOURCES_LIVE === '1'

const connector = new WeebCentralConnector({
  fetch: (url, init) => fetch(url, init),
  minIntervalMs: 350,
  timeoutMs: 20_000
})

describe.skipIf(!live)('Weeb Central against the live site', () => {
  it('browses the catalog', async () => {
    const listing = await connector.browse(1)
    expect(listing.items.length).toBeGreaterThan(0)
    for (const item of listing.items) {
      expect(item.url).toMatch(/^https:\/\/weebcentral\.com\/series\/[^/]+\/[^/]+$/)
      expect(item.title.length).toBeGreaterThan(0)
    }
    // Covers are derived from the series id; most of them resolve.
    const withCover = listing.items.filter((item) => item.thumbnail)
    expect(withCover.length).toBe(listing.items.length)
  }, 30_000)

  it('searches', async () => {
    const listing = await connector.search('bleach')
    expect(listing.items.length).toBeGreaterThan(0)
    expect(listing.items.some((item) => /bleach/i.test(item.title))).toBe(true)
  }, 30_000)

  it('opens a work and lists its chapters', async () => {
    const details = await connector.details('https://weebcentral.com/series/01J76XY7E4JCPK14V53BVQWD9Y/Bleach')
    expect(details.title.length).toBeGreaterThan(0)
    expect(details.chapters.length).toBeGreaterThan(0)
    for (const chapter of details.chapters) {
      expect(chapter.url).toMatch(/^https:\/\/weebcentral\.com\/chapters\/[^/]+$/)
      expect(chapter.title.length).toBeGreaterThan(0)
    }
  }, 60_000)

  it('reads the chapter images and downloads one', async () => {
    const details = await connector.details('https://weebcentral.com/series/01J76XY7E4JCPK14V53BVQWD9Y/Bleach')
    const chapter = details.chapters[0]
    const pages = await connector.chapterPages(chapter.url)
    expect(pages.images.length).toBeGreaterThan(0)
    for (const image of pages.images) expect(image).toMatch(/^https:\/\//)
    const image = await connector.fetchImage(pages.images[0])
    expect(image.bytes.length).toBeGreaterThan(1000)
    expect(image.contentType).toMatch(/image/)
  }, 60_000)
})
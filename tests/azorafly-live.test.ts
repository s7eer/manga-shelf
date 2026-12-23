/**
 * Live smoke test for the Azora connector against the real site. Opt-in:
 *   MANGA_SHELF_SOURCES_LIVE=1 npx vitest run tests/azorafly-live.test.ts
 * Skipped otherwise, so `npm test` stays offline and fast.
 */
import { describe, expect, it } from 'vitest'
import { AzoraConnector } from '../src/main/sources/azorafly'

const live = process.env.MANGA_SHELF_SOURCES_LIVE === '1'

const connector = new AzoraConnector({
  fetch: (url, init) => fetch(url, init),
  minIntervalMs: 350,
  timeoutMs: 20_000
})

const SERIES_URL = 'https://azorafly.com/series/for-the-beautiful-juliet'

describe.skipIf(!live)('Azora against the live site', () => {
  it('browses the catalog', async () => {
    const listing = await connector.browse(1)
    expect(listing.items.length).toBeGreaterThan(0)
    expect(listing.hasMore).toBe(true)
    for (const item of listing.items) {
      expect(item.url).toMatch(/^https:\/\/azorafly\.com\/series\/[^/]+$/)
      expect(item.title.length).toBeGreaterThan(0)
    }
  }, 30_000)

  it('searches in Latin text (the site ignores Arabic terms)', async () => {
    const listing = await connector.search('solo')
    expect(listing.items.length).toBeGreaterThan(0)
    expect(listing.items.some((item) => /solo/i.test(item.title))).toBe(true)
  }, 30_000)

  it('opens a work and lists its complete chapter list', async () => {
    const details = await connector.details(SERIES_URL)
    expect(details.title.length).toBeGreaterThan(0)
    expect(details.chapters.length).toBeGreaterThan(100)
    expect(details.latestChapter).toMatch(/^(\d+(?:\.\d+)?|الفصل \d+)/)
    for (const chapter of details.chapters) {
      expect(chapter.url).toMatch(/^https:\/\/azorafly\.com\/series\/for-the-beautiful-juliet\/chapter-[^/]+$/)
      expect(chapter.title.length).toBeGreaterThan(0)
    }
  }, 60_000)

  it('reads a free chapter and downloads one page', async () => {
    const details = await connector.details(SERIES_URL)
    const chapter = details.chapters.find((candidate) => candidate.number === 1)
    expect(chapter).toBeDefined()
    const pages = await connector.chapterPages(chapter!.url)
    expect(pages.images.length).toBeGreaterThan(0)
    for (const image of pages.images) expect(image).toMatch(/^https:\/\/storage\.azorafly\.com\/.+\.(jpe?g|png|webp)$/i)
    const image = await connector.fetchImage(pages.images[0])
    expect(image.bytes.length).toBeGreaterThan(1000)
    expect(image.contentType).toMatch(/image/)
  }, 60_000)
}, )
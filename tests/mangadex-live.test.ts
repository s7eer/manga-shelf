/**
 * Live smoke test for the MangaDex connector against the real API. Opt-in:
 *   MANGA_SHELF_SOURCES_LIVE=1 npx vitest run tests/mangadex-live.test.ts
 * Skipped otherwise, so `npm test` stays offline and fast.
 */
import { describe, expect, it } from 'vitest'
import { MangaDexConnector } from '../src/main/sources/mangadex'

const live = process.env.MANGA_SHELF_SOURCES_LIVE === '1'

const connector = new MangaDexConnector({
  fetch: (url, init) => fetch(url, init),
  minIntervalMs: 350,
  timeoutMs: 20_000
})

describe.skipIf(!live)('MangaDex against the live API', () => {
  it('browses the catalog with covers', async () => {
    const listing = await connector.browse(1)
    expect(listing.items.length).toBeGreaterThan(0)
    for (const item of listing.items) {
      expect(item.url).toMatch(/^https:\/\/mangadex\.org\/title\/[0-9a-f-]{36}$/)
      expect(item.title.length).toBeGreaterThan(0)
    }
    expect(listing.items.filter((item) => item.thumbnail).length).toBeGreaterThan(0)
    expect(listing.hasMore).toBe(true)
  }, 30_000)

  it('searches', async () => {
    const listing = await connector.search('berserk')
    expect(listing.items.length).toBeGreaterThan(0)
    expect(listing.items.some((item) => /berserk/i.test(item.title))).toBe(true)
  }, 30_000)

  it('opens a work and lists its chapters', async () => {
    const listing = await connector.browse(1)
    const first = listing.items[0]
    const details = await connector.details(first.url)
    expect(details.title.length).toBeGreaterThan(0)
    expect(details.chapters.length).toBeGreaterThan(0)
    for (const chapter of details.chapters) {
      expect(chapter.url).toMatch(/^https:\/\/mangadex\.org\/chapter\/[0-9a-f-]{36}$/)
      expect(chapter.title.length).toBeGreaterThan(0)
    }
    expect(details.latestChapter).toBe(details.chapters[0].title)
  }, 60_000)

  it('reads the chapter pages and downloads one image', async () => {
    const listing = await connector.browse(1)
    const details = await connector.details(listing.items[0].url)
    const pages = await connector.chapterPages(details.chapters[0].url)
    expect(pages.images.length).toBeGreaterThan(0)
    for (const image of pages.images) expect(image).toMatch(/^https:\/\//)
    const image = await connector.fetchImage(pages.images[0])
    expect(image.bytes.length).toBeGreaterThan(1000)
  }, 90_000)
})
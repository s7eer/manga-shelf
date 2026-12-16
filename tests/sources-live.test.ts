/**
 * Live smoke test for the 3asq connector against the real site. Opt-in:
 *   MANGA_SHELF_SOURCES_LIVE=1 npx vitest run tests/sources-live.test.ts
 * Skipped otherwise, so `npm test` stays offline and fast.
 */
import { describe, expect, it } from 'vitest'
import { ThreeAsqConnector } from '../src/main/sources/three-asq'

const live = process.env.MANGA_SHELF_SOURCES_LIVE === '1'

const connector = new ThreeAsqConnector({
  fetch: (url, init) => fetch(url, init),
  minIntervalMs: 350,
  timeoutMs: 20_000
})

describe.skipIf(!live)('3asq against the live site', () => {
  it('browses the catalog', async () => {
    const listing = await connector.browse(1)
    expect(listing.items.length).toBeGreaterThan(0)
    for (const item of listing.items) {
      expect(item.url).toMatch(/^https:\/\/3asq\.(online|org|com)\/manga\/[^/]+\/$/)
      expect(item.title.length).toBeGreaterThan(0)
    }
    // Most covers resolve; a few works genuinely have none.
    const withCover = listing.items.filter((item) => item.thumbnail)
    expect(withCover.length).toBeGreaterThan(listing.items.length / 2)
  }, 30_000)

  it('searches', async () => {
    const listing = await connector.search('one piece')
    expect(listing.items.length).toBeGreaterThan(0)
    expect(listing.items.some((item) => /one piece/i.test(item.title))).toBe(true)
  }, 30_000)

  it('opens a work and lists its chapters', async () => {
    const details = await connector.details('https://3asq.online/manga/skip-beat/')
    expect(details.title.length).toBeGreaterThan(0)
    expect(details.chapters.length).toBeGreaterThan(0)
    for (const chapter of details.chapters) {
      expect(chapter.url).toMatch(/^https:\/\/3asq\.(online|org|com)\/manga\/[^/]+\/[^/]+\/$/)
      expect(chapter.title.length).toBeGreaterThan(0)
    }
  }, 60_000)

  it('reads the chapter images and downloads one', async () => {
    const details = await connector.details('https://3asq.online/manga/skip-beat/')
    const chapter = details.chapters[0]
    const pages = await connector.chapterPages(chapter.url)
    expect(pages.images.length).toBeGreaterThan(0)
    for (const image of pages.images) expect(image).toMatch(/^https:\/\//)
    const dataUrl = await connector.fetchImage(pages.images[0])
    expect(dataUrl.bytes.length).toBeGreaterThan(1000)
    expect(dataUrl.contentType).toMatch(/image/)
  }, 60_000)
})
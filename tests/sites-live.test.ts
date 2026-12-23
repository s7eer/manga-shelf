/**
 * Quality check of the ready-made sites against the live sites. Opt-in:
 *   MANGA_SHELF_SOURCES_LIVE=1 npx vitest run tests/sites-live.test.ts
 * SITES=fareeqx.com,man9a.net limits it to those. Microsoft Edge stands in for the hidden browser.
 */
import { appendFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { imageSize } from '../src/shared/image-size'
import { SITE_CATALOG } from '../src/shared/site-catalog'
import type { PagePurpose } from '../src/shared/sites'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { pageScript } from '../src/main/sources/page-script'
import { missingChapters } from '../src/main/sources/structure'

const live = process.env.MANGA_SHELF_SOURCES_LIVE === '1'
const only = process.env.SITES?.split(',')
let browser: Promise<Browser> | null = null
afterAll(async () => { await (await browser)?.close() })

const render = async (url: string, purpose: PagePurpose): Promise<string> => {
  browser ??= chromium.launch({ channel: 'msedge' })
  const page = await (await browser).newPage({ viewport: { width: 1280, height: 1600 } })
  try {
    await page.goto(url, { waitUntil: 'commit', timeout: 25_000 })
    await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => undefined)
    return await page.evaluate<string>(pageScript(purpose))
  } finally {
    await page.close()
  }
}

describe.skipIf(!live).concurrent('ready-made sites', () => {
  for (const site of SITE_CATALOG.filter((entry) => !only || only.includes(entry.id.slice(7)))) {
    it(site.name, async () => {
      const reader = new AddedSiteConnector(site, { fetch: (url, init) => fetch(url, init), render, minIntervalMs: 200, maxRetries: 1, backoffMs: 800 })
      const listing = await reader.browse(1)
      const second = site.recipe.list ? await reader.browse(2) : null
      const fresh = second?.items.filter((item) => !listing.items.some((other) => other.url === item.url)).length ?? null
      const word = listing.items[2]?.title.match(/[\p{L}\p{N}]{4,}/gu)?.sort((a, b) => b.length - a.length)[0] ?? ''
      const hits = reader.info.hasSearch ? (await reader.search(word)).items : []
      const found = hits.some((item) => item.url === listing.items[2].url)
      const works: string[] = []
      let good = 0
      for (const item of listing.items.slice(1, 4)) {
        const details = await reader.details(item.url)
        const { chapters } = details
        const pages = chapters.length ? (await reader.chapterPages(chapters[chapters.length - 1].url)).images : []
        const size = pages.length ? await reader.fetchImage(pages[Math.floor(pages.length / 2)]).then((image) => imageSize(image.bytes)).catch(() => null) : null
        if (chapters.length && pages.length >= 3 && size && size.width >= 500) good++
        works.push(`"${details.title.slice(0, 32)}" ${chapters.length} ch [${chapters[0]?.number}..${chapters[chapters.length - 1]?.number}] missing ${missingChapters(chapters)}, ${pages.length} pages ${size?.width}px, ${details.status}, ${details.genres.length} genres, "${chapters[0]?.title.slice(0, 40)}"`)
      }
      if (process.env.REPORT) appendFileSync(process.env.REPORT, `\n${site.name}: ${listing.items.length} works, ${listing.items.filter((item) => item.thumbnail).length} covers, page 2 +${fresh}, search "${word}" ${hits.length} ${found ? 'found' : 'NOT FOUND'}\n   ${works.join('\n   ')}`)
      expect(listing.items.length).toBeGreaterThan(5)
      if (second) expect(fresh).toBeGreaterThan(4)
      if (reader.info.hasSearch) expect(found).toBe(true)
      expect(good).toBeGreaterThan(1)
    }, 170_000)
  }
})

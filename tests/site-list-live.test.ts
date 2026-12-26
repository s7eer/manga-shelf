/**
 * A look at a list of sites before it goes to somebody else (docs/site-list.md). It asks the real sites:
 *   SITE_LIST=D:/lists/sites.json npx vitest run tests/site-list-live.test.ts
 * Nothing in the list may be left out, and every site in it has to give works, chapters and a chapter at its address, read as the list says.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { foundIn } from '../src/main/site-list'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { checkSite } from '../src/main/sources/detect-site'

const file = process.env.SITE_LIST
const found = file ? foundIn(readFileSync(file, 'utf8')) : null
const options = { fetch: (url: string, init: RequestInit) => fetch(url, init), minIntervalMs: 1100, maxRetries: 0 }

describe.skipIf(!file)('the list of sites', () => {
  it('is one, and everything in it counts', () => {
    expect(found).toMatchObject({ ok: true, list: { skipped: [] } })
  })
  for (const site of found?.ok ? found.list.sites : []) {
    it(`${site.name ?? site.baseUrl} is at ${site.baseUrl}`, async () => {
      const { problem, site: read } = await checkSite(site.baseUrl, options, () => {}, site.recipe)
      expect(problem, 'what the app says when somebody adds it').toBeUndefined()
      expect(read!.baseUrl, 'where its own pages say it is').toBe(site.baseUrl)
      // A work is known by its address: it has to begin the way the list says, with or without "www".
      const { items } = await new AddedSiteConnector(read!, { ...options, pictures: site.pictures }).browse(1)
      expect([...new Set(items.map((item) => new URL(item.url).origin))]).toEqual([site.baseUrl])
    }, 180_000)
  }
})

/**
 * A look at a list of sites before it is published (docs/site-list.md). It asks the real sites:
 *   SITE_LIST=D:/lists/sites.json npx vitest run tests/site-list-live.test.ts
 * Nothing in the list may be left out, and every site in it has to give works, chapters and a chapter at its address.
 */
import { readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SITE_LIST_RULES } from '../src/main/site-list'
import { createSourceConnector } from '../src/main/sources'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { SITE_CATALOG } from '../src/shared/site-catalog'
import { readSiteList, SITE_LIST_LIMITS, type ListedSite } from '../src/shared/site-list'
import type { BUILT_IN_SOURCES } from '../src/shared/sources'

const file = process.env.SITE_LIST
const list = file ? readSiteList(JSON.parse(readFileSync(file, 'utf8')), SITE_LIST_RULES) : null
/** Works on the first page of a list, at least. */
const FEW = 5

function connectorOf({ id, baseUrl, pictures, recipe }: ListedSite) {
  const options = { fetch: (url: string, init: RequestInit) => fetch(url, init), minIntervalMs: 1100, maxRetries: 0, pictures }
  const ready = SITE_CATALOG.find((site) => site.id === id)
  return ready ? new AddedSiteConnector({ ...ready, baseUrl, recipe: recipe ?? ready.recipe }, options) : createSourceConnector(id as (typeof BUILT_IN_SOURCES)[number], { ...options, mirrors: [baseUrl] })
}

describe.skipIf(!file)('the list of sites', () => {
  it('is one, and everything in it counts', () => {
    expect(list, 'version 1, with a list of sites').not.toBeNull()
    expect(list!.skipped).toEqual([])
    expect(statSync(file!).size).toBeLessThanOrEqual(SITE_LIST_LIMITS.bytes)
  })
  for (const site of list?.sites ?? []) {
    it(`${site.id} is at ${site.baseUrl}`, async () => {
      const connector = connectorOf(site)
      const { items } = await connector.browse(1)
      expect(items.length, 'works on its first page').toBeGreaterThanOrEqual(FEW)
      // A work is known by its address: it has to begin the way the list says, with or without "www".
      expect([...new Set(items.map((item) => new URL(item.url).origin))]).toEqual([site.baseUrl])
      const work = await connector.details(items[0].url)
      const chapter = work.chapters.find((entry) => !entry.locked)
      expect(chapter, `an open chapter of ${work.title}`).toBeDefined()
      expect(new URL(chapter!.url).origin).toBe(site.baseUrl)
      if (work.kind === 'novel') expect((await connector.novelChapter!(chapter!.url)).blocks.length).toBeGreaterThan(5)
      else expect((await connector.chapterPages(chapter!.url)).images.length).toBeGreaterThan(2)
    }, 180_000)
  }
})

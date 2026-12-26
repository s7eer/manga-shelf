/** A site after a lost connection, and one that is somewhere else by now: it is only ever asked where it is today. No network. */
import { describe, expect, it, vi } from 'vitest'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { SourceConnectorOptions } from '../src/main/sources/base'
import { SourceService } from '../src/main/sources/service'
import type { SiteDefinition } from '../src/shared/sites'

const NEW = 'https://new-home.test', OLD = 'https://old-home.test'
const SITE: SiteDefinition = { id: 'custom:old-home.test', name: 'Old', baseUrl: NEW, language: 'en', recipe: { render: [], works: 'work/*', list: '/works?page={n}', search: '/?s={q}' } }
const quick = { minIntervalMs: 0, backoffMs: 0, maxRetries: 0 }
const LIST = Array.from({ length: 6 }, (_, at) => `<a href="/work/w${at}/"><img src="/c/${at}.jpg" alt="Work ${at}"></a>`).join('')

describe('after a lost connection', () => {
  it('a site has its works again as soon as it is back, without a new start', async () => {
    let online = false
    const site = new AddedSiteConnector(SITE, { ...quick, fetch: async () => {
      if (!online) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
      return new Response(LIST)
    } })
    await expect(site.browse(1)).rejects.toMatchObject({ code: 'offline' })
    online = true
    expect((await site.browse(1)).items).toHaveLength(6)
  })
  it('or after one page that took too long', async () => {
    vi.useFakeTimers()
    try {
      let slow = true
      const site = new AddedSiteConnector(SITE, { ...quick, timeoutMs: 1000, fetch: (_url, { signal }) => (slow
        ? new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))) })
        : Promise.resolve(new Response(LIST))) })
      const first = expect(site.browse(1)).rejects.toMatchObject({ code: 'timeout' })
      await vi.advanceTimersByTimeAsync(2100)
      await first
      slow = false
      expect((await site.browse(1)).items).toHaveLength(6)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a site that is somewhere else by now', () => {
  it('is only asked there, and says so', async () => {
    const asked: string[] = []
    const options: SourceConnectorOptions = { ...quick, former: [OLD], pictures: ['cdn.test'], fetch: async (url) => { asked.push(url); return new Response('', { status: 404 }) } }
    const site = new AddedSiteConnector({ ...SITE, recipe: { ...SITE.recipe, more: { at: '/new?page={n}' }, popular: { at: '/most' }, novels: true } }, options)
    expect(site.info.baseUrl).toBe(NEW)
    expect(new SourceService({ connectors: [site] }).webImageHosts()).toEqual(expect.arrayContaining(['new-home.test', 'old-home.test', 'cdn.test']))
    for (const question of [() => site.browse(1), () => site.newest(), () => site.mostRead(), () => site.search('a work'), () => site.details(`${OLD}/work/a/`), () => site.chapterPages(`${OLD}/work/a/1/`), () => site.novelChapter(`${OLD}/work/a/1/`)]) await Promise.resolve(question()).catch(() => null)
    expect(asked.length).toBeGreaterThan(6)
    expect([...new Set(asked.map((url) => new URL(url).origin))]).toEqual([NEW])
  })
  it('gives pages and pictures that were kept from before, and never knocks at the old address, also when the new one is silent', async () => {
    const asked: string[] = []
    const site = new AddedSiteConnector(SITE, { ...quick, maxRetries: 2, former: [OLD, 'https://first-home.test'], fetch: async (url) => { asked.push(url); throw new TypeError('fetch failed') } })
    expect(new SourceService({ connectors: [site] }).webImageHosts()).toEqual(['new-home.test', 'old-home.test', 'first-home.test'])
    await expect(site.details(`${OLD}/work/a/`)).rejects.toMatchObject({ code: 'offline' })
    await expect(site.fetchImage('https://first-home.test/covers/a.jpg')).rejects.toMatchObject({ code: 'offline' })
    await expect(site.openImage(`${OLD}/covers/b.jpg`, { signal: new AbortController().signal })).rejects.toThrow()
    const shown: string[] = []
    const built = new AddedSiteConnector({ ...SITE, recipe: { ...SITE.recipe, render: ['work'] } }, { former: [OLD], fetch: async () => new Response(''), render: async (url) => { shown.push(url); return '' } })
    await built.details(`${OLD}/work/a/`).catch(() => null)
    expect(shown).toEqual([`${NEW}/work/a/`])
    // An address that only begins like one of its own belongs to somebody else.
    await expect(site.openImage(`${OLD}.example.com/c.jpg`, { signal: new AbortController().signal })).rejects.toThrow()
    expect([...new Set(asked)]).toEqual([`${NEW}/work/a/`, `${NEW}/covers/a.jpg`, `${NEW}/covers/b.jpg`, `${OLD}.example.com/c.jpg`])
  })
})

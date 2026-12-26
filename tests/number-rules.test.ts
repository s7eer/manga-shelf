import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { openNumber } from '../src/main/feed/chapter-numbers'
import { NumberRules } from '../src/main/feed/number-rules'
import { SiteTexts } from '../src/main/novel/site-texts'
import { SourceService } from '../src/main/sources/service'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { site } from './feed-play'

const id = 'custom:boats.test'
const address = 'https://boats.test/manga/boats/'
it('reads the site rules once, respects forbidden paths and honours a longer exception', async () => {
  const fetch = vi.fn(async () => new Response('User-agent: *\nDisallow: /manga/*\nAllow: /manga/open/$\nUser-agent: other\nDisallow: /'))
  const rules = new NumberRules(fetch)
  await rules.check(address)
  expect(rules.check(address)).toBe(false)
  expect(rules.check('https://boats.test/manga/open/')).toBe(true)
  expect(rules.check('https://boats.test/manga/open/2')).toBe(false)
  expect(rules.check('https://boats.test/other/')).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('goes by the rules for this app where a site has some', async () => {
  const rules = new NumberRules(async () => new Response('User-agent: *\nAllow: /\n\nUser-agent: MangaShelf\nDisallow: /'))
  await rules.check(address)
  expect(rules.check(address)).toBe(false)
})
it.each([403, 429, 503])('leaves the site alone when robots.txt answers %i', async (status) => {
  const rules = new NumberRules(async () => new Response('', { status }))
  await expect(rules.check(address)).rejects.toBeDefined()
  expect(rules.check(address)).toBe(false)
})
it('reads robots.txt again after a visit was called off', async () => {
  let stop: AbortSignal | undefined
  const fetch = vi.fn((_url: string, init: { signal: AbortSignal }) => new Promise<Response>((_done, fail) => {
    stop = init.signal
    init.signal.addEventListener('abort', () => fail(new Error('aborted')), { once: true })
  }))
  const rules = new NumberRules(fetch)
  const visit = new AbortController()
  const first = rules.check(address, visit.signal)
  visit.abort()
  expect(stop?.aborted).toBe(true)
  await expect(first).rejects.toBeDefined()
  fetch.mockImplementationOnce(async () => new Response('User-agent: *\nAllow: /'))
  await rules.check(address)
  expect(rules.check(address)).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('never asks a foreign address, a removed or closed site, or one whose list is still coming', async () => {
  const fetch = vi.fn(async () => new Response('<h1>Boats</h1>'))
  const connector = new AddedSiteConnector({ ...site(id, 'en'), id, language: 'en', recipe: { works: 'manga/*', list: null, search: null, render: [] } }, { fetch })
  const service = new SourceService({ connectors: [connector] })
  expect(service.mayAsk(id, 'https://boats.test.example/manga/boats/')).toBe(false)
  service.closed = new Set([id])
  expect(service.mayAsk(id, address)).toBe(false)
  service.closed = new Set()
  const first = service.browse(id, 1)
  expect(service.mayAsk(id, address)).toBe(false)
  await first
  expect(service.mayAsk(id, address)).toBe(true)
  service.removeConnector(id)
  expect(service.mayAsk(id, address)).toBe(false)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('takes the first open chapter from a work and leaves a page full of locks blank', async () => {
  const page = (open: boolean) => '<h1>Boats</h1><ul>' + [4, 3, 2, 1].map((n) => `<li class="${open && n <= 2 ? '' : 'locked'}"><a href="/manga/boats/chapter-${n}/">Chapter ${n}</a></li>`).join('') + '</ul>'
  const fetch = vi.fn(async () => new Response(page(false))).mockResolvedValueOnce(new Response(page(true)))
  const connector = new AddedSiteConnector({ ...site(id, 'en'), id, language: 'en', recipe: { works: 'manga/*', list: null, search: null, render: [] } }, { fetch, minIntervalMs: 0 })
  const service = new SourceService({ connectors: [connector] })
  const signal = new AbortController().signal
  expect(await service.chapterNumber(id, address, signal)).toBe(2)
  expect(await service.chapterNumber(id, address, signal)).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
})
it('keeps a page with a lock on every row blank, also when its rows carry data times', async () => {
  const rows = [4, 3, 2, 1]
  const page = '<h1>Boats</h1><div class="list">' + rows.map((n) => `<div class="row locked"><a href="/manga/boats/chapter-${n}/">Chapter ${n}</a></div>`).join('') + '</div>'
    + `<script>${rows.map((n) => `{"number":${n},"release_date":${1700000000 + n}}`).join('\n')}</script>`
  const fetch = vi.fn(async () => new Response(page))
  const connector = new AddedSiteConnector({ ...site(id, 'en'), id, language: 'en', recipe: { works: 'manga/*', list: null, search: null, render: [] } }, { fetch, minIntervalMs: 0 })
  const service = new SourceService({ connectors: [connector] })
  expect(await service.chapterNumber(id, address, new AbortController().signal)).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('remembers with the kept list of a long work that every row had a lock', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'locks-'))
  try {
    const rows = (from: number) => [2, 1, 0].map((n) => `<li class="locked"><a href="/manga/boats/chapter-${from + n}/">Chapter ${from + n}</a></li>`).join('')
    const page = (n: number, more = '') => `<h1>Boats</h1><ul>${rows(10 - n * 3)}</ul>${more}<a href="?page=2">2</a><a href="?page=3">3</a>`
    const fetch = vi.fn(async (url: string) => new Response(page(Number(new URL(url).searchParams.get('page') ?? 1))))
    const read = () => new AddedSiteConnector({ ...site(id, 'en'), id, language: 'en', recipe: { works: 'manga/*', list: null, search: null, render: [] } }, { fetch, minIntervalMs: 0, lists: new SiteTexts(folder) }).details(address)
    const first = await read(), asked = fetch.mock.calls.length, again = await read()
    expect([first.chapters.length, openNumber(first), asked]).toEqual([9, null, 3])
    // The second time most of it comes from the disk.
    expect([again.chapters.length, openNumber(again), fetch.mock.calls.length]).toEqual([9, null, 4])
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

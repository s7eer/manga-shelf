/**
 * Offline stand-in for the network, used by unit tests and by the e2e test through
 * MANGA_SHELF_LOOKUP_FIXTURES=<folder>. Answers ComicVine, Wikipedia and image
 * requests from recorded files:
 *
 *   comicvine-search.json, comicvine-types.json, comicvine-issues-<volumeId>.json,
 *   comicvine-bad-key.json (served for a key of all zeros),
 *   wikipedia-search.json, wikipedia-pages.json ({ "<page title>": "<path to .wiki file>" }),
 *   images/<file name of the image URL>
 *
 * `fail` simulates problems: "offline" (every request fails like a missing network),
 * "timeout" (requests never answer), "ratelimit" (ComicVine status 107).
 */
import { existsSync, readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import type { Fetcher } from './lookup'

export interface FixtureOptions {
  fail?: string
  /** Delay before each answer, to make progress and cancelling visible. */
  delayMs?: number
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolveWait, reject) => {
  const abort = () => { clearTimeout(timer); reject(new DOMException('The operation was aborted.', 'AbortError')) }
  const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolveWait() }, ms)
  if (signal.aborted) abort()
  else signal.addEventListener('abort', abort, { once: true })
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export function fixtureFetcher(directory: string, options: FixtureOptions = {}): Fetcher {
  const dir = resolve(directory)
  const file = (name: string) => resolve(dir, name)
  const readJson = (name: string): unknown => JSON.parse(readFileSync(file(name), 'utf8'))

  return async (url, { signal }) => {
    if (options.delayMs) await wait(options.delayMs, signal)
    if (options.fail === 'offline') throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND' } })
    if (options.fail === 'timeout') await wait(24 * 3600 * 1000, signal)
    const target = new URL(url)

    if (target.hostname === 'comicvine.gamespot.com' && target.pathname.startsWith('/api/')) {
      if (options.fail === 'ratelimit') return json({ status_code: 107, error: 'Rate limit exceeded' }, 420)
      if (/^0+$/.test(target.searchParams.get('api_key') ?? '')) return json(readJson('comicvine-bad-key.json'), 401)
      const resource = target.pathname.split('/')[2]
      const name = resource === 'issues'
        ? `comicvine-issues-${(target.searchParams.get('filter') ?? '').replace(/\D/g, '')}.json`
        : `comicvine-${resource.replace(/[^a-z_]/g, '')}.json`
      if (!existsSync(file(name))) return json({ status_code: 101, error: 'Object Not Found', results: [] }, 404)
      return json(readJson(name))
    }

    if (target.hostname === 'en.wikipedia.org') {
      const action = target.searchParams.get('action')
      if (action === 'query') return json(readJson('wikipedia-search.json'))
      if (action === 'parse') {
        const page = target.searchParams.get('page') ?? ''
        const pages = (existsSync(file('wikipedia-pages.json')) ? readJson('wikipedia-pages.json') : {}) as Record<string, string>
        if (!pages[page]) return json({ error: { code: 'missingtitle', info: "The page you specified doesn't exist." } })
        return json({ parse: { title: page, wikitext: readFileSync(file(pages[page]), 'utf8') } })
      }
      return json({ error: { code: 'badvalue' } }, 400)
    }

    const image = file(`images/${basename(target.pathname)}`)
    if (!existsSync(image)) return new Response('Not found', { status: 404 })
    const bytes = readFileSync(image)
    return new Response(bytes, { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(bytes.length) } })
  }
}

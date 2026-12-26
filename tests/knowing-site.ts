/** A made-up site that knows its works by their names in every language, the chapters of each volume, and covers of volumes. It answers with data. */
import { normalizeRecipe } from '../src/main/site-recipe'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import type { SourceConnectorOptions } from '../src/main/sources/base'
import type { SiteRecipe } from '../src/shared/sites'

export const INKWELL = 'https://inkwell.example'
export const KNOWING: SiteRecipe = {
  render: [], works: 'title/*', list: 'https://api.{host}/works?limit=20&offset={0+20}', search: 'https://api.{host}/works?title={q}&limit=20&offset={0+20}',
  find: 'https://api.{host}/works?title={q}&limit=10&order[likeness]=desc', openly: true, everyName: true, sureKinds: true,
  data: {
    title: 'attributes.title', names: 'attributes.title,attributes.altTitles', aniList: 'attributes.numbers.aniList', kind: 'attributes.originalLanguage', year: 'attributes.year',
    number: 'attributes.chapter', name: 'attributes.title', volume: 'attributes.volume'
  },
  volumes: {
    at: 'https://api.{host}/works/{2}/volumes?language=en', also: 'https://api.{host}/works/{2}/volumes', covers: 'https://api.{host}/covers?work={2}&limit=100&offset={0+100}',
    cover: 'https://uploads.{host}/covers/{2}/{@file}', small: 'https://uploads.{host}/covers/{2}/{@file}.512.jpg', volume: 'attributes.volume', language: 'attributes.locale', file: 'attributes.fileName'
  }
}

/** `answer`: what lies at an address, data or a picture; nothing = 404. */
export function knowingSite(answer: (url: URL, asked: string) => object | Uint8Array | number | undefined | Promise<never>, options: Partial<SourceConnectorOptions> = {}, recipe: Partial<SiteRecipe> = {}, id = 'inkwell') {
  const asked: string[] = [], agents = new Set<string>()
  const site = new AddedSiteConnector({ id, name: 'Inkwell — المحبرة', baseUrl: INKWELL, language: 'multi', recipe: normalizeRecipe({ ...KNOWING, ...recipe })! }, {
    minIntervalMs: 0, maxRetries: 0, backoffMs: 0, ...options,
    fetch: async (address, init) => {
      const url = new URL(address), said = decodeURIComponent(url.host.replace('inkwell.example', '') + url.pathname + url.search)
      asked.push(said)
      agents.add(new Headers(init.headers).get('user-agent') ?? '')
      // Whoever gives up a request hears so at once, as from the real network.
      const givenUp = new Promise<never>((_, reject) => { init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }) })
      const found = await Promise.race([answer(url, said), givenUp])
      if (found === undefined || typeof found === 'number') return new Response('', { status: found ?? 404 })
      return found instanceof Uint8Array ? new Response(new Uint8Array(found), { headers: { 'content-type': 'image/png' } }) : Response.json(found)
    }
  })
  return { site, library: site.library!, asked, agents }
}
export const offline = (): Promise<never> => Promise.reject(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }))

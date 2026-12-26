/** Several made-up sites at once, each of them the fake site under a name of its own, and the places where lists of sites lie. */
import type { SiteRecipe } from '../src/shared/sites'
import { fakeSitePage, type FakeSiteOptions } from './fake-site'

export interface MadeUp extends FakeSiteOptions {
  /** What it answers to every question. */
  status?: number
  /** The address it gives itself: another one it forwards to. */
  canonical?: string
  robots?: string
}

/** Where the works of the fake site are. */
export const RECIPE: SiteRecipe = { render: [], works: 'comic/*', list: '/comic?page={n}', search: '/?s={q}' }

export function manySites(sites: Record<string, MadeUp | null>) {
  const world = {
    /** Every question, in its order. */
    asked: [] as string[],
    /** By host; null = nobody answers there. */
    sites,
    /** What lies at an address besides them; null = nobody answers. */
    texts: {} as Record<string, string | null>,
    hosts: (): string[] => [...new Set(world.asked.map((url) => new URL(url).host))],
    fetch: async (url: string): Promise<Response> => {
      world.asked.push(url)
      const at = new URL(url), site = world.sites[at.hostname], text = world.texts[url]
      if (typeof text === 'string') return new Response(text)
      if (!site) {
        if (text === undefined && world.texts[at.origin] === '') return new Response('<title>404</title>', { status: 404 })
        throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
      }
      if (site.status) return new Response('No', { status: site.status })
      if (at.pathname === '/robots.txt') return site.robots === undefined ? new Response('', { status: 404 }) : new Response(site.robots)
      const page = fakeSitePage(at.pathname + at.search, site)
      if (!page) return new Response('Not found', { status: 404 })
      const body = typeof page.body === 'string' ? page.body.replace('<head>', site.canonical ? `<head><link rel="canonical" href="${site.canonical}${at.pathname}">` : '<head>') : new Uint8Array(page.body)
      return new Response(body, { headers: { 'content-type': page.type } })
    }
  }
  return world
}

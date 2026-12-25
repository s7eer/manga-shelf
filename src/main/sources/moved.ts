/**
 * A site that has left its address. The old one leads on to the new one, so every page
 * still comes, but its links are all for the other host, and nothing on it looks like a
 * work of this site: without a word about it the site would seem to be empty.
 */
import { byTag, parseHtml } from './html-tree'
import { linkPattern, resolveUrl } from './structure'

/** A page with fewer links than this to one place says nothing about where its site is. */
const ENOUGH = 5
const bare = (host: string): string => host.replace(/^www\./, '')

/**
 * Where the links of this page lead, when that is not the site it was asked at. An address that was sold leads elsewhere as well, but to
 * no work of this site's family (`works`), and to nothing below the page that was asked for.
 */
export function leadsTo(html: string, pageUrl: string, works: string): string | null {
  const asked = new URL(pageUrl)
  const here = bare(asked.host)
  const places = new Map<string, { origin: string; links: number; ours: boolean }>()
  for (const link of byTag(parseHtml(html), 'a')) {
    // "#" opens a menu, and stays on every page.
    const url = /^#|^$/.test(link.attrs.href?.trim() ?? '') ? null : resolveUrl(link.attrs.href, pageUrl)
    if (!url) continue
    const place = places.get(bare(url.host)) ?? { origin: url.origin, links: 0, ours: false }
    place.links++
    place.ours ||= linkPattern(url) === works || (asked.pathname.length > 1 && url.pathname.startsWith(asked.pathname))
    places.set(bare(url.host), place)
  }
  const [most] = [...places].sort((a, b) => b[1].links - a[1].links)
  if (!most || most[0] === here || !most[1].ours || most[1].links < ENOUGH) return null
  const others = [...places].reduce((sum, [host, { links }]) => (host === most[0] ? sum : sum + links), 0)
  // Somebody linked to the old address in an announcement; a friend's site or two and Discord are on every page.
  return most[1].links > others && most[1].links > (places.get(here)?.links ?? 0) * 4 ? most[1].origin : null
}

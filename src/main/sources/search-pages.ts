/**
 * Where a search on a site goes on. Most of them link to their next page ("?keyword=the&page=2",
 * "/page/2/?s=the"). The theme Madara has a button that fetches it instead, and behind the button
 * is the address that every WordPress site has.
 */
import { byTag, parseHtml } from './html-tree'
import { resolveUrl } from './structure'

const IN_PATH = /\/page\/(\d{1,4})\/?$/
const isPageField = (name: string): boolean => /^(?:page|paged|pg|p)$/i.test(name)
const pageOf = (url: URL): number =>
  Number(IN_PATH.exec(url.pathname)?.[1] ?? [...url.searchParams].find(([name, value]) => isPageField(name) && /^\d{1,4}$/.test(value))?.[1] ?? 1)
const placeOf = (url: URL): string => url.pathname.replace(IN_PATH, '').replace(/\/+$/, '')
const isSameSearch = (url: URL, asked: URL): boolean =>
  url.host === asked.host && placeOf(url) === placeOf(asked) && [...asked.searchParams].every(([name, value]) => isPageField(name) || !value || url.searchParams.get(name) === value)

/** The address of page number `page` of the search at `here`, as the HTML of that page tells it; null when it ends there. */
export function furtherSearchPage(html: string, here: string, page: number): string | null {
  const asked = new URL(here)
  const links = byTag(parseHtml(html), 'a')
  for (const link of links) {
    const url = resolveUrl(link.attrs.href, here)
    if (url && pageOf(url) === page && isSameSearch(url, asked)) return url.href
  }
  if (!asked.searchParams.has('s') || !links.some((link) => /(?:^|\s)load-ajax(?:\s|$)/.test(link.attrs.class ?? ''))) return null
  const next = new URL(asked)
  next.pathname = `${placeOf(asked)}/page/${page}/`
  return next.href
}

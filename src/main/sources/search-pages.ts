/**
 * Where a search on a site goes on. Most of them link to their next page ("?keyword=the&page=2",
 * "/page/2/?s=the"). The theme Madara has a button that fetches it instead, and behind the button
 * is the address that every WordPress site has.
 */
import { byTag, parseHtml } from './html-tree'
import { nextPieces, piecesOf } from './page-pieces'
import { resolveUrl } from './structure'

const IN_PATH = /\/page\/(\d{1,4})\/?$/
const isPageField = (name: string): boolean => /^(?:page|paged|pg|p)$/i.test(name)
const pageOf = (url: URL): number =>
  Number(IN_PATH.exec(url.pathname)?.[1] ?? [...url.searchParams].find(([name, value]) => isPageField(name) && /^\d{1,4}$/.test(value))?.[1] ?? 1)
const placeOf = (url: URL): string => url.pathname.replace(IN_PATH, '').replace(/\/+$/, '')
/** Some lists count works and not pages: "offset=32". */
const OFFSET = /^(?:offset|skip|start)$/i
const offsetOf = (url: URL): number => Number([...url.searchParams].find(([name]) => OFFSET.test(name))?.[1] ?? 0)
const isSameSearch = (url: URL, asked: URL): boolean =>
  url.host === asked.host && placeOf(url) === placeOf(asked) && [...asked.searchParams].every(([name, value]) => isPageField(name) || OFFSET.test(name) || !value || url.searchParams.get(name) === value)

/** The address of page number `page` of the search at `here`, as the HTML of that page tells it; null when it ends there. */
export function furtherSearchPage(html: string, here: string, page: number): string | null {
  const asked = new URL(here)
  const links = byTag(parseHtml(html), 'a')
  for (const link of links) {
    const url = resolveUrl(link.attrs.href, here)
    if (url && pageOf(url) === page && isSameSearch(url, asked)) return url.href
  }
  const more = piecesOf(html, here).find(({ url }) => isSameSearch(url, asked) && (pageOf(url) === page || offsetOf(url) > offsetOf(asked)))
  if (more) return more.url.href
  if (!asked.searchParams.has('s') || !links.some((link) => /(?:^|\s)load-ajax(?:\s|$)/.test(link.attrs.class ?? ''))) return null
  const next = new URL(asked)
  next.pathname = `${placeOf(asked)}/page/${page}/`
  return next.href
}

/** Fewer works than this are no whole page of a list or a search. */
export const FULL_PAGE = 10

/** Does a list go on behind this page? Its pager says so, or a button that loads the next works. A piece of a page has neither: there a full one goes on. */
export const listGoesOn = (html: string, here: string, page: number, count: number): boolean =>
  furtherSearchPage(html, here, page + 1) !== null || nextPieces(html, here).length > 0 || (count >= FULL_PAGE && !/<(?:html|body)\b/i.test(html))

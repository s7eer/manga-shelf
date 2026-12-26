/**
 * The addresses of a site's lists, and the part of a page that is one of them.
 */
import type { SiteRecipe } from '../../shared/sites'
import { byTag, closest, parseHtml } from './html-tree'
import { resolveUrl } from './structure'

/** The address of a page of a list. On WordPress the first page has no number: "/page/1/" would only lead on. */
export const pageAddress = (list: string, page: number): string => (page === 1 ? list.replace(/\/page\/\{n\}(?=\/)/, '') : list).replace('{n}', String(page))

/** What stands under the heading with these words, up to the next one of its size. The name of a work is a heading too, and leads to it. Empty when the words are gone. */
export function partUnder(html: string, words: string): string {
  const at = html.lastIndexOf(words)
  if (at < 0) return ''
  const rest = html.slice(at)
  // The heading that is open where the words stand, and how large it is.
  const [, closed, size] = [...html.slice(Math.max(0, at - 800), at).matchAll(/<(\/?)h([1-6])\b/gi)].pop() ?? []
  if (!size || closed) return rest
  for (const next of rest.matchAll(new RegExp(`<h[1-${size}]\\b`, 'gi'))) if (!/^(?:(?!<\/h[1-6])[\s\S]){0,1500}<a\b/i.test(rest.slice(next.index, next.index + 2000))) return rest.slice(0, next.index)
  return rest
}

/** Every site with the theme Madara has this in the address of its search, */
export const isMadara = (recipe: Pick<SiteRecipe, 'search'>): boolean => /[?&]post_type=wp-manga/.test(recipe.search ?? '')
/** and a search for nothing lists all of its works, with more about each of them than the catalog says. */
export const MADARA_LIST = '/page/{n}/?s=&post_type=wp-manga&m_orderby=latest'
/** Other sites take the same address for something else, their start page for one: this is a row of that list. */
export const isMadaraList = (html: string): boolean => /\bc-tabs-item__content\b/.test(html)
/** Its catalog has an order by readers. The search has it too, but on a large site it can take minutes for it: it is for sites whose catalog lies somewhere else. */
export const madaraMostRead = ({ list, works }: Pick<SiteRecipe, 'list' | 'works'>): string[] => {
  const catalog = /^\/[^?{]+?\/(?=page\/\{n\}|\?|$)/.exec(list ?? '')?.[0] ?? `/${works.split('/')[0]}/`
  return [...['trending', 'views'].map((order) => `${catalog}?m_orderby=${order}`), pageAddress(MADARA_LIST, 1).replace('latest', 'views')]
}

const ORDER = /^(?:m_orderby|order|order_?by|sort|sort_?by)$/i
/** The surest word first: read much of late, then of all times. */
const MOST_READ = [/^trending$/i, /^popular(?:ity)?$/i, /^(?:most[-_ ]?)?view(?:s|ed)$/i]

/** The addresses under which a list offers its works by how much they are read: a link of its own, or a choice in its filter. */
export function mostReadOn(html: string, listUrl: string): string[] {
  const root = parseHtml(html)
  const offers: { word: string; url: string }[] = []
  for (const link of byTag(root, 'a')) {
    const url = resolveUrl(link.attrs.href, listUrl)
    // A search has the same orders, for what was found.
    if (!url || url.host !== new URL(listUrl).host || url.searchParams.has('s')) continue
    for (const [name, value] of url.searchParams) if (ORDER.test(name)) offers.push({ word: value, url: url.href })
  }
  for (const choice of [...byTag(root, 'option'), ...byTag(root, 'input')]) {
    const name = choice.attrs.name ?? closest(choice, (element) => element.tag === 'select')?.attrs.name ?? ''
    if (!ORDER.test(name) || !choice.attrs.value) continue
    const url = new URL(listUrl)
    url.searchParams.set(name, choice.attrs.value)
    offers.push({ word: choice.attrs.value, url: url.href })
  }
  return [...new Set(MOST_READ.flatMap((word) => offers.filter((offer) => word.test(offer.word)).slice(0, 1).map((offer) => offer.url)))]
}

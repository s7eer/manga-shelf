/**
 * What the pages of a site say of the site itself: where its search is, which part of its start page has the newest works,
 * and where the ones are that are read most. Whatever is found here is only a guess: detect-site.ts tries it before it counts.
 */
import { byTag, closest, findAll, firstBelow, firstText, parseHtml, type HtmlElement } from './html-tree'
import { linkPattern, resolveUrl } from './structure'

const ENOUGH = 80
const isOwn = (url: URL, pageUrl: string): boolean => url.hostname.replace(/^www\./, '') === new URL(pageUrl).hostname.replace(/^www\./, '')
const pathOf = (url: URL): string => url.pathname + url.search

/* ---------- its search ---------- */

/** In the data for search engines: `"potentialAction":{"@type":"SearchAction","target":"https://site.com/?s={search_term_string}"}`. */
function searchesInData(root: HtmlElement, pageUrl: string): string[] {
  const found: string[] = []
  const look = (value: unknown, depth: number): void => {
    if (typeof value !== 'object' || value === null || depth > 6) return
    const { target } = value as Record<string, unknown>
    if ((value as Record<string, unknown>)['@type'] === 'SearchAction') for (const said of [target].flat()) {
      const text = typeof said === 'string' ? said : (said as { urlTemplate?: unknown } | null)?.urlTemplate
      const url = typeof text === 'string' && /\{[\w-]+\}/.test(text) ? resolveUrl(text.replace(/\{[\w-]+\}/, 'QQQQ'), pageUrl) : null
      if (url && isOwn(url, pageUrl)) found.push(pathOf(url).replace('QQQQ', '{q}'))
    }
    for (const child of Object.values(value)) look(child, depth + 1)
  }
  for (const script of byTag(root, 'script')) {
    if (!/ld\+json/i.test(script.attrs.type ?? '')) continue
    try { look(JSON.parse(String(script.children[0] ?? '')), 0) } catch { /* It is broken, and says nothing. */ }
  }
  return found.filter((text) => text.includes('{q}'))
}

const SEARCHED = /^(?:s|q|k|text|title|name|key(?:word)?s?|query|search(?:[_-]?(?:term|query|word))?)$/i
/** Forms that send one field of text, as a page of their own or into this one (`hx-get`). */
function searchForms(root: HtmlElement, pageUrl: string): string[] {
  return byTag(root, 'form').flatMap((form) => {
    const loaded = form.attrs['hx-get'] ?? form.attrs['data-hx-get']
    const action = /post/i.test(form.attrs.method ?? '') || form.attrs['hx-post'] !== undefined ? null : resolveUrl((loaded ?? form.attrs.action) || pageUrl, pageUrl)
    const inputs = byTag(form, 'input').filter(({ attrs }) => attrs.name)
    const fields = inputs.filter(({ attrs }) => /^(?:search|text|)$/i.test(attrs.type ?? '') && attrs.hidden === undefined)
    const field = fields.find(({ attrs }) => SEARCHED.test(attrs.name)) ?? fields[0]
    if (!action || !field || !isOwn(action, pageUrl)) return []
    for (const { attrs } of inputs) if (/hidden/i.test(attrs.type ?? '') && attrs.value) action.searchParams.set(attrs.name, attrs.value)
    action.searchParams.set(field.attrs.name, 'QQQQ')
    return [pathOf(action).replace('QQQQ', '{q}')]
  })
}

/** The addresses of its search, with {q} for the words, the surest first. */
export function searchesOn(html: string, pageUrl: string): string[] {
  const root = parseHtml(html)
  return [...new Set([...searchesInData(root, pageUrl), ...searchForms(root, pageUrl)])]
}

/** A page of its own for the search, where the form is there and nowhere else. */
export const searchPageOn = (html: string, pageUrl: string): string | null =>
  byTag(parseHtml(html), 'a').map((link) => resolveUrl(link.attrs.href, pageUrl)).find((url) => url && isOwn(url, pageUrl) && /^\/(?:[a-z]{2}\/)?(?:advanced-?)?(?:search|filter)\/?$/i.test(url.pathname))?.href ?? null

/* ---------- parts of its start page ---------- */

/** So many headings of a page are looked at, and so many of them kept. */
const LOOKED_AT = 300, MOST_HEADINGS = 40
const POPULAR = /popular|trending|most (?:read|viewed)|^(?:hot|top)(?! manga of)|الأكثر|الاكثر|الأعلى|الاعلى|رائج|شائع|الأشهر/i
/** What stands over the works of a page: words that say the same tomorrow, and not the name of one of them (`works`: the family of their addresses). */
export function headingsOn(html: string, pageUrl: string, works: string): { all: string[]; popular: string[] } {
  const namesWork = (heading: HtmlElement): boolean => firstBelow(heading, ({ tag, attrs }) => { const url = tag === 'a' ? resolveUrl(attrs.href, pageUrl) : null; return !!url && linkPattern(url) === works }) !== null
  const names = new Set(byTag(parseHtml(html), 'img').map(({ attrs }) => attrs.alt?.trim()))
  const words = new Set<string>()
  for (const heading of findAll(parseHtml(html), ({ tag }) => /^h[1-4]$/.test(tag)).slice(0, LOOKED_AT)) {
    if (words.size >= MOST_HEADINGS) break
    if (closest(heading, ({ tag }) => tag === 'a' || tag === 'footer') !== null || namesWork(heading)) continue
    const text = firstText(heading, ENOUGH)
    if (text.length > 2 && text.length <= 50 && !/\d/.test(text) && !names.has(text) && !words.has(text) && html.includes(text)) words.add(text)
  }
  const all = [...words]
  return { all: all.filter((text) => !POPULAR.test(text)), popular: all.filter((text) => POPULAR.test(text)) }
}

const NEWEST = /latest|newest|updates?|recent|releases|آخر|اخر|أحدث|احدث|تحديثات|جديد/i
/** Does a heading say that the works under it are the newest? */
export const saysNewest = (heading: string): boolean => NEWEST.test(heading)

/** The pages that a site has for its newest works alone: "/latest". */
export const newestOn = (html: string, pageUrl: string, works: string): string[] => [...new Set(byTag(parseHtml(html), 'a').flatMap((link) => {
  const url = resolveUrl(link.attrs.href, pageUrl)
  const isNamed = url && isOwn(url, pageUrl) && linkPattern(url) !== works && /^\/(?:[a-z]{2}\/)?(?:latest(?:-(?:updates?|releases?|chapters?))?|updates?|new|newest|recent(?:ly-updated)?|releases?)\/?$/i.test(url.pathname)
  return isNamed ? [url.pathname] : []
}))]

/** Links and buttons that lead to what is read most: "/popular", "/hot-series?sort=monthly_views". */
export function popularOn(html: string, pageUrl: string, works: string): string[] {
  const found = findAll(parseHtml(html), ({ tag, attrs }) => tag === 'a' || attrs['hx-get'] !== undefined).flatMap(({ attrs }) => {
    const url = resolveUrl(attrs['hx-get'] ?? attrs.href, pageUrl)
    if (!url || !isOwn(url, pageUrl) || linkPattern(url) === works) return []
    const byOrder = [...url.searchParams].find(([name, value]) => /^(?:m_orderby|order|order_?by|sort|sort_?by)$/i.test(name) && /trending|popular|views|monthly|weekly/i.test(value))
    const byName = /^\/(?:[a-z]{2}\/)?(?:popular|trending|hot|top|ranking|most-(?:read|viewed|popular))(?:-?(?:series|manga|manhwa|comics|novels|works))?\/?$/i.test(url.pathname)
    return byOrder || byName ? [{ at: pathOf(url), rank: byOrder ? (/month|popular|trending/i.test(byOrder[1]) ? 0 : 1) : 2 }] : []
  })
  return [...new Set(found.sort((a, b) => a.rank - b.rank).map(({ at }) => at))]
}

/* ---------- its clock ---------- */

/** Do its lists name moments without a zone: "2026-12-25 20:26"? */
export const namesMoments = (html: string): boolean => /(?<!\d)\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?(?!\d|\s*(?:Z|[+-]\d))/.test(html)

/** How the clock of a site made with WordPress stands, as it says itself: "+03:00". Null when it does not. */
export function clockOf(answer: string): string | null {
  const said = /"gmt_offset"\s*:\s*"?(-?\d{1,2}(?:\.\d+)?)"?/.exec(answer.slice(0, 5000))?.[1]
  const minutes = Math.round(Number(said) * 60)
  if (said === undefined || Math.abs(minutes) > 14 * 60) return null
  const digits = (value: number): string => String(value).padStart(2, '0')
  return `${minutes < 0 ? '-' : '+'}${digits(Math.floor(Math.abs(minutes) / 60))}:${digits(Math.abs(minutes) % 60)}`
}

/* ---------- rows of chapters ---------- */

/**
 * Some sites made with WordPress hide a word of their own in the address of every chapter, and change it now and then. The
 * number of the chapter behind it stays, and WordPress has an address for that: "/?p=304099". Answers with it when every
 * row says its number in the same attribute.
 */
export function lastingAddress(html: string, pageUrl: string, chapters: readonly string[]): string | null {
  if (!/\/wp-(?:content|includes)\//.test(html) || chapters.length < 3) return null
  const own = new Set(chapters.map((url) => url.replace(/\/$/, '')))
  const slug = new URL(pageUrl).pathname.toLowerCase().split('/').filter(Boolean).pop() ?? ''
  const names = new Map<string, number>()
  for (const link of byTag(parseHtml(html), 'a')) {
    const url = resolveUrl(link.attrs.href, pageUrl)
    const id = url && own.has(url.href.replace(/\/$/, '')) ? /-(\d{3,})\/?$/.exec(url.pathname)?.[1] : undefined
    // Besides the name of the work and the number there is nothing but signs: "x7q<work>z9-304099".
    const signs = id && url!.pathname.split('/').filter(Boolean).pop()!.toLowerCase().replace(slug, ' ').replace(id, '').split(/[\s-]+/).filter(Boolean)
    if (!signs || !signs.length || !signs.every((part) => /^[a-z\d]{2,12}$/i.test(part)) || !signs.some((part) => /\d/.test(part))) continue
    const row = closest(link, ({ tag }) => tag === 'li' || tag === 'tr' || tag === 'div') ?? link
    for (const [name, value] of [...Object.entries(row.attrs), ...Object.entries(link.attrs)]) if (value === id && /^data-/.test(name)) names.set(name, (names.get(name) ?? 0) + 1)
  }
  const [name, count] = [...names].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  return count >= chapters.length * 0.9 ? `/?p={@${name}}` : null
}

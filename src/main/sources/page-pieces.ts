/**
 * Pages that load a part of themselves from an address of its own: the rest of a list of chapters behind a button, the
 * pages of a chapter once it is opened, the next works of a list. Such an address stands in the element itself
 * (`hx-get="/works/7/all-chapters"`, `<turbo-frame src="…">`) or in the page's script, and is asked for like any other
 * page. What it has of one work becomes a place for that of any other (addresses.ts).
 */
import { hostOf } from './addresses'
import { byTag, findAll, firstText, parseHtml, type HtmlElement } from './html-tree'
import { resolveUrl } from './structure'

interface Piece {
  url: URL
  /** What a person sees of it, and where it is put. */
  words: string
}

const isOwn = (url: URL, pageUrl: string): boolean => `.${url.hostname}`.endsWith(`.${hostOf(pageUrl)}`)
const placeOf = ({ tag, attrs }: HtmlElement): string | undefined => attrs['hx-get'] ?? attrs['data-hx-get'] ?? (/^(?:turbo-frame|include-fragment)$/.test(tag) ? attrs.src : undefined)

export function piecesOf(html: string, pageUrl: string): Piece[] {
  return findAll(parseHtml(html), (element) => placeOf(element) !== undefined).flatMap((element) => {
    const url = resolveUrl(placeOf(element), pageUrl)
    const { attrs } = element
    return url && isOwn(url, pageUrl) ? [{ url, words: [firstText(element, 80), attrs['hx-target'], attrs['data-hx-target'], attrs.id, attrs['aria-label']].join(' ') }] : []
  })
}

const CHAPTERS = /chapter|episode|فصل|فصول/i
/** What else such pages load, and is neither a list of chapters nor one of pages. */
const OTHER = /comment|review|rating|report|bookmark|subscri|related|recommend|login|user|notif|chapter-select|advert|\/ads?(?:\/|$)/i

/** Where the page of a work has the whole list of its chapters, the likeliest first. */
export function chapterPieces(html: string, workUrl: string): string[] {
  const parts = new URL(workUrl).pathname.split('/').filter(Boolean)
  const about = ({ url }: Piece): number => url.pathname.split('/').filter((part) => parts.includes(part)).length
  return piecesOf(html, workUrl).filter((piece) => !OTHER.test(piece.url.pathname) && about(piece) > 0 && (CHAPTERS.test(piece.url.pathname) || CHAPTERS.test(piece.words)))
    .sort((a, b) => about(b) - about(a)).map(({ url }) => url.href)
}

const PAGES = /\/(?:images?|pages?|pictures|content|reader|read|text)(?=\/|$)/i
/** An address in a script: whole, or with its slashes as JSON writes them. */
const IN_SCRIPT = /["'`](https?:(?:\\?\/){2}[^"'`\s<>]+|\\?\/[^"'`\s<>]+)["'`]/g
const MOST_SCRIPT = 2_000_000

/** Where a chapter without pages has them: below its own address. */
export function pagePieces(html: string, chapterUrl: string): string[] {
  const here = new URL(chapterUrl).pathname.replace(/\/$/, '')
  const said = byTag(parseHtml(html), 'script').flatMap((script) => [...String(script.children[0] ?? '').slice(0, MOST_SCRIPT).matchAll(IN_SCRIPT)].flatMap(([, address]) => resolveUrl(address.replace(/\\\//g, '/').replace(/\\u0026/g, '&'), chapterUrl) ?? []))
  const all = [...piecesOf(html, chapterUrl).map(({ url }) => url), ...said.filter((url) => isOwn(url, chapterUrl))]
  return [...new Set(all.filter(({ pathname }) => pathname.startsWith(`${here}/`) && PAGES.test(pathname.slice(here.length)) && !OTHER.test(pathname.slice(here.length))).map(({ href }) => href))]
}

/** The addresses of lists that go on behind a button, with {n} for the page. */
export function nextPieces(html: string, pageUrl: string): string[] {
  const found = piecesOf(html, pageUrl).flatMap(({ url }) => {
    const [field] = [...url.searchParams].filter(([name, value]) => /^(?:page|paged|pg|p)$/i.test(name) && value === '2')
    if (field) return [`${url.pathname}${url.search.replace(`${field[0]}=2`, `${field[0]}={n}`)}`]
    return /\/2\/?$/.test(url.pathname) ? [`${url.pathname.replace(/2(\/?)$/, '{n}$1')}${url.search}`] : []
  })
  return [...new Set(found)]
}

/** An address with places for what it has of the page it was found on; null when that is nothing, or it is somebody else's. */
export function templateOf(found: string, pageUrl: string, home: string): string | null {
  const [url, page, host] = [new URL(found), new URL(pageUrl), hostOf(home)]
  if (!isOwn(url, home)) return null
  const own = `${page.origin}${page.pathname.replace(/\/$/, '')}`
  if (found.startsWith(`${own}/`)) return `{url}${found.slice(own.length)}`
  const parts = page.pathname.split('/').filter(Boolean)
  let text = url.origin === page.origin ? url.pathname + url.search : found.replace(host, '{host}')
  // The last part says most: "works" stands in every address.
  const known = parts.map((part, index) => ({ part, place: `{${index + 1}}` })).filter(({ part }) => part.length > 1 && (/\d/.test(part) || part === parts.at(-1)))
  let isAbout = false
  for (const { part, place } of known.reverse()) {
    const at = new RegExp(`(?<=[/=])${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[/&?]|$)`)
    if (at.test(text)) { text = text.replace(at, place); isAbout = true }
  }
  return isAbout ? text : null
}

/**
 * The addresses in a recipe. Each is a place on the site ("/works?page={n}") or below its name
 * ("https://api.{host}/works"), and is filled in for the page, the work or the chapter that is wanted:
 *
 *   {n}            the page: 1, 2, 3 …            {0+20}   where a page begins: 0, 20, 40 …
 *   {q}            the words of a search          {ids}    the numbers of several works, all at once
 *   {url}          the address of the work or the chapter, without a slash at its end
 *   {1}, {2} …     the parts of that address between its slashes, and {slug}, the last one
 *   {@name}        what stands under this name in the page that was read: an attribute, or a field of its data
 *   {host}         the name of the site
 *
 * A recipe is data that anybody can have written, so an address that would lead to somebody else is none.
 */

const PLACE = /\{(?:(n|q|ids|url|slug|host)|(\d{1,5})\+(\d{1,4})|([1-9])|@([\w$.:-]{1,80}))\}/g
const PAGE = /\{(?:n|\d{1,5}\+\d{1,4})\}/
/** On the site, below its name, or behind the address of a work. No other sign can hide a host: "/\elsewhere". */
const OWN = /^(?:\/(?![/\\])|\{url\}\/|https:\/\/(?:[a-z0-9-]+\.){0,3}\{host\}\/)[^\s\\]*$/i

export const LONGEST_ADDRESS = 600
export const isAddress = (text: string): boolean => text.length <= LONGEST_ADDRESS && OWN.test(text)
/** Does it have several pages? */
export const hasPages = (text: string): boolean => PAGE.test(text)
/** So many entries stand on each page of an address that counts them; null when it only says the number of the page. */
export const stepOf = (text: string): number | null => { const step = Number(/\{\d{1,5}\+(\d{1,4})\}/.exec(text)?.[1] ?? 0); return step > 1 ? step : null }

export interface Filling {
  /** The page, 1 for the first. */
  page?: number
  words?: string
  /** The work or the chapter. */
  url?: string
  ids?: readonly string[]
  /** What the page that was read says under a name. */
  said?: (name: string) => string | null
}

/** An address of the site as recipes write it: "https://www.site.com/works" is "/works". */
export function ownForm(text: string, home: string): string {
  const whole = /^https?:\/\/([^/?#]+)(.*)$/i.exec(text)
  if (!whole || text.includes('{host}')) return text.startsWith('/') || whole || text.startsWith('{') ? text : `/${text}`
  const host = hostOf(home)
  return whole[1].replace(/^www\./, '') === host ? whole[2].replace(/^(?!\/)/, '/') : `.${whole[1]}`.endsWith(`.${host}`) ? `https://${whole[1].slice(0, -host.length)}{host}${whole[2]}` : text
}

export const hostOf = (home: string): string => new URL(home).hostname.replace(/^www\./, '')
const partsOf = (url: string): string[] => new URL(url).pathname.split('/').filter(Boolean)

/** The text with everything in its places; null where something of it is not known. `write` puts down what comes from elsewhere. */
function fill(text: string, home: string, { page = 1, words = '', url, ids, said }: Filling, write: (value: string) => string): string | null {
  const parts = url ? partsOf(url) : []
  let isWhole = true
  const filled = text.replace(PLACE, (_, word: string | undefined, from: string | undefined, step: string | undefined, part: string | undefined, name: string | undefined) => {
    const other = name ? said?.(name) : word === 'q' ? words : undefined
    const value = from !== undefined ? String(Number(from) + (page - 1) * Number(step)) : other !== undefined && other !== null ? write(other)
      : part ? parts[Number(part) - 1] : word === 'n' ? String(page) : word === 'url' ? url?.replace(/[?#].*$/, '').replace(/\/+$/, '') : word === 'slug' ? parts.at(-1)
        : word === 'ids' ? ids?.map(write).join(',') : word === 'host' ? hostOf(home) : undefined
    if (!value) isWhole = isWhole && word === 'q'
    return value ?? ''
  })
  return isWhole ? filled : null
}

/** What is sent along with a question: "action=chapters&work={@data-id}" with its places filled. Null where something of it is not known. */
export function formOf(text: string, home: string, filling: Filling): Record<string, string> | null {
  const fields = [...new URLSearchParams(text)].map(([name, value]) => [name, fill(value, home, filling, (words) => words)])
  return fields.every(([, value]) => value !== null) ? Object.fromEntries(fields) as Record<string, string> : null
}

/** The address, or null where something of it is not known, or where it leads to another site. */
export function address(text: string, home: string, filling: Filling = {}): string | null {
  const { ids } = filling
  if (!isAddress(text) || (ids && !ids.length)) return null
  // "ids[]={ids}" is written once for each of them.
  const spread = text.replace(/([?&])([^?&=]+\[\])=\{ids\}/g, (_, sign: string, name: string) => sign + (ids ?? []).map((id) => `${name}=${encodeURIComponent(id)}`).join('&'))
  const filled = fill(spread, home, filling, encodeURIComponent)
  const host = hostOf(home)
  if (filled === null) return null
  try {
    const found = new URL(filled, `${home}/`)
    const isBelow = found.protocol === 'https:' && !found.port && !found.username && `.${found.hostname}`.endsWith(`.${host}`)
    return isBelow || found.origin === new URL(home).origin ? found.href.replaceAll('[', '%5B').replaceAll(']', '%5D') : null
  } catch {
    return null
  }
}

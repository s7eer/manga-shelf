/**
 * The map a site gives to search engines (`<url><loc>…</loc><image:image>…`): every work with its cover in one small
 * answer. It is the search of a site that has no other one that may be asked. A work has no name there but its address:
 * "king-of-the-octagon-5ntuxhrv" is "King Of The Octagon".
 */
import { decodeHtmlEntities, firstText, isRealImageUrl } from './base'
import { linkPattern, resolveUrl, titleFromUrl, type FoundWork } from './structure'

export const isMap = (address: string): boolean => /\.xml(?:$|\?)/i.test(address)

/** Signs that keep two addresses apart, and belong to no name: eight at random, or a digit right behind the last word. */
const ONLY_IN_ADDRESS = /-(?=[a-z]*\d)[a-z\d]{8}$|(?<=[a-z]{4})\d$/

export function worksInMap(xml: string, mapUrl: string, pattern: string): FoundWork[] {
  return xml.split('<url>').slice(1).flatMap((entry) => {
    const url = resolveUrl(firstText(entry, /<loc>([^<]*)<\/loc>/) ?? undefined, mapUrl)
    if (!url || linkPattern(url) !== pattern) return []
    const cover = resolveUrl(firstText(entry, /<image:loc>([^<]*)<\/image:loc>/) ?? undefined, mapUrl)?.href
    const plain = new URL(url)
    plain.pathname = plain.pathname.replace(/\/$/, '').replace(ONLY_IN_ADDRESS, '')
    return [{ url: url.href, title: decodeHtmlEntities(titleFromUrl(plain.href)), cover: cover && isRealImageUrl(cover) ? cover : null }]
  })
}

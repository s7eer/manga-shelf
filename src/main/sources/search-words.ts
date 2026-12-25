/**
 * How a name is written for the search of a site. A site compares letters: whoever
 * looks for "Reader’s" does not find "Reader's" there, and a name that was copied
 * from another site has a "–" where this one has a "-", or has none.
 */
import type { SourceListing } from '../../shared/sources'
import { workKey } from '../../shared/title-key'

/** Shorter than this a piece of a name finds everything. */
const TELLS = 4

/** The ways to write it, the likeliest first: as a keyboard types it, without its signs, and the longest piece between them. */
export function wordings(query: string): string[] {
  const typed = query.replace(/[’‘ʼ`´]/g, "'").replace(/[‐‑‒–—―−]/g, '-').replace(/[“”„«»]/g, '"').replace(/…/g, '...').replace(/\s+/g, ' ').trim()
  if (!/[^\p{L}\p{M}\p{N}\s]/u.test(typed)) return typed ? [typed] : []
  // What stands behind an apostrophe goes with it: "Reader" is in every way to write "Reader's".
  const cut = typed.replace(/'(?:s|t|d|m|re|ve|ll)\b/gi, "'")
  const plain = cut.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
  const pieces = cut.split(/[^\p{L}\p{M}\p{N}\s]+/u).map((piece) => piece.trim())
  const longest = pieces.reduce((best, piece) => (piece.length > best.length ? piece : best), '')
  return [...new Set([typed, plain, ...(longest.length >= TELLS ? [longest] : [])])].filter(Boolean)
}

/** Does this listing have a work with the whole of these words in one of its names? */
export function hasNamed(listing: SourceListing, query: string): boolean {
  const key = workKey(query)
  return listing.items.some((item) => [item.title, ...(item.names ?? [])].some((name) => workKey(name).includes(key)))
}

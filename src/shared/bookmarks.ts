import { countsPages, partRead } from './next-up'
import type { Bookmark, Chapter } from './types'
import { chapterPageCount } from './variants'

/** A place that can have a bookmark: a page, and in a chapter that is read downwards how far down it (0 to 1). */
export type MarkPlace = Pick<Bookmark, 'chapterKey' | 'page' | 'share'>

/**
 * The bookmark that stands at a place. Where pages are turned each of them has one at most. Read downwards a page can be
 * a picture of forty windows: there it is the nearest one within `reach`, in heights of that page.
 */
export function bookmarkAt(bookmarks: readonly Bookmark[], { chapterKey, page, share = 0 }: MarkPlace, reach = Infinity): Bookmark | undefined {
  const far = (bookmark: Bookmark): number => Math.abs((bookmark.share ?? 0) - share)
  const near = bookmarks.filter((bookmark) => bookmark.chapterKey === chapterKey && bookmark.page === page && (reach === Infinity || far(bookmark) <= reach))
  return reach === Infinity ? near[0] : near.sort((a, b) => far(a) - far(b))[0]
}

/** What a bookmark is called in a list: "Page 12", or how far into the chapter it is where nobody counts pages. */
export function markWords(chapter: Chapter, { page, share, variant }: Pick<Bookmark, 'page' | 'share' | 'variant'>): string {
  const pages = chapterPageCount(chapter, variant)
  return countsPages({ chapter, page, share, variant }, pages) || !pages ? `Page ${page}` : `${Math.round(partRead({ page, share }, pages) * 100)}%`
}

/**
 * Renderer-side helpers for web sources: the source list, the follow list
 * (which lives in library.followed and is mutated through library actions),
 * and the CSP-safe wrapper for remote image URLs.
 */
import { useEffect, useMemo, useState } from 'react'
import type { FollowedWork, SourceInfo } from '../../../shared/sources'
import { hasBackend, useLibrary } from './library'

/** The list as it was last: a page that is opened again has its sites in the first frame, and so its place. */
let lastList: SourceInfo[] = []
let wasRead = false
const readList = async (): Promise<SourceInfo[]> => {
  lastList = await window.mangaShelf.listSources()
  wasRead = true
  return lastList
}

/** The sites at this moment, also outside of a component. */
export const sourcesNow = (): readonly SourceInfo[] => lastList
/** Is this site still in the app? Until the list was read, every one is. */
export const isSiteThere = (id: string): boolean => !wasRead || lastList.some((source) => source.id === id)
/** Reads the list now, and again whenever a site was added or removed: `then` hears of it each time. Answers how to stop that. */
export function followSourceList(then: () => void): () => void {
  const load = () => void readList().then(then, () => undefined)
  load()
  return window.mangaShelf.onSitesChanged(load)
}

/** Every source, kept current while sites are added and removed (a cheap local call). */
export function useSourceList(): { sources: SourceInfo[]; loading: boolean } {
  const [sources, setSources] = useState<SourceInfo[]>(lastList)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    const load = () => void readList()
      .then((list) => {
        if (!cancelled) setSources(list)
      })
      .catch(() => {
        // Leave the list empty; the browse view shows nothing.
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    load()
    const off = window.mangaShelf.onSitesChanged(load)
    return () => {
      cancelled = true
      off()
    }
  }, [])
  return { sources, loading }
}

/**
 * The follow list with follow/unfollow helpers. There is one source of truth:
 * library.followed, saved with the library. Most recently followed first.
 */
export function useFollow(): {
  followed: FollowedWork[]
  follow(work: Omit<FollowedWork, 'followedAt'>): void
  unfollow(url: string): void
  isFollowed(url: string): boolean
} {
  const { library, followWork, unfollowWork } = useLibrary()
  return useMemo(
    () => ({
      followed: library.followed,
      follow: followWork,
      unfollow: unfollowWork,
      isFollowed: (url: string) => library.followed.some((entry) => entry.url === url)
    }),
    [library.followed, followWork, unfollowWork]
  )
}

/** A source's name; a site that is not among the added ones is named by its address. */
export function sourceName(sources: SourceInfo[], id: string): string {
  return sources.find((source) => source.id === id)?.name ?? (id.startsWith('custom:') ? `${id.slice(7)} (not added)` : id)
}

/**
 * Wrap a remote image URL so it loads through the manga://web/ proxy, which
 * the CSP allows. Never put a raw https URL in an <img> — the CSP blocks it.
 * With `width` (how wide it is shown) a far larger picture comes as a smaller copy.
 * Only these widths: any number would also accept the index of `urls.map(webImageSrc)`.
 */
export function webImageSrc(url: string, width?: 480 | 720): string {
  return `manga://web/${encodeURIComponent(url)}${width ? `?w=${width}` : ''}`
}
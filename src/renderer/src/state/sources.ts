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
/** The read under way; a change while it is out asks once more before it ends. */
let inFlight: Promise<void> | null = null
let again = false
const readList = (): Promise<void> => {
  if (inFlight) { again = true; return inFlight }
  inFlight = (async () => {
    do {
      again = false
      const list = await window.mangaShelf.listSources().catch(() => null)
      if (list) { lastList = list; wasRead = true }
    } while (again)
  })().finally(() => { inFlight = null })
  return inFlight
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
  // It is read again whenever it changes: the one from last time counts.
  const [loading, setLoading] = useState(() => !wasRead)
  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    const load = () => void readList()
      .then(() => {
        if (!cancelled) setSources(lastList)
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

export { hostOf, sourceName } from '../sites/names'
export { webImageSrc } from './web-image'

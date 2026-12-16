/**
 * Renderer-side helpers for web sources: the source list, the follow list
 * (which lives in library.followed and is mutated through library actions),
 * and the CSP-safe wrapper for remote image URLs.
 */
import { useEffect, useMemo, useState } from 'react'
import type { FollowedWork, SourceInfo } from '../../../shared/sources'
import { hasBackend, useLibrary } from './library'

/** The sources the app ships with, fetched once per mount (a cheap local call). */
export function useSourceList(): { sources: SourceInfo[]; loading: boolean } {
  const [sources, setSources] = useState<SourceInfo[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!hasBackend()) return
    let cancelled = false
    window.mangaShelf
      .listSources()
      .then((list) => {
        if (!cancelled) setSources(list)
      })
      .catch(() => {
        // Leave the list empty; the browse view shows nothing.
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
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

/**
 * Wrap a remote image URL so it loads through the manga://web/ proxy, which
 * the CSP allows. Never put a raw https URL in an <img> — the CSP blocks it.
 */
export function webImageSrc(url: string): string {
  return `manga://web/${encodeURIComponent(url)}`
}
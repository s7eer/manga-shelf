/**
 * The works of all sites for what is chosen, asked for again whenever something came. What was said last is kept, so that a page
 * that is opened again stands there in its first frame.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Feed, FeedAsk } from '../../../shared/feed'
import { hasBackend } from '../state/library'

/** So many at once: a day is only in its right order when all of it is here. It asks no site for more. */
export const AT_FIRST = 600
const MOST_KEPT = 8

const kept = new Map<string, Feed>()
function keep(key: string, feed: Feed): void {
  kept.delete(key)
  kept.set(key, feed)
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!)
}
/** The same choice has the same key, in whatever order its sites were pressed. */
export const keyOf = ({ order, kind, language, sites }: FeedAsk): string => JSON.stringify([order, kind, language, sites && [...sites].sort()])

/** `key` tells one choice from another, also after a site has moved. `until`: so far back somebody has scrolled (ms). Together with a larger `count` it brings further pages. */
export function useSitesFeed(key: string, ask: FeedAsk, count: number, until?: number): Feed | null {
  const [, setTurn] = useState(0)
  const wanted = useRef({ key, ask, count, until })
  wanted.current = { key, ask, count, until }
  const run = useRef({ busy: false, again: false })

  const look = useCallback(async () => {
    if (!hasBackend()) return
    if (run.current.busy) { run.current.again = true; return }
    run.current = { busy: true, again: false }
    const now = wanted.current
    try {
      keep(now.key, await window.mangaShelf.feed(now.ask, now.count, now.until))
      setTurn((turn) => turn + 1)
    } catch { /* The next change asks again. */ }
    const { again } = run.current
    run.current = { busy: false, again: false }
    if (again) void look()
  }, [])

  useEffect(() => { void look() }, [look, key, count])
  useEffect(() => {
    if (!hasBackend()) return
    const off = window.mangaShelf.onFeedChanged(() => void look())
    // Somebody comes back to the window: what is due is asked for. While nobody is there, nothing is.
    const back = () => void look(), online = () => void window.mangaShelf.refreshFeed()
    window.addEventListener('focus', back)
    window.addEventListener('online', online)
    return () => { off(); window.removeEventListener('focus', back); window.removeEventListener('online', online) }
  }, [look])
  return kept.get(key) ?? null
}

/**
 * What a site says of a work that is read there: what it is about, and by whom. It is kept, so that the page of the work
 * stands at once the next time and nothing moves when the site answers.
 */
import { useEffect, useState } from 'react'
import type { Series } from '../../../shared/types'
import { hasBackend } from './library'
import { useWebRefresh } from './web-library'

interface Story { text: string; author: string }
const KEY = 'manga-shelf:site-stories'
const MOST = 80, LONGEST = 3000

let kept: Map<string, Story> | null = null
function known(): Map<string, Story> {
  if (kept) return kept
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    kept = new Map(Array.isArray(saved) ? (saved as [string, Story][]).filter((entry) => Array.isArray(entry) && typeof entry[1]?.text === 'string') : [])
  } catch { kept = new Map() }
  return kept
}
function keep(url: string, story: Story): void {
  const all = known()
  all.delete(url)
  all.set(url, story)
  try { localStorage.setItem(KEY, JSON.stringify([...all].slice(-MOST))) } catch { /* asked again next time */ }
}
/** Sites write their texts for a page of their own. */
const plain = (text: string | null): string => (text ?? '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '').trim().slice(0, LONGEST)

/**
 * Looks for new chapters of a work from a site when its page opens. With `wanted` its story is asked for as well, after that:
 * the app has the answer then, and asks once. `waits`: nobody has answered, and nothing is known from before.
 */
export function useSiteStory(series: Series, wanted: boolean): { story: Story | null; waits: boolean } {
  const { web } = series, refresh = useWebRefresh()
  const [story, setStory] = useState<Story | null>(() => (web && known().get(web.url)) ?? null), [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!web || !hasBackend()) return
    let gone = false
    void refresh(series).then(async (looked) => {
      // Nobody answered: asking again would only wait as long once more.
      if (looked === null || gone || !wanted) return
      const result = await window.mangaShelf.sourceManga(web.sourceId, web.url)
      if (gone || !result.ok) return
      const now = { text: plain(result.value.description), author: result.value.author ?? '' }
      keep(web.url, now)
      setStory(now)
    }).catch(() => {}).finally(() => { if (!gone) setAsked(true) })
    return () => { gone = true }
  }, [web?.sourceId, web?.url, wanted]) // eslint-disable-line react-hooks/exhaustive-deps
  return { story: wanted ? story : null, waits: wanted && !!web && !story && !asked }
}

/** Where the anime of a work stopped, for the page of the work and for the reader. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { standIn } from '../../../shared/anime-places'
import { chaptersIn, questionFor, titleOf, type OpenWork } from '../../../shared/anime-question'
import type { AnimeStop, AnimeWork } from '../../../shared/anime-stop'
import { hasBackend } from './library'

export type { OpenWork }

/** What was answered since the window opened: whoever comes back to a page finds it there in the first frame. */
const answered = new Map<string, AnimeStop | null>()
const MOST = 200

/** "Where the anime stopped" was switched on or off. */
export async function switchAnimeStops(on: boolean): Promise<boolean> {
  const { animeStops } = await window.mangaShelf.setAnimeStops(on)
  answered.clear()
  return animeStops !== false
}

/** Null while nobody knows, for a work without an anime, and for a novel. It can come a moment after the page: nothing may move for it. */
export function useAnimeStop({ series, site }: OpenWork): AnimeStop | null {
  const work = useMemo(() => { const question = questionFor({ series, site }); return question && JSON.stringify(question) }, [series, site])
  const [, setTurn] = useState(0)
  useEffect(() => {
    if (!work || !hasBackend()) return
    let left = false
    void window.mangaShelf.animeStop(JSON.parse(work) as AnimeWork).then((stop) => {
      answered.delete(work)
      answered.set(work, stop)
      if (answered.size > MOST) answered.delete(answered.keys().next().value!)
      if (!left) setTurn((turn) => turn + 1)
    }, () => undefined)
    return () => { left = true }
  }, [work])
  // A site that has answered can call the work by more names, and it is asked about once more: until then what was known of it stays.
  const known = useRef<{ of: string; stop: AnimeStop | null }>({ of: '', stop: null }), of = site?.url ?? series?.web?.url ?? series?.id ?? ''
  const answer = work ? answered.get(work) : null
  if (answer !== undefined || known.current.of !== of) known.current = { of, stop: answer ?? null }
  const { stop } = known.current
  return useMemo(() => stop && standIn(stop, chaptersIn({ series, site }), titleOf({ series, site })), [stop, series, site])
}

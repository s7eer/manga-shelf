/** Where the anime of an open work stopped, by the chapters of its list. It can come a moment after the page: nothing may move for it. */
import { useMemo, useRef } from 'react'
import { useAnimeStop, type OpenWork } from '../state/anime-stop'
import { animeMarks, type AnimeMarks } from './anime-marks'

export function useAnimeMarks({ series, site }: OpenWork): AnimeMarks {
  const stop = useAnimeStop({ series, site })
  return useMemo(() => animeMarks(stop), [stop])
}

/** What is kept comes within this time, while the page itself still comes in. */
const COMES_IN_MS = 300
/** For what would push others aside: it is shown when it was there as soon as the page was, and else at the next visit. */
export function useFromTheStart<T>(value: T | null, isDrawn = true): T | null {
  const since = useRef<number | null>(null), wasThere = useRef(false)
  if (isDrawn) since.current ??= performance.now()
  if (value !== null && performance.now() - (since.current ?? Infinity) < COMES_IN_MS) wasThere.current = true
  return wasThere.current ? value : null
}

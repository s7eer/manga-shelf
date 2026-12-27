/** The page of a work on its site: as it was read last, then as its site says it now. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SourceId, SourceMangaDetails } from '../../../shared/sources'
import { useNoteWork } from '../state/follow-checks'
import { hasBackend } from '../state/library'
import { useNetworkReturn } from '../state/network'
import { askPage, pageKept } from '../state/work-pages'

/** A site that is silent for so long may not answer at all. */
const SLOW_MS = 4000

export interface SitePage {
  /** What it said last, perhaps when the page was open before. */
  details: SourceMangaDetails | null
  /** Why it says nothing now. It stands until the site says something else, also while it is asked again. */
  error: { code: string; message: string } | null
  /** The site was asked and has not said anything for a while. */
  slow: boolean
  asking: boolean
  again(): void
}

/** The same work, chapter for chapter: nothing has to be drawn anew. */
const isSame = (a: SourceMangaDetails, b: SourceMangaDetails): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

export function useSitePage(sourceId: SourceId, url: string): SitePage {
  const [details, setDetails] = useState(() => pageKept(url))
  const [error, setError] = useState<SitePage['error']>(null)
  const [asking, setAsking] = useState(true)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const noteWork = useNoteWork()
  const note = useRef(noteWork)
  note.current = noteWork

  useEffect(() => {
    if (!hasBackend()) return
    let left = false
    setAsking(true)
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS)
    const fail = (code: string, message: string): void => setError({ code, message })
    void askPage(sourceId, url)
      .then((reply) => {
        if (left) return
        if (!reply.ok) return fail(reply.error, reply.message)
        setError(null)
        setDetails((old) => (old && isSame(old, reply.value) ? old : reply.value))
        note.current(reply.value)
      }, (cause) => { if (!left) fail('offline', cause instanceof Error ? cause.message : 'The site could not be reached.') })
      .finally(() => {
        window.clearTimeout(timer)
        if (!left) { setAsking(false); setSlow(false) }
      })
    return () => { left = true; window.clearTimeout(timer) }
  }, [sourceId, url, attempt])
  const again = useCallback(() => setAttempt((value) => value + 1), [])
  // Only what a missing connection can explain: a site that refuses is not asked again by itself.
  useNetworkReturn((error?.code === 'offline' || !navigator.onLine) && !asking, again)

  return { details, error, slow, asking, again }
}

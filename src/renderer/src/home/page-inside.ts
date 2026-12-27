/** The page that lies under a cover in the library: the one its reader stopped at. Made when somebody reaches for the book. */
import { useCallback, useRef, useState } from 'react'
import { readsAsStrip } from '../../../shared/kinds'
import type { Progress, Series } from '../../../shared/types'
import { pageView } from '../../../shared/work-view'
import { preferredVariant } from '../reader/useChapter'
import { hasBackend, useLibrary } from '../state/library'
import { prefersReducedMotion } from '../state/motion'
import { makeOpenBook, openBookKey, turnedOf } from './open-book-pages'
import { sourceOf } from './useOpenBook'

/** Pages that were shown already, by work. */
const shown = new Map<string, { key: string; url: string }>()
/** One after the other: running the mouse along a row of covers opens a dozen files. */
let chain: Promise<unknown> = Promise.resolve()

export function usePageInside(series: Series): [url: string | null, reach: () => void] {
  const { library } = useLibrary()
  const [url, setUrl] = useState(() => shown.get(series.id)?.url ?? null)
  const latest = useRef({ series, library })
  latest.current = { series, library }
  const asked = useRef('')

  const reach = useCallback(() => {
    const { series: work, library: now } = latest.current
    // Where nothing moves the cover stays closed. A novel has words inside, and no picture of a page.
    if (!hasBackend() || prefersReducedMotion() || !work.chapters.length) return
    const saved = now.progress[work.id]
    const chapter = work.chapters.find(({ key }) => key === saved?.chapterKey) ?? work.chapters[0]
    if (chapter.kind === 'text') return
    const place: Progress = saved?.chapterKey === chapter.key ? saved : { chapterKey: chapter.key, page: 1, variant: preferredVariant(work, chapter.key), updatedAt: 0 }
    const what = `${place.chapterKey} ${place.page} ${place.variant} ${turnedOf(chapter, place.variant) ?? ''}`
    if (asked.current === what) return
    asked.current = what
    const show = (key: string, bytes: Uint8Array) => {
      const before = shown.get(work.id)
      if (before?.key === key) { setUrl(before.url); return }
      const address = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
      shown.set(work.id, { key, url: address })
      setUrl(address)
      if (before) window.setTimeout(() => URL.revokeObjectURL(before.url), 5000)
    }
    chain = chain.then(async () => {
      const facing = pageView(work.view, now.readerPrefs, readsAsStrip(work)).mode === 'spread'
      const source = await sourceOf({ series: work, chapter, progress: place }, facing)
      const key = openBookKey(source)
      const kept = await window.mangaShelf.loadOpenBook(work.id).catch(() => null)
      if (kept) show(kept.key, kept.latest)
      if (kept?.key === key) return
      const made = await makeOpenBook(source, (early) => show(key, early.latest))
      await window.mangaShelf.saveOpenBook(work.id, made)
    }).catch((error) => {
      // The drive is away, or the site does not answer: blank paper, and another try the next time.
      asked.current = ''
      console.info('The page under a cover could not be made', error)
    })
  }, [])
  return [url, reach]
}

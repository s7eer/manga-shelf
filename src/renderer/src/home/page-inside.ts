/** The page that lies under a cover in the library: the one its reader stopped at. Made when somebody reaches for the book. */
import { useCallback, useRef, useState, useSyncExternalStore } from 'react'
import { readsAsStrip } from '../../../shared/kinds'
import type { LanguageId } from '../../../shared/languages/index'
import type { Progress, Series } from '../../../shared/types'
import { pageView } from '../../../shared/work-view'
import { preferredVariant } from '../reader/useChapter'
import { hasBackend, useLibrary } from '../state/library'
import { prefersReducedMotion } from '../state/motion'
import { translationStore } from '../translate/store'
import { makeOpenBook, openBookKey, openBookLanguage, turnedOf } from './open-book-pages'
import { sourceOf } from './useOpenBook'

/** Pages that were shown already, by work, with the language they were made for. */
const shown = new Map<string, { key: string; language: LanguageId; url: string }>()
/** One after the other: running the mouse along a row of covers opens a dozen files. */
let chain: Promise<unknown> = Promise.resolve()

export function usePageInside(series: Series): [url: string | null, reach: () => void] {
  const { library } = useLibrary()
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  const [page, setPage] = useState<{ language: LanguageId; url: string } | null>(() => {
    const before = shown.get(series.id)
    return before && before.language === translationStore.language() ? { language: before.language, url: before.url } : null
  })
  const latest = useRef({ series, library, language })
  latest.current = { series, library, language }
  const asked = useRef('')

  const reach = useCallback(() => {
    const { series: work, library: now, language: chosen } = latest.current
    // Where nothing moves the cover stays closed. A novel has words inside, and no picture of a page.
    if (!hasBackend() || prefersReducedMotion() || !work.chapters.length) return
    const saved = now.progress[work.id]
    const chapter = work.chapters.find(({ key }) => key === saved?.chapterKey) ?? work.chapters[0]
    if (chapter.kind === 'text') return
    const place: Progress = saved?.chapterKey === chapter.key ? saved : { chapterKey: chapter.key, page: 1, variant: preferredVariant(work, chapter.key), updatedAt: 0 }
    const what = `${chosen} ${place.chapterKey} ${place.page} ${place.variant} ${turnedOf(chapter, place.variant) ?? ''}`
    if (asked.current === what) return
    asked.current = what
    const show = (key: string, bytes: Uint8Array, made: LanguageId) => {
      const before = shown.get(work.id)
      if (before?.key === key && before.language === made) { setPage({ language: made, url: before.url }); return }
      const address = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
      shown.set(work.id, { key, language: made, url: address })
      setPage({ language: made, url: address })
      if (before) window.setTimeout(() => URL.revokeObjectURL(before.url), 5000)
    }
    chain = chain.then(async () => {
      const facing = pageView(work.view, now.readerPrefs, readsAsStrip(work)).mode === 'spread'
      const source = await sourceOf({ series: work, chapter, progress: place }, facing)
      const made = source.prefs.language
      const key = openBookKey(source)
      const kept = await window.mangaShelf.loadOpenBook(work.id).catch(() => null)
      const keptHere = kept && openBookLanguage(kept.key) === made ? kept : null
      if (keptHere) show(keptHere.key, keptHere.latest, made)
      if (keptHere?.key === key) return
      const opened = await makeOpenBook(source, (early) => show(key, early.latest, made))
      await window.mangaShelf.saveOpenBook(work.id, opened)
    }).catch((error) => {
      // The drive is away, or the site does not answer: blank paper, and another try the next time.
      asked.current = ''
      console.info('The page under a cover could not be made', error)
    })
  }, [])
  return [page && page.language === language ? page.url : null, reach]
}

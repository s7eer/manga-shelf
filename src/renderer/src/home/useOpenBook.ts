import { useEffect, useState } from 'react'
import type { OpenBookPages } from '../../../shared/open-book'
import { DEFAULT_TRANSLATE_PREFS } from '../../../shared/translate-prefs'
import { chapterPageCount, hasBackend, type ResumeInfo } from '../state/library'
import { translationStore } from '../translate/store'
import { makeOpenBook, openBookKey, translationKeyOf, type OpenBookSource } from './open-book-pages'

export interface OpenBook {
  /** Picture addresses: the page read last, and the one before it (null = an empty sheet). */
  latest: string
  earlier: string | null
}

/** The book as it was last shown, so coming back to Home shows it at once. */
let shown: { seriesId: string; key: string; book: OpenBook } | null = null

function show(seriesId: string, pages: OpenBookPages): OpenBook {
  if (shown?.seriesId === seriesId && shown.key === pages.key) return shown.book
  const address = (bytes: Uint8Array): string => URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
  const old = shown?.book
  const book = { latest: address(pages.latest), earlier: pages.earlier && address(pages.earlier) }
  shown = { seriesId, key: pages.key, book }
  // The old pictures may still be on screen for a moment.
  if (old) window.setTimeout(() => { for (const url of [old.latest, old.earlier]) if (url) URL.revokeObjectURL(url) }, 5000)
  return book
}

async function sourceOf({ series, chapter, progress }: ResumeInfo): Promise<OpenBookSource> {
  const prefs = await window.mangaShelf.getTranslatePrefs().catch(() => DEFAULT_TRANSLATE_PREFS)
  const pageCount = chapterPageCount(chapter, progress!.variant)
  const translation = pageCount && translationStore.showing()
    ? await window.mangaShelf.loadTranslation({ sourceUrl: translationKeyOf(series, chapter, progress!.variant), pageCount }).catch(() => null)
    : null
  return { series, chapter, progress: progress!, translation, prefs }
}

/**
 * The book on Home, open where reading stopped. `undefined` while it is being
 * looked up, null when there is nothing to open (not started, or the pages
 * cannot be reached and were never kept).
 */
export function useOpenBook(resume: ResumeInfo | null): OpenBook | null | undefined {
  const seriesId = resume?.series.id
  const progress = resume?.progress
  const place = progress && `${progress.chapterKey}|${progress.page}|${progress.variant ?? ''}`
  const [book, setBook] = useState<OpenBook | null | undefined>(() => (shown && shown.seriesId === seriesId && place ? shown.book : undefined))

  useEffect(() => {
    if (!resume || !seriesId || !place || !hasBackend()) { setBook(null); return }
    let gone = false
    if (shown?.seriesId !== seriesId) setBook(undefined)
    void (async () => {
      const [source, kept] = await Promise.all([sourceOf(resume), window.mangaShelf.loadOpenBook(seriesId).catch(() => null)])
      if (gone) return
      if (kept) setBook(show(seriesId, kept))
      if (kept?.key === openBookKey(source)) return
      try {
        const made = await makeOpenBook(source)
        // Kept even when Home was left in the meantime: it is there next time.
        void window.mangaShelf.saveOpenBook(seriesId, made).catch(() => {})
        if (!gone) setBook(show(seriesId, made))
      } catch (error) {
        console.info('The open book could not be made', error)
        if (!gone && !kept) setBook(null)
      }
    })()
    return () => { gone = true }
  }, [seriesId, place]) // eslint-disable-line react-hooks/exhaustive-deps
  return book
}

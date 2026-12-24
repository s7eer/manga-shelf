import { useEffect, useState } from 'react'
import { readsAsStrip } from '../../../shared/kinds'
import type { OpenBookPages } from '../../../shared/open-book'
import { DEFAULT_TRANSLATE_PREFS } from '../../../shared/translate-prefs'
import { chapterPageCount } from '../../../shared/variants'
import { pageView } from '../../../shared/work-view'
import { hasBackend, useLibrary } from '../state/library'
import { makeOpenBook, openBookKey, savedTranslation, type OpenBookSource } from './open-book-pages'
import type { ResumeInfo } from './resume'

export interface OpenBook {
  /** Picture addresses: the page read last, the one before it, and the one that lies under it (null = an empty sheet). */
  latest: string
  earlier: string | null
  next: string | null
}

const PARTS = ['latest', 'earlier', 'next'] as const

/** The book as it was last shown, so coming back to Home shows it at once. */
let shown: { seriesId: string; pages: OpenBookPages; book: OpenBook } | null = null

function show(seriesId: string, pages: OpenBookPages): OpenBook {
  const before = shown
  if (before?.seriesId === seriesId && before.pages.key === pages.key) return before.book
  // A picture that is on screen already keeps its address, so it does not blink when the next page joins it.
  const address = (part: (typeof PARTS)[number]): string | null => {
    const bytes = pages[part]
    if (!bytes) return null
    return before && before.pages[part] === bytes ? before.book[part] : URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
  }
  const book: OpenBook = { latest: address('latest')!, earlier: address('earlier'), next: address('next') }
  shown = { seriesId, pages, book }
  // The old pictures may still be on screen for a moment.
  const gone = PARTS.flatMap((part) => (before && before.book[part] !== book[part] ? before.book[part] ?? [] : []))
  window.setTimeout(() => { for (const url of gone) URL.revokeObjectURL(url) }, 5000)
  return book
}

/** What is needed to make the pictures of one place in a work. */
export async function sourceOf({ series, chapter, progress }: Pick<ResumeInfo, 'series' | 'chapter' | 'progress'>, facing: boolean): Promise<OpenBookSource> {
  const { variant } = progress!
  const [prefs, translation] = await Promise.all([
    window.mangaShelf.getTranslatePrefs().catch(() => DEFAULT_TRANSLATE_PREFS),
    savedTranslation(series, chapter, variant, chapterPageCount(chapter, variant))
  ])
  return { series, chapter, progress: progress!, facing, translation, prefs }
}

/**
 * The book on Home, open where reading stopped. `undefined` while it is being
 * looked up, null when there is nothing to open (not started, or the pages
 * cannot be reached and were never kept).
 */
export function useOpenBook(resume: ResumeInfo | null): OpenBook | null | undefined {
  const { library } = useLibrary()
  // Each work has a view of its own: a strip is never read two pages at a time.
  const facing = !!resume && pageView(resume.series.view, library.readerPrefs, readsAsStrip(resume.series)).mode === 'spread'
  const seriesId = resume?.series.id
  const progress = resume?.progress
  const place = progress && `${progress.chapterKey}|${progress.page}|${progress.variant ?? ''}|${facing}`
  const [book, setBook] = useState<OpenBook | null | undefined>(() => (shown && shown.seriesId === seriesId && place ? shown.book : undefined))

  useEffect(() => {
    // A novel has no pages to show: its cover stands there closed.
    if (!resume || !seriesId || !place || !hasBackend() || resume.chapter.kind === 'text') { setBook(null); return }
    let gone = false
    if (shown?.seriesId !== seriesId) setBook(undefined)
    void (async () => {
      const [source, kept] = await Promise.all([sourceOf(resume, facing), window.mangaShelf.loadOpenBook(seriesId).catch(() => null)])
      if (gone) return
      if (kept) setBook(show(seriesId, kept))
      // The chapter that was read last is gone with its file: what was kept of it still lies open, and never a page of the one that comes next.
      if (resume.chapter.key !== resume.progress!.chapterKey) { if (!kept) setBook(null); return }
      if (kept?.key === openBookKey(source)) return
      try {
        const made = await makeOpenBook(source, (early) => { if (!gone) setBook(show(seriesId, early)) })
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

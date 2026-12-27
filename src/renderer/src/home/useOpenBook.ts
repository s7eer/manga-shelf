import { useEffect, useState, useSyncExternalStore } from 'react'
import { readsAsStrip } from '../../../shared/kinds'
import type { LanguageId } from '../../../shared/languages/index'
import type { OpenBookPages } from '../../../shared/open-book'
import { DEFAULT_TRANSLATE_PREFS } from '../../../shared/translate-prefs'
import { chapterPageCount } from '../../../shared/variants'
import { pageView } from '../../../shared/work-view'
import { hasBackend, useLibrary } from '../state/library'
import { translationStore } from '../translate/store'
import { makeOpenBook, openBookKey, openBookLanguage, savedTranslation, type OpenBookSource } from './open-book-pages'
import type { ResumeInfo } from './resume'

export interface OpenBook {
  /** Picture addresses: the page read last, the one before it, and the one that lies under it (null = an empty sheet). */
  latest: string
  earlier: string | null
  next: string | null
}

const PARTS = ['latest', 'earlier', 'next'] as const

/** The book as it was last shown, so coming back to Home shows it at once. */
let shown: { seriesId: string; language: LanguageId; pages: OpenBookPages; book: OpenBook } | null = null

function show(seriesId: string, pages: OpenBookPages, language: LanguageId): OpenBook {
  const before = shown
  const same = before && before.seriesId === seriesId && before.language === language ? before : null
  if (same && same.pages.key === pages.key) return same.book
  // A picture that is on screen already keeps its address, so it does not blink when the next page joins it.
  const address = (part: (typeof PARTS)[number]): string | null => {
    const bytes = pages[part]
    if (!bytes) return null
    return same && same.pages[part] === bytes ? same.book[part] : URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
  }
  const book: OpenBook = { latest: address('latest')!, earlier: address('earlier'), next: address('next') }
  shown = { seriesId, language, pages, book }
  // The old pictures may still be on screen for a moment.
  const gone = PARTS.flatMap((part) => (before && before.book[part] !== book[part] ? before.book[part] ?? [] : []))
  window.setTimeout(() => { for (const url of gone) URL.revokeObjectURL(url) }, 5000)
  return book
}

/** What is needed to make the pictures of one place in a work. */
export async function sourceOf({ series, chapter, progress }: Pick<ResumeInfo, 'series' | 'chapter' | 'progress'>, facing: boolean): Promise<OpenBookSource> {
  const { variant } = progress!
  const prefs = await window.mangaShelf.getTranslatePrefs().catch(() => DEFAULT_TRANSLATE_PREFS)
  const translation = await savedTranslation(series, chapter, variant, chapterPageCount(chapter, variant), prefs.language)
  const names = translation ? await translationStore.namesOf(series.title, prefs.language) : []
  return { series, chapter, progress: progress!, facing, translation, prefs, names }
}

/**
 * The book on Home, open where reading stopped. `undefined` while it is being
 * looked up, null when there is nothing to open (not started, or the pages
 * cannot be reached and were never kept).
 */
export function useOpenBook(resume: ResumeInfo | null): OpenBook | null | undefined {
  const { library } = useLibrary()
  const language = useSyncExternalStore(translationStore.subscribe, translationStore.language)
  // Each work has a view of its own: a strip is never read two pages at a time.
  const facing = !!resume && pageView(resume.series.view, library.readerPrefs, readsAsStrip(resume.series)).mode === 'spread'
  const seriesId = resume?.series.id
  const progress = resume?.progress
  const place = progress && `${progress.chapterKey}|${progress.page}|${progress.variant ?? ''}|${facing}`
  const [book, setBook] = useState<{ language: LanguageId; book: OpenBook } | null | undefined>(() => (
    shown && shown.seriesId === seriesId && shown.language === language && place ? { language: shown.language, book: shown.book } : undefined
  ))
  useEffect(() => { void translationStore.loadPrefs() }, [])

  useEffect(() => {
    // A novel has no pages to show: its cover stands there closed.
    if (!resume || !seriesId || !place || !hasBackend() || resume.chapter.kind === 'text') { setBook(null); return }
    let gone = false
    // The kept pictures of another language are not shown while those of this one are on their way.
    if (shown?.seriesId !== seriesId || shown.language !== language) setBook(undefined)
    void (async () => {
      const [source, kept] = await Promise.all([sourceOf(resume, facing), window.mangaShelf.loadOpenBook(seriesId).catch(() => null)])
      if (gone) return
      const of = source.prefs.language
      // The store is about to tell the language the book is for: that run makes it.
      if (of !== language) return
      const keptHere = kept && openBookLanguage(kept.key) === of ? kept : null
      if (keptHere) setBook({ language: of, book: show(seriesId, keptHere, of) })
      // The chapter that was read last is gone with its file: what was kept of it still lies open, and never a page of the one that comes next.
      if (resume.chapter.key !== resume.progress!.chapterKey) { if (!keptHere) setBook(null); return }
      if (keptHere?.key === openBookKey(source)) return
      try {
        const made = await makeOpenBook(source, (early) => { if (!gone) setBook({ language: of, book: show(seriesId, early, of) }) })
        // Kept even when Home was left in the meantime: it is there next time.
        void window.mangaShelf.saveOpenBook(seriesId, made).catch(() => {})
        if (!gone) setBook({ language: of, book: show(seriesId, made, of) })
      } catch (error) {
        console.info('The open book could not be made', error)
        if (!gone && !keptHere) setBook(null)
      }
    })()
    return () => { gone = true }
  }, [seriesId, place, language]) // eslint-disable-line react-hooks/exhaustive-deps
  return book && book.language === language ? book.book : undefined
}

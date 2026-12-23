import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { TranslatorState } from '../../../shared/translate'
import { hasBackend } from '../state/library'
import type { PageReader } from './page-image'
import { translationStore } from './store'

export interface TranslationControls {
  /** Every page has its translation. */
  complete: boolean
  /** Some pages have one, and translations are being shown. */
  visible: boolean
  working: boolean
  donePages: number
  pageCount: number
  /** What the note above the dock says; null when it is closed. */
  note: 'setup' | 'working' | 'busy' | 'failed' | null
  message: string
  setup: TranslatorState | null
  /** The Translate button: start or go on, or switch between the translation and the original. */
  press(): void
  stop(): void
  again(): void
  recheck(): void
  dismiss(): void
}

/** The reader's Translate button and its note, for one open chapter. */
export function useTranslation(reader: PageReader | null, title: string, currentPage: number): TranslationControls {
  const sourceUrl = reader?.sourceUrl
  const chapter = useSyncExternalStore(translationStore.subscribe, () => translationStore.chapter(sourceUrl))
  const shown = useSyncExternalStore(translationStore.subscribe, translationStore.showing)
  const [setup, setSetup] = useState<TranslatorState | null>(null)
  const [open, setOpen] = useState<'setup' | 'working' | 'busy' | null>(null)

  useEffect(() => {
    setOpen(null)
    if (reader) void translationStore.open(reader)
  }, [reader])
  useEffect(() => () => translationStore.freeOverlays(), [])

  const pageCount = reader?.pageCount ?? 0
  const donePages = chapter.doc ? Object.keys(chapter.doc.pages).length : 0
  const complete = pageCount > 0 && donePages >= pageCount

  const start = useCallback(async () => {
    if (!reader || !hasBackend()) return
    if (translationStore.busyElsewhere(reader.sourceUrl)) { setOpen('busy'); return }
    translationStore.clearFailure(reader.sourceUrl)
    setOpen('working')
    const state = await window.mangaShelf.getTranslatorState().catch((): TranslatorState => 'not-installed')
    setSetup(state)
    if (state !== 'ready') { setOpen('setup'); return }
    translationStore.show(true)
    await translationStore.translate(reader, title, currentPage)
    setOpen((now) => (now === 'working' ? null : now))
  }, [reader, title, currentPage])

  const press = useCallback(() => {
    if (chapter.working) setOpen((now) => (now ? null : 'working'))
    else if (complete) translationStore.show(!shown)
    // Nothing yet, or a translation that was stopped: go on with the pages that are missing.
    else void start()
  }, [chapter.working, complete, shown, start])

  const failure = chapter.working ? null : chapter.failure
  const needsSetup = failure?.reason === 'signed-out' || failure?.reason === 'not-installed'
  return {
    complete, visible: shown && donePages > 0, working: chapter.working, donePages, pageCount,
    note: open === 'setup' || open === 'busy' ? open : needsSetup ? 'setup' : failure ? 'failed' : open === 'working' ? 'working' : null,
    message: failure?.message ?? '',
    setup: needsSetup ? (failure!.reason as TranslatorState) : setup,
    press,
    stop: useCallback(() => { translationStore.stop(); setOpen(null) }, []),
    again: useCallback(() => { if (reader) void translationStore.forget(reader).then(start) }, [reader, start]),
    recheck: useCallback(() => { void start() }, [start]),
    dismiss: useCallback(() => { setOpen(null); if (sourceUrl) translationStore.clearFailure(sourceUrl) }, [sourceUrl])
  }
}

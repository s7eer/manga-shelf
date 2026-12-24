import { useEffect, useSyncExternalStore } from 'react'
import type { PageReader } from './page-image'
import { isLight } from '../state/light'
import { translationStore } from './store'

/** Lettering a page takes a moment of work: it waits until a page turn has ended. */
const DELAY_MS = 450

/**
 * Letters the pages around the ones on screen, in this order. A turn then shows them translated from
 * its first frame, instead of the original page with the translation appearing on it afterwards.
 */
export function useTranslationAhead(reader: PageReader | null, pages: number[]): void {
  const shown = useSyncExternalStore(translationStore.subscribe, translationStore.showing)
  const doc = useSyncExternalStore(translationStore.subscribe, () => translationStore.chapter(reader?.sourceUrl).doc)
  // Lettering is work for the processor: a PC with little to spare does only the pages that come next.
  const wanted = (isLight() ? pages.slice(0, 2) : pages).join()
  useEffect(() => {
    if (!reader || !shown || !doc || !wanted) return
    const timer = window.setTimeout(() => { for (const page of wanted.split(',')) translationStore.prepare(reader, Number(page)) }, DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [reader, shown, doc, wanted])
}

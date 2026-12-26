import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { prefersReducedMotion } from '../state/motion'
import type { PageReader } from './page-image'
import { MendMarks } from './MendMarks'
import { translationStore } from './store'

/**
 * Lays the translation over one page: cleaned bubbles with the Arabic lettering.
 * One that is ready when the page appears shows in the same frame; one that
 * arrives later fades in, but not where a translation is replaced: the original words would show through. The page
 * underneath is never touched.
 */
export function TranslatedLayer({ reader, page }: { reader: PageReader; page: number }) {
  const host = useRef<HTMLSpanElement>(null)
  const settled = useRef(false)
  const shown = useSyncExternalStore(translationStore.subscribe, translationStore.showing)
  const lines = useSyncExternalStore(translationStore.subscribe, useCallback(() => translationStore.chapter(reader.sourceUrl).doc?.pages[page], [reader.sourceUrl, page]))
  const patches = useSyncExternalStore(translationStore.subscribe, useCallback(() => translationStore.overlay(reader.sourceUrl, page), [reader.sourceUrl, page]))

  useEffect(() => { if (shown && lines) translationStore.prepare(reader, page) }, [shown, lines, reader, page, patches])

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    if (!shown || !patches?.length) { element.replaceChildren(); return }
    if (element.firstChild === patches[0].canvas) return
    const fade = settled.current && !element.firstChild && !prefersReducedMotion()
    for (const { canvas, left, top, width, height } of patches) {
      canvas.className = fade ? 'page-translated is-fading-in' : 'page-translated'
      Object.assign(canvas.style, { left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` })
    }
    element.replaceChildren(...patches.map((patch) => patch.canvas))
  }, [shown, patches])

  useEffect(() => {
    settled.current = true
    const element = host.current
    return () => { settled.current = false; element?.replaceChildren() }
  }, [])

  return <>
    <span className="page-translate" ref={host} aria-hidden="true" data-page={page} data-state={shown && patches ? 'ready' : lines?.length ? 'waiting' : 'none'} />
    {shown && patches && <MendMarks sourceUrl={reader.sourceUrl} page={page} patches={patches} />}
  </>
}

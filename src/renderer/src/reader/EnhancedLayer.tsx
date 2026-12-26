import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { prefersReducedMotion } from '../state/motion'
import { usePageTurn } from '../state/page-turns'
import { enhanceStore } from './enhance'

interface Props {
  sourceUrl: string
  page: number
  enabled: boolean
}

/**
 * Lays the enhanced copy of a page over its normal canvas once it is ready.
 * A copy that is ready when the page appears is shown in the same frame (so a
 * page turn never flashes the plain page); one that arrives while the page is on
 * screen fades in, unless reduced motion is asked for. The canvas underneath is
 * never touched. The copy is made from the page as its file has it, and turned here with it.
 */
export function EnhancedLayer({ sourceUrl, page, enabled }: Props) {
  const host = useRef<HTMLSpanElement>(null)
  const settled = useRef(false)
  const turn = usePageTurn(sourceUrl, page)
  const entry = useSyncExternalStore(
    enhanceStore.subscribe,
    useCallback(() => enhanceStore.get(sourceUrl, page), [sourceUrl, page])
  )
  const image = enabled && entry?.status === 'ready' ? entry.image : undefined

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    if (!image) {
      if (element.firstChild) element.replaceChildren()
      if (enabled && entry?.status === 'ready' && !entry.image) enhanceStore.ensureImage(sourceUrl, page)
      return
    }
    if (element.firstChild === image) return
    const fade = settled.current && !prefersReducedMotion()
    image.className = fade ? 'page-enhanced is-fading-in' : 'page-enhanced'
    element.replaceChildren(image)
  }, [image, enabled, entry, sourceUrl, page])

  useEffect(() => {
    settled.current = true
    const element = host.current
    return () => {
      settled.current = false
      element?.replaceChildren()
    }
  }, [])

  return (
    <span
      className="page-enhance"
      ref={host}
      aria-hidden="true"
      data-page={page}
      data-turn={turn || undefined}
      data-state={enabled ? (image ? 'ready' : entry?.status ?? 'none') : 'off'}
    />
  )
}

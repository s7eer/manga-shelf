import { useCallback, useEffect, useRef } from 'react'
import { goOnWithTab, isTabbedTo } from '../state/tab-focus'

const pagesOf = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('#spread button.page-button')]

/**
 * The keyboard was on a page when it turned: it goes on to the page that came, on the same side, so that Enter goes
 * on the same way. Otherwise the next Tab would start at the top of the window. To be called before a page turns.
 */
export function usePageFocus(...place: unknown[]): () => void {
  const side = useRef(-1)
  useEffect(() => {
    const at = side.current
    side.current = -1
    if (at < 0 || (document.activeElement && document.activeElement !== document.body)) return
    const pages = pagesOf()
    const next = pages[at] ?? pages.at(-1)
    goOnWithTab(next && !next.disabled ? next : document.getElementById('reader'))
  }, place)
  return useCallback(() => {
    const at = document.activeElement
    side.current = isTabbedTo(at) ? pagesOf().findIndex((page) => page === at) : -1
  }, [])
}

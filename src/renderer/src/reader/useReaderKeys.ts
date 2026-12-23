import { useEffect, useRef } from 'react'

/** What the reader's keyboard shortcuts act on. Read fresh on every key press. */
export interface ReaderKeyActions {
  rtl: boolean
  fullscreen: boolean
  /** The last page of the chapter, for End. */
  lastPage: number
  turn(delta: 1 | -1): void
  goToPage(page: number): void
  zoomBy(factor: number): void
  resetZoom(): void
  toggleFullscreen(): void
  setFullscreen(on: boolean): void
  toggleEnhance(): void
  /** T: translate the chapter, or switch between the translation and the original. */
  toggleTranslation(): void
  /** B: bookmark the page on screen; the key does nothing without it. */
  toggleBookmark?(): void
  openHelp(): void
  back(): void
}

/**
 * The reader's keyboard shortcuts (listed in ShortcutHelp): arrows follow the
 * reading direction, PageUp/PageDown/Space turn, Home/End jump, F fullscreen,
 * B bookmark, E enhance, T translate, +/-/0 zoom (with or without Ctrl), ? help, Esc leaves
 * fullscreen and then the reader. Ignored while a dialog is open or a text
 * field has focus.
 */
export function useReaderKeys(actions: ReaderKeyActions): void {
  const latest = useRef(actions)
  latest.current = actions

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const a = latest.current
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (event.altKey || event.metaKey) return
      if (event.ctrlKey) {
        if (event.key === '=' || event.key === '+') { event.preventDefault(); a.zoomBy(1.1) }
        else if (event.key === '-') { event.preventDefault(); a.zoomBy(1 / 1.1) }
        else if (event.key === '0') { event.preventDefault(); a.resetZoom() }
        return
      }
      const next = () => { event.preventDefault(); a.turn(1) }
      const prev = () => { event.preventDefault(); a.turn(-1) }
      switch (event.key) {
        case 'ArrowLeft': return a.rtl ? next() : prev()
        case 'ArrowRight': return a.rtl ? prev() : next()
        case 'PageDown': return next()
        case 'PageUp': return prev()
        case ' ': return event.shiftKey ? prev() : next()
        case 'Home': event.preventDefault(); return a.goToPage(1)
        case 'End': event.preventDefault(); return a.goToPage(a.lastPage)
        case 'f': case 'F': event.preventDefault(); return a.toggleFullscreen()
        case 'b': case 'B':
          if (!a.toggleBookmark) return
          event.preventDefault()
          return a.toggleBookmark()
        case 'e': case 'E': event.preventDefault(); return a.toggleEnhance()
        case 't': case 'T': event.preventDefault(); return a.toggleTranslation()
        case '+': case '=': event.preventDefault(); return a.zoomBy(1.1)
        case '-': case '_': event.preventDefault(); return a.zoomBy(1 / 1.1)
        case '0': event.preventDefault(); return a.resetZoom()
        case '?': event.preventDefault(); return a.openHelp()
        case 'Escape':
          event.preventDefault()
          if (a.fullscreen) a.setFullscreen(false)
          else a.back()
          return
      }
    }
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])
}

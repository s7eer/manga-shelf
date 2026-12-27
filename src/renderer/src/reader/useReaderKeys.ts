import { useEffect, useRef } from 'react'
import { keyName } from './key-name'

/** Space or an arrow held down goes on step by step, not as fast as the keyboard repeats it. */
const STEP_AGAIN_MS = 320

/** What the reader's keyboard shortcuts act on. Read fresh on every key press. */
export interface ReaderKeyActions {
  rtl: boolean
  fullscreen: boolean
  turn(delta: 1 | -1): void
  /** A turn still waits for its pages. */
  busy(): boolean
  goToPage(page: number): void
  goToEnd(): void
  zoomBy(factor: number): void
  resetZoom(): void
  toggleFullscreen(): void
  setFullscreen(on: boolean): void
  toggleEnhance(): void
  /** T: translate the chapter, or switch between the translation and the original. */
  toggleTranslation(): void
  /** B: bookmark the page on screen; the key does nothing without it. */
  toggleBookmark?(): void
  /** N and P: another chapter; nothing happens without one. C: the list of them. */
  goChapter(delta: 1 | -1): void
  toggleChapters(): void
  /** G: all pages of the chapter, small. */
  togglePages(): void
  /** S: other pages lie side by side in this chapter, one further. */
  shiftPairs(): void
  /** R, and to the left with Shift: a page that was scanned the wrong way round. */
  rotate(by: 1 | -1): void
  /** Backspace: to where reading stopped, while something else is on the screen. */
  wayBack(): void
  /** Up and Down while they are held: a strip, or a page that is taller than the window. */
  scroll: { hold(direction: 1 | -1): void; release(): void }
  /** Space and Page Down: the rest of what is on screen first, then on. */
  advance(direction: 1 | -1): void
  openHelp(): void
  /** Esc: close what is open over the page. False when nothing is. */
  closeOpen(): boolean
  back(): void
}

/**
 * The reader's keyboard shortcuts (listed in ShortcutHelp): Left and Right follow the
 * reading direction, Up and Down scroll while held, PageUp/PageDown/Space go on, Home/End jump,
 * N, P and C other chapters, G all pages of this one, S other pairs in it, R a page turned, Backspace back to where reading stopped, F fullscreen, B bookmark,
 * E enhance, T translate, +/-/0 zoom (with or without Ctrl), ? help, Esc closes what is open over the page, then leaves fullscreen, then the reader.
 * Ignored while a dialog is open or a text field has focus.
 */
export function useReaderKeys(actions: ReaderKeyActions): void {
  const latest = useRef(actions)
  latest.current = actions

  useEffect(() => {
    let stepped = 0
    const listener = (event: KeyboardEvent) => {
      const a = latest.current
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && event.key !== 'Escape') return
      if (event.altKey || event.metaKey) return
      if (event.ctrlKey) {
        if (event.key === '=' || event.key === '+') { event.preventDefault(); a.zoomBy(1.1) }
        else if (event.key === '-') { event.preventDefault(); a.zoomBy(1 / 1.1) }
        else if (event.key === '0') { event.preventDefault(); a.resetZoom() }
        return
      }
      const step = (go: () => void) => {
        event.preventDefault()
        // A key that is held presses no pages ahead: they would go on turning after it was let go of.
        if (event.repeat && (a.busy() || event.timeStamp - stepped < STEP_AGAIN_MS)) return
        stepped = event.timeStamp
        go()
      }
      const next = () => step(() => a.turn(1))
      const prev = () => step(() => a.turn(-1))
      const on = (direction: 1 | -1) => step(() => a.advance(direction))
      const hold = (direction: 1 | -1) => { event.preventDefault(); if (!event.repeat) a.scroll.hold(direction) }
      /** Held down, these would run through all chapters, or switch on and off. */
      const once = (act: () => void) => { event.preventDefault(); if (!event.repeat) act() }
      switch (keyName(event)) {
        case 'ArrowLeft': return a.rtl ? next() : prev()
        case 'ArrowRight': return a.rtl ? prev() : next()
        case 'ArrowDown': return hold(1)
        case 'ArrowUp': return hold(-1)
        case 'PageDown': return on(1)
        case 'PageUp': return on(-1)
        case ' ': return on(event.shiftKey ? -1 : 1)
        case 'Home': event.preventDefault(); return a.goToPage(1)
        case 'End': event.preventDefault(); return a.goToEnd()
        case 'f': case 'F': return once(a.toggleFullscreen)
        case 'b': case 'B': return a.toggleBookmark && once(a.toggleBookmark)
        case 'n': case 'N': return once(() => a.goChapter(1))
        case 'p': case 'P': return once(() => a.goChapter(-1))
        case 'c': case 'C': return once(a.toggleChapters)
        case 'g': case 'G': return once(a.togglePages)
        case 's': case 'S': return once(a.shiftPairs)
        case 'r': case 'R': return once(() => a.rotate(event.shiftKey ? -1 : 1))
        case 'Backspace': return once(a.wayBack)
        case 'e': case 'E': return once(a.toggleEnhance)
        case 't': case 'T': return once(a.toggleTranslation)
        case '+': case '=': event.preventDefault(); return a.zoomBy(1.1)
        case '-': case '_': event.preventDefault(); return a.zoomBy(1 / 1.1)
        case '0': event.preventDefault(); return a.resetZoom()
        case '?': event.preventDefault(); return a.openHelp()
        case 'Escape':
          event.preventDefault()
          if (event.repeat || a.closeOpen()) return
          if (a.fullscreen) a.setFullscreen(false)
          else a.back()
          return
      }
    }
    // Also when the window loses the keyboard in the middle: a key that never comes up would scroll for ever.
    const release = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      latest.current.scroll.release()
    }
    document.addEventListener('keydown', listener)
    document.addEventListener('keyup', release)
    window.addEventListener('blur', release)
    return () => {
      document.removeEventListener('keydown', listener)
      document.removeEventListener('keyup', release)
      window.removeEventListener('blur', release)
    }
  }, [])
}

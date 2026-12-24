import { useEffect, useRef } from 'react'
import type { Group } from '../components/ShortcutHelp'

export interface NovelKeyActions {
  /** The way the text runs, for the arrows to the side. */
  rtl: boolean
  /** Reading aloud is on: Space and the side arrows belong to the voice. */
  speaking: boolean
  lines(way: 1 | -1): void
  screen(way: 1 | -1): void
  toEdge(edge: 'start' | 'end'): void
  chapter(step: 1 | -1): void
  size(step: 1 | -1 | 0): void
  toggleFullscreen(): void
  toggleTranslation(): void
  toggleBookmark(): void
  toggleVoice(): void
  pauseVoice(): void
  sentence(step: 1 | -1): void
  contents(): void
  find(): void
  openHelp(): void
  /** Close what is open over the page, then leave full screen, then the reader. */
  escape(): void
}

/** The keys of the novel reader, as the sheet of shortcuts lists them. */
export const novelShortcuts = (rtl: boolean): Group[] => [
  {
    title: 'Reading',
    items: [
      { keys: ['Space'], label: 'A window further' },
      { keys: ['Shift', 'Space'], label: 'A window back' },
      { keys: [rtl ? '←' : '→', rtl ? '→' : '←'], label: 'A window further, or back' },
      { keys: ['↓', '↑'], label: 'A few lines further, or back' },
      { keys: ['Home', 'End'], label: 'Start and end of the chapter' },
      { keys: ['N', 'P'], label: 'Next and previous chapter' },
      { keys: ['C'], label: 'Contents' },
      { keys: ['Ctrl', 'F'], label: 'Find in this chapter' }
    ]
  },
  {
    title: 'Reading aloud',
    items: [
      { keys: ['R'], label: 'Read aloud from here, or stop' },
      { keys: ['Space'], label: 'Pause and go on' },
      { keys: [rtl ? '←' : '→', rtl ? '→' : '←'], label: 'A sentence further, or back' }
    ]
  },
  {
    title: 'View and tools',
    items: [
      { keys: ['+', '−'], label: 'Larger and smaller letters' },
      { keys: ['0'], label: 'Usual letter size' },
      { keys: ['T'], label: 'Translate, or show the original' },
      { keys: ['B'], label: 'Bookmark this paragraph' },
      { keys: ['F'], label: 'Fullscreen on / off' },
      { keys: ['Esc'], label: 'Exit fullscreen, or leave the reader' },
      { keys: ['?'], label: 'Show this list' }
    ]
  }
]

/** Ignored while a dialog is open or a text field has focus, like the keys of the other readers. */
export function useNovelKeys(actions: NovelKeyActions): void {
  const latest = useRef(actions)
  latest.current = actions

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      const a = latest.current
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      const target = event.target instanceof Element ? event.target : null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (event.altKey || event.metaKey) return
      const act = (run: () => void): void => { event.preventDefault(); run() }
      const key = event.key.toLowerCase()
      if (key === '+' || key === '=') return act(() => a.size(1))
      if (key === '-' || key === '_') return act(() => a.size(-1))
      if (key === '0') return act(() => a.size(0))
      if (event.ctrlKey) {
        if (key === 'f') act(a.find)
        return
      }
      // A button that has focus is pressed with Space, as everywhere.
      if (key === ' ' && target?.closest('button, a, summary') && !event.repeat && target.matches(':focus-visible')) return
      const side = (way: 1 | -1): void => act(() => (a.speaking ? a.sentence(way) : a.screen(way)))
      switch (key) {
        case ' ': return act(() => (a.speaking ? a.pauseVoice() : a.screen(event.shiftKey ? -1 : 1)))
        case 'arrowleft': return side(a.rtl ? 1 : -1)
        case 'arrowright': return side(a.rtl ? -1 : 1)
        case 'arrowdown': return act(() => a.lines(1))
        case 'arrowup': return act(() => a.lines(-1))
        case 'pagedown': return act(() => a.screen(1))
        case 'pageup': return act(() => a.screen(-1))
        case 'home': return act(() => a.toEdge('start'))
        case 'end': return act(() => a.toEdge('end'))
        case 'n': return act(() => a.chapter(1))
        case 'p': return act(() => a.chapter(-1))
        case 'c': return act(a.contents)
        case '/': case 'f3': return act(a.find)
        case 'r': return act(a.toggleVoice)
        case 't': return act(a.toggleTranslation)
        case 'b': return act(a.toggleBookmark)
        case 'f': return act(a.toggleFullscreen)
        case '?': return act(a.openHelp)
        case 'escape': return act(a.escape)
      }
    }
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])
}

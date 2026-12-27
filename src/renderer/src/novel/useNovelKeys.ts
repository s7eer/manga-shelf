import { useEffect, useRef } from 'react'
import type { Group } from '../components/ShortcutHelp'
import { keyName } from '../reader/key-name'

/** Space held down goes on step by step, not as fast as the keyboard repeats it. */
const STEP_AGAIN_MS = 320
/** With Ctrl the wheel changes the letters by a step for each notch; a touchpad says the same in small pieces. */
const NOTCH = 100

export interface NovelKeyActions {
  /** The way the text runs, for the arrows to the side. */
  rtl: boolean
  /** Reading aloud is on: Space and the side arrows belong to the voice. */
  speaking: boolean
  /** Up or down is pressed, or still held (`again`), until `rest`. */
  run(way: 1 | -1, again: boolean): void
  rest(): void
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
  /** To where reading stopped, while something else is on the page. */
  wayBack(): void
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
      { keys: ['Space'], label: 'One screen forward' },
      { keys: ['Shift', 'Space'], label: 'One screen back' },
      { keys: [rtl ? '←' : '→', rtl ? '→' : '←'], label: 'One screen forward or back' },
      { keys: ['↓', '↑'], label: 'A few lines, or scroll while held' },
      { keys: ['Home', 'End'], label: 'Start and end of the chapter' },
      { keys: ['N', 'P'], label: 'Next and previous chapter' },
      { keys: ['C'], label: 'Contents' },
      { keys: ['Backspace'], label: 'Back to where you were reading' },
      { keys: ['Ctrl', 'F'], label: 'Find in this chapter' }
    ]
  },
  {
    title: 'Reading aloud',
    items: [
      { keys: ['R'], label: 'Read aloud from here, or stop' },
      { keys: ['Space'], label: 'Pause and go on' },
      { keys: [rtl ? '←' : '→', rtl ? '→' : '←'], label: 'One sentence forward or back' }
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

export const NOVEL_MOUSE = 'Mouse: a press on the text shows or hides the controls, Ctrl with the wheel changes the letter size.'

/** Ignored while a dialog is open or a text field has focus, like the keys of the other readers. */
export function useNovelKeys(actions: NovelKeyActions): void {
  const latest = useRef(actions)
  latest.current = actions

  useEffect(() => {
    let stepped = 0
    let turned = 0
    const listener = (event: KeyboardEvent): void => {
      const a = latest.current
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      const target = event.target instanceof Element ? event.target : null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && event.key !== 'Escape') return
      if (event.altKey || event.metaKey) return
      const act = (run: () => void): void => { event.preventDefault(); run() }
      /** However long the key is held. (Its repeats are not left to the browser, which would scroll with some of them.) */
      const once = (run: () => void): void => act(() => { if (!event.repeat) run() })
      const key = keyName(event).toLowerCase()
      if (key === '+' || key === '=') return act(() => a.size(1))
      if (key === '-' || key === '_') return act(() => a.size(-1))
      if (key === '0') return act(() => a.size(0))
      if (event.ctrlKey) {
        if (key === 'f') once(a.find)
        return
      }
      // A button that has focus is pressed with Space, as everywhere.
      if (key === ' ' && target?.closest('button, a, summary') && target.matches(':focus-visible')) return
      const step = (run: () => void): void => act(() => {
        if (event.repeat && event.timeStamp - stepped < STEP_AGAIN_MS) return
        stepped = event.timeStamp
        run()
      })
      const screen = (way: 1 | -1): void => step(() => a.screen(way))
      const side = (way: 1 | -1): void => step(() => (a.speaking ? a.sentence(way) : a.screen(way)))
      if (key === 'arrowdown' || key === 'arrowup') return act(() => a.run(key === 'arrowdown' ? 1 : -1, event.repeat))
      if (key === ' ' && !a.speaking) return screen(event.shiftKey ? -1 : 1)
      if (key === 'pagedown' || key === 'pageup') return screen(key === 'pagedown' ? 1 : -1)
      if (key === 'arrowleft' || key === 'arrowright') return side((key === 'arrowleft') === a.rtl ? 1 : -1)
      switch (key) {
        case ' ': return once(a.pauseVoice)
        case 'home': return once(() => a.toEdge('start'))
        case 'end': return once(() => a.toEdge('end'))
        case 'n': return once(() => a.chapter(1))
        case 'p': return once(() => a.chapter(-1))
        case 'c': return once(a.contents)
        case 'backspace': return once(a.wayBack)
        case '/': case 'f3': return once(a.find)
        case 'r': return once(a.toggleVoice)
        case 't': return once(a.toggleTranslation)
        case 'b': return once(a.toggleBookmark)
        case 'f': return once(a.toggleFullscreen)
        case '?': return once(a.openHelp)
        case 'escape': return once(a.escape)
      }
    }
    const rest = (): void => latest.current.rest()
    const onKeyUp = (event: KeyboardEvent): void => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') rest() }
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey || document.querySelector('dialog[open]')) return
      turned = Math.sign(turned) === Math.sign(event.deltaY) ? turned + event.deltaY : event.deltaY
      if (Math.abs(turned) < NOTCH) return
      latest.current.size(turned < 0 ? 1 : -1)
      turned = 0
    }
    document.addEventListener('keydown', listener)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('wheel', onWheel, { passive: true })
    // Another window took the keyboard: it will not tell when the key is let go of.
    window.addEventListener('blur', rest)
    return () => {
      document.removeEventListener('keydown', listener)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('wheel', onWheel)
      window.removeEventListener('blur', rest)
    }
  }, [])
}

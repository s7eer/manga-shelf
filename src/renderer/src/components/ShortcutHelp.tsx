import { useEffect, useRef } from 'react'

interface Shortcut {
  keys: string[]
  label: string
}

export interface Group {
  title: string
  items: Shortcut[]
}

/** Every keyboard shortcut handled by the reader, in reading order. */
function shortcutGroups(rtl: boolean, bookmarks: boolean, downwards: boolean): Group[] {
  const [on, back] = rtl ? ['←', '→'] : ['→', '←']
  const pages: Shortcut[] = downwards ? [
    { keys: ['↓', '↑'], label: 'Scroll while held' },
    { keys: ['Space'], label: 'Down, almost a whole window' },
    { keys: ['Shift', 'Space'], label: 'Up, almost a whole window' },
    { keys: ['PageDown', 'PageUp'], label: 'The same' },
    { keys: [on, back], label: 'The same' },
    { keys: ['Home'], label: 'Start of the chapter' },
    { keys: ['End'], label: 'End of the chapter' }
  ] : [
    { keys: [on], label: 'Next page' },
    { keys: [back], label: 'Previous page' },
    { keys: ['Space'], label: 'Rest of the page, then the next' },
    { keys: ['Shift', 'Space'], label: 'Back the same way' },
    { keys: ['PageDown', 'PageUp'], label: 'The same' },
    { keys: ['↓', '↑'], label: 'Scroll a page taller than the window' },
    { keys: ['Home'], label: 'First page' },
    { keys: ['End'], label: 'Last page' }
  ]
  return [
    {
      title: 'Reading',
      items: [
        ...pages,
        { keys: ['N', 'P'], label: 'Next / previous chapter' },
        { keys: ['C'], label: 'List of chapters' }
      ]
    },
    {
      title: 'View and tools',
      items: [
        { keys: ['+', '−'], label: 'Zoom in / out' },
        { keys: ['0'], label: 'Reset zoom' },
        { keys: ['F'], label: 'Fullscreen on / off' },
        ...(bookmarks ? [{ keys: ['B'], label: 'Bookmark this page' }] : []),
        { keys: ['E'], label: 'Enhance on / off (AI sharpening)' },
        { keys: ['T'], label: 'Translate, or show the original' },
        { keys: ['Esc'], label: 'Exit fullscreen, or leave the reader' },
        { keys: ['?'], label: 'Show this list' }
      ]
    }
  ]
}

interface Props {
  open: boolean
  rtl: boolean
  /** List the bookmark key (the web reader has no bookmarks). Default true. */
  bookmarks?: boolean
  /** The keys of another reader (novels), in place of those for pages, and what is said under them. */
  groups?: Group[]
  footnote?: string
  /** The chapter is read downwards: the keys scroll instead of turning pages. */
  downwards?: boolean
  onClose(): void
  /** Where focus goes when the dialog closes (the toolbar button, or the element used to open it). */
  returnFocus(): void
}

/** Accessible keyboard-shortcut sheet for the reader. */
export function ShortcutHelp({ open, rtl, bookmarks = true, downwards = false, groups, footnote, onClose, returnFocus }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const closed = () => {
    onClose()
    returnFocus()
  }

  return (
    <dialog
      ref={ref}
      id="reader-help"
      className="app-dialog shortcut-dialog"
      aria-labelledby="reader-help-title"
      aria-describedby="reader-help-note"
      onClose={(event) => { if (event.target === event.currentTarget) closed() }}
    >
      <div className="dialog-head">
        <h2 id="reader-help-title">Keyboard shortcuts</h2>
        <button type="button" className="icon-button" aria-label="Close keyboard shortcuts" onClick={() => ref.current?.close()}>&#215;</button>
      </div>
      <p className="dialog-note" id="reader-help-note">Reader keys at a glance. Shortcuts are ignored while a text field has focus.</p>
      <div className="shortcut-groups">
        {(groups ?? shortcutGroups(rtl, bookmarks, downwards)).map((group) => (
          <section className="shortcut-group" key={group.title} aria-labelledby={`reader-help-${group.title.replace(/\s+/g, '-').toLowerCase()}`}>
            <h3 className="shortcut-heading" id={`reader-help-${group.title.replace(/\s+/g, '-').toLowerCase()}`}>{group.title}</h3>
            <dl className="shortcut-list">
              {group.items.map((item) => (
                <div className="shortcut-row" key={`${group.title}-${item.label}-${item.keys.join('+')}`}>
                  <dt>{item.keys.map((key) => <kbd key={key}>{key}</kbd>)}</dt>
                  <dd>{item.label}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="shortcut-footnote">{footnote ?? `Zoom keys work with or without Ctrl. The mouse: the wheel ${downwards ? 'scrolls' : 'turns pages'}, Ctrl with the wheel zooms, a right click on a page opens its menu, and the back button leaves the reader.`}</p>
    </dialog>
  )
}

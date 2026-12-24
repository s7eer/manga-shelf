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
function shortcutGroups(rtl: boolean, bookmarks: boolean): Group[] {
  return [
    {
      title: 'Reading',
      items: [
        { keys: [rtl ? '←' : '→'], label: 'Next page' },
        { keys: [rtl ? '→' : '←'], label: 'Previous page' },
        { keys: ['PageDown'], label: 'Next page' },
        { keys: ['PageUp'], label: 'Previous page' },
        { keys: ['Space'], label: 'Next page' },
        { keys: ['Shift', 'Space'], label: 'Previous page' },
        { keys: ['Home'], label: 'First page' },
        { keys: ['End'], label: 'Last page' }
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
  /** The keys of another reader (novels), in place of those for pages. */
  groups?: Group[]
  onClose(): void
  /** Where focus goes when the dialog closes (the toolbar button, or the element used to open it). */
  returnFocus(): void
}

/** Accessible keyboard-shortcut sheet for the reader. */
export function ShortcutHelp({ open, rtl, bookmarks = true, groups, onClose, returnFocus }: Props) {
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
        {(groups ?? shortcutGroups(rtl, bookmarks)).map((group) => (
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
      <p className="shortcut-footnote">Zoom keys work with or without Ctrl.</p>
    </dialog>
  )
}

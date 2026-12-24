import { useEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react'
import { Icon } from '../components/icons'
import { SeriesTitle } from '../components/common'
import { keyName } from '../reader/key-name'
import { ChapterSections } from './ChapterSections'

type Lists = Omit<ComponentProps<typeof ChapterSections>, 'query'>

interface Props extends Lists {
  open: boolean
  title: string
  onClose(): void
}

/** The contents of the novel, from the side, over the text: it opens at the chapter that is being read. */
export function NovelContents({ open, title, onClose, onOpen, ...lists }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      setQuery('')
      dialog.showModal()
      dialog.querySelector('input')?.focus()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])
  useEffect(() => {
    if (open) ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
  }, [open])
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const typing = event.target instanceof HTMLInputElement
    if (keyName(event).toLowerCase() === 'c' && !typing && !event.ctrlKey) { event.preventDefault(); ref.current?.close(); return }
    const rows = [...(ref.current?.querySelectorAll<HTMLElement>('.chapter-button, .novel-section > summary') ?? [])]
    // Enter in the field opens the first chapter that was found.
    if (event.key === 'Enter' && typing && query.trim()) { event.preventDefault(); rows[0]?.click(); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const at = rows.indexOf(document.activeElement as HTMLElement)
    // From the field the first step goes to the chapter being read, which is in view.
    const here = rows.findIndex((row) => row.hasAttribute('aria-current'))
    rows[at < 0 ? Math.max(0, here) : Math.min(rows.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }
  const count = lists.chapters.length
  const words = useMemo(() => `${count} ${count === 1 ? 'chapter' : 'chapters'}`, [count])
  return (
    <dialog ref={ref} className="novel-drawer" id="novel-contents-dialog" aria-labelledby="novel-contents-title"
      onClose={(event) => { if (event.target === event.currentTarget) onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) ref.current?.close() }}>
      {open && (
        <div className="novel-drawer-inner series-page" onKeyDown={onKeyDown}>
          <div className="dialog-head">
            <h2 id="novel-contents-title"><SeriesTitle title={title} /></h2>
            <button type="button" className="icon-button" aria-label="Close the contents" onClick={() => ref.current?.close()}>&#215;</button>
          </div>
          <label className="field">
            <Icon name="find" size={18} />
            <input type="search" dir="auto" value={query} placeholder={`Find in ${words}`} aria-label="Find a chapter" data-testid="contents-search" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="novel-drawer-list">
            <ChapterSections {...lists} query={query} onOpen={(key) => { ref.current?.close(); onOpen(key) }} />
          </div>
        </div>
      )}
    </dialog>
  )
}

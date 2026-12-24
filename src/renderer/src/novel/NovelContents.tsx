import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Icon } from '../components/icons'
import { SeriesTitle } from '../components/common'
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
  const count = lists.chapters.length
  const words = useMemo(() => `${count} ${count === 1 ? 'chapter' : 'chapters'}`, [count])
  return (
    <dialog ref={ref} className="novel-drawer" id="novel-contents-dialog" aria-labelledby="novel-contents-title"
      onClose={(event) => { if (event.target === event.currentTarget) onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) ref.current?.close() }}>
      {open && (
        <div className="novel-drawer-inner series-page">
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

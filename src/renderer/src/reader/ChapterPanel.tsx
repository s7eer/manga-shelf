import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AnimeLine } from '../anime/AnimeFlag'
import type { AnimeMarks } from '../anime/anime-marks'
import { useFromTheStart } from '../anime/useAnimeMarks'
import { keyName } from './key-name'
import { PlaceLeft } from './WayBackButton'

export interface PanelChapter {
  id: string
  label: string
  /** The site's own name for it, or how far it was read. */
  detail?: string
  read: boolean
  /** The volume it stands in, written above the first of each. */
  group?: string
}

interface Props {
  /** In reading order. */
  chapters: PanelChapter[]
  current: string
  previous: string | null
  next: string | null
  /** Where reading stopped, in a chapter that is not the open one: it opens there. */
  left: { id: string; words: string } | null
  /** Where the anime of the work stops. */
  anime?: AnimeMarks
  onOpen(id: string): void
  onClose(): void
}

/** So many chapters are found faster by typing than by scrolling. */
const MANY = 30

const Row = memo(function Row({ chapter, here, left, onOpen }: { chapter: PanelChapter; here: boolean; left: string | null; onOpen(id: string): void }) {
  return (
    <li>
      <button type="button" className="panel-chapter" data-chapter-id={chapter.id} aria-current={here || undefined} onClick={() => onOpen(chapter.id)}>
        {/* The name has a box of its own: an Arabic one keeps to its side of the row, and is cut at its own end. */}
        <span><span dir="auto">{chapter.label}</span>{chapter.detail && <>{' '}<small dir="auto">{chapter.detail}</small></>}</span>
        {left && <PlaceLeft inside={left} />}
        {chapter.read && <b className="chapter-check"><span aria-hidden="true">&#10003;</span><span className="sr-only">read</span></b>}
      </button>
    </li>
  )
})

/** The chapters of the open work, inside the reader: the one before, the one after, and all of them. */
export function ChapterPanel({ chapters, current, previous, next, left, anime, onOpen, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [wanted, setWanted] = useState('')
  const early = useFromTheStart(anime?.size ? anime : null)
  const changed = useRef(false)
  const lines = changed.current ? anime : early
  const open = useRef(onOpen)
  open.current = onOpen
  const pick = useRef((id: string) => open.current(id)).current

  useEffect(() => {
    const here = panel.current?.querySelector<HTMLElement>('[aria-current]')
    here?.scrollIntoView({ block: 'center' })
    ;(here ?? panel.current)?.focus({ preventScroll: true })
  }, [])

  const shown = useMemo(() => {
    const words = wanted.trim().toLowerCase()
    return words ? chapters.filter(({ label, detail }) => `${label} ${detail ?? ''}`.toLowerCase().includes(words)) : chapters
  }, [chapters, wanted])
  const labelOf = (id: string | null) => chapters.find((chapter) => chapter.id === id)?.label

  const onKeyDown = (event: KeyboardEvent) => {
    // The reader's own keys rest while the list is open.
    event.stopPropagation()
    if (event.key === 'Escape' || (keyName(event).toLowerCase() === 'c' && !(event.target instanceof HTMLInputElement))) { event.preventDefault(); onClose(); return }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement && shown.length) { event.preventDefault(); onOpen(shown[0].id); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const rows = [...(panel.current?.querySelectorAll<HTMLElement>('.panel-chapter') ?? [])]
    const index = rows.indexOf(document.activeElement as HTMLElement)
    rows[Math.min(rows.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }

  return (
    <div ref={panel} className="chapter-panel" id="reader-chapter-list" role="dialog" aria-label="Chapters" tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="seg" role="group" aria-label="Chapter">
        <button type="button" id="previous-chapter" disabled={!previous} title={previous ? 'Previous chapter (P)' : 'This is the first chapter'} onClick={() => previous && onOpen(previous)}>
          <small>Previous</small>{labelOf(previous) ?? 'First chapter'}
        </button>
        <button type="button" id="next-chapter" disabled={!next} title={next ? 'Next chapter (N)' : 'This is the last chapter'} onClick={() => next && onOpen(next)}>
          <small>Next</small>{labelOf(next) ?? 'Last chapter'}
        </button>
      </div>
      {chapters.length > MANY && (
        <div className="field"><input type="search" aria-label="Find a chapter" placeholder="Find a chapter" value={wanted} onChange={(event) => { changed.current = !!anime?.size; setWanted(event.target.value) }} /></div>
      )}
      <ol>
        {shown.map((chapter, index) => [
          chapter.group && chapter.group !== shown[index - 1]?.group && <li key={`${chapter.group}-${chapter.id}`} className="panel-group">{chapter.group}</li>,
          <Row key={chapter.id} chapter={chapter} here={chapter.id === current} left={left?.id === chapter.id && left.id !== current ? left.words : null} onOpen={pick} />,
          lines?.has(chapter.id) && <AnimeLine key={`anime ${chapter.id}`} mark={lines.get(chapter.id)!} />
        ])}
      </ol>
      {!shown.length && <p>No chapter is called that.</p>}
    </div>
  )
}

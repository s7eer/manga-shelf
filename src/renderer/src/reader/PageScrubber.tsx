import { useEffect, useMemo, useRef, useState } from 'react'
import '../styles/features-b.css'
import { giveKeysBack } from './slider-keys'

export interface PageScrubberProps {
  pageCount: number
  currentPage: number
  rtl: boolean
  bookmarkedPages: number[]
  onSeek(page: number): void
}

/** Clamp to 1..pageCount, tolerating NaN/Infinity and non-integer input. */
function clampPage(value: number, pageCount: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(pageCount, Math.max(1, Math.round(value)))
}

interface Tick {
  page: number
  percent: number
}

/**
 * Page slider for the reader. The input is uncontrolled: native `input`
 * listeners only move the draft label, and only the native `change` event
 * (fires on release, or on arrow/Home/End keys) commits through `onSeek`.
 */
export function PageScrubber(props: PageScrubberProps) {
  const { pageCount, currentPage, rtl, bookmarkedPages, onSeek } = props
  const max = Number.isFinite(pageCount) ? Math.max(1, Math.floor(pageCount)) : 1
  const [draft, setDraft] = useState(() => clampPage(currentPage, max))
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const draggingRef = useRef(false)
  const onSeekRef = useRef(onSeek)

  // Keep the latest callback without re-binding the native listeners mid-drag.
  useEffect(() => {
    onSeekRef.current = onSeek
  })

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const read = (): number => clampPage(input.valueAsNumber, max)
    const onInput = () => {
      draggingRef.current = true
      setDragging(true)
      setDraft(read())
    }
    const onChange = () => {
      const next = read()
      draggingRef.current = false
      setDragging(false)
      setDraft(next)
      input.value = String(next)
      onSeekRef.current(next)
    }
    const endDrag = () => {
      if (!draggingRef.current) return
      draggingRef.current = false
      setDragging(false)
    }
    input.addEventListener('input', onInput)
    input.addEventListener('change', onChange)
    input.addEventListener('pointerup', endDrag)
    input.addEventListener('pointercancel', endDrag)
    const keep = giveKeysBack(input)
    return () => {
      keep()
      input.removeEventListener('input', onInput)
      input.removeEventListener('change', onChange)
      input.removeEventListener('pointerup', endDrag)
      input.removeEventListener('pointercancel', endDrag)
    }
  }, [max])

  // External moves (chapter turn, Home/End) update the DOM value unless the user is dragging.
  useEffect(() => {
    if (draggingRef.current) return
    const next = clampPage(currentPage, max)
    setDraft(next)
    if (inputRef.current) inputRef.current.value = String(next)
  }, [currentPage, max])

  const ticks = useMemo<Tick[]>(() => {
    const seen = new Set<number>()
    const result: Tick[] = []
    for (const value of bookmarkedPages) {
      if (!Number.isFinite(value)) continue
      const page = Math.round(value)
      if (page < 1 || page > max || seen.has(page)) continue
      seen.add(page)
      result.push({ page, percent: max > 1 ? ((page - 1) / (max - 1)) * 100 : 0 })
    }
    return result
  }, [bookmarkedPages, max])

  const dir = rtl ? 'rtl' : 'ltr'

  return (
    <div className={`page-scrubber${dragging ? ' is-dragging' : ''}`} dir={dir}>
      <span className="page-scrubber-label" aria-hidden={!dragging}>{`Page ${draft}`}</span>
      <div className="page-scrubber-track">
        <input
          ref={inputRef}
          className="page-scrubber-input"
          type="range"
          min={1}
          max={max}
          step={1}
          defaultValue={clampPage(currentPage, max)}
          disabled={max < 2}
          dir={dir}
          aria-label="Jump to page"
          aria-valuetext={`Page ${draft} of ${max}`}
        />
        {ticks.length > 0 && (
          <div className="page-scrubber-ticks" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick.page}
                className="page-scrubber-tick"
                style={{ insetInlineStart: `${tick.percent}%` }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

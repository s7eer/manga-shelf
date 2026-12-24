import { memo, type ReactNode } from 'react'
import type { StripSlot } from './ChapterStrip'
import type { StripPage } from './strip-math'

interface Props {
  slot: StripSlot
  /** The chapter's name, in the line above it and for a screen reader. */
  label: string
  /** Why it did not open. */
  error: string | null
  onRetry(): void
  /** What a page shows while it is near the window. */
  children(page: number, box: StripPage): ReactNode
}

/** An empty box: most pages of a long chapter, most of the time. */
const Far = memo(function Far({ page, top, width, height }: { page: number } & StripPage) {
  return <div data-page={page} className="page-button vpage" style={{ top, width, height }} role="img" aria-label={`Page ${page}`} />
})

/** One chapter in the strip: the line with its name, and its pages where the strip has laid them. */
export function StripChapterFrame({ slot, label, error, onRetry, children }: Props) {
  const { box, head, near } = slot
  return (
    <section className="strip-chapter" data-chapter={slot.id} aria-label={label}>
      {head > 0 && <h2 className="strip-name" style={{ top: box.top, height: head }}><span>{label}</span></h2>}
      {!box.pages.length && (
        <div className="strip-waiting" style={{ top: box.top + head, height: box.bottom - box.top - head }} role={error ? 'alert' : 'status'}>
          <p>{error ? `${label} did not open. ${error}` : `Opening ${label}…`}</p>
          {error && <button type="button" className="reader-control small" onClick={onRetry}>Try again</button>}
        </div>
      )}
      {box.pages.map((at, index) => {
        const page = index + 1
        if (at.top > near.bottom || at.top + at.height < near.top) return <Far key={page} page={page} {...at} />
        return (
          <div key={page} data-page={page} className="page-button vpage" style={{ top: at.top, width: at.width, height: at.height }} role="img" aria-label={`Page ${page}`}>
            {children(page, at)}
          </div>
        )
      })}
    </section>
  )
}

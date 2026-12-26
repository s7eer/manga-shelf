import { memo, useEffect, type ReactNode } from 'react'
import { AnimeLine, PageFlag } from '../anime/AnimeFlag'
import { flagOver, pageOfMark, type StripAnime } from '../anime/anime-marks'
import type { StripSlot } from './ChapterStrip'
import { boxStyle } from './layout'
import type { StripPage } from './strip-math'

interface Props {
  slot: StripSlot
  /** The chapter's name, in the line above it and for a screen reader. */
  label: string
  /** Why it did not open. */
  error: string | null
  onRetry(): void
  /** What the button for that says. */
  tryAgain?: string
  /** Where else one that did not open can be read. */
  elsewhere?: ReactNode
  /** Where the anime of the work stops: over this chapter, or over one of its pages. */
  anime?: StripAnime
  rtl?: boolean
  /** What a page shows while it is near the window. */
  children(page: number, box: StripPage): ReactNode
}

/** An empty box: most pages of a long chapter, most of the time. */
const Far = memo(function Far({ page, top, width, height }: { page: number } & StripPage) {
  return <div data-page={page} className="page-button vpage" style={{ top, width, height }} role="img" aria-label={`Page ${page}`} />
})

/** One chapter in the strip: the line with its name, and its pages where the strip has laid them. */
export function StripChapterFrame({ slot, label, error, onRetry, tryAgain = 'Try again', elsewhere, anime, rtl = true, children }: Props) {
  const { id, box, head, near, fail } = slot
  const failed = !!error
  useEffect(() => {
    fail(id, failed)
    return () => fail(id, false)
  }, [id, failed, fail])
  const flagged = anime?.over && pageOfMark(anime.over, box.pages.length, new Set(box.pages.flatMap(({ width, height }, index) => (width > height ? [index + 1] : []))))
  return (
    <section className="strip-chapter" data-chapter={id} aria-label={label}>
      {head > 0 && anime?.above && <div className="strip-anime" style={{ top: box.top }}><AnimeLine mark={anime.above} row="div" /></div>}
      {head > 0 && <h2 className="strip-name" style={{ top: box.top, height: head }}><span>{label}</span></h2>}
      {!box.pages.length && (
        <div className="strip-waiting" style={{ top: box.top + head, height: box.bottom - box.top - head }} role={error ? 'alert' : 'status'}>
          <p>{error ? `${label} did not open. ${error}` : `Opening ${label}…`}</p>
          {error && <button type="button" className="reader-control small" onClick={onRetry}>{tryAgain}</button>}
          {error && elsewhere}
        </div>
      )}
      {box.pages.map((at, index) => {
        const page = index + 1
        const { top, width, height, hangs, own } = at
        if (top > near.bottom || top + height < near.top) return <Far key={page} page={page} top={top} width={width} height={height} />
        // The picture and what lies over it are on a sheet that has the picture's own height, also while the box may not have it yet.
        return (
          <div key={page} data-page={page} className="page-button vpage" style={{ top, ...boxStyle({ width, height }) }} role="img" aria-label={`Page ${page}`}>
            <div className="vpage-sheet" data-hangs={own ? undefined : hangs} style={own ? { top: 'auto', height: own } : undefined}>
              {children(page, own ? { ...at, top: top + height - own, height: own } : at)}
            </div>
            {page === flagged && <PageFlag mark={anime!.over!} at={flagOver({ boxes: [{ page, width }], height }, page, height, rtl)!} />}
          </div>
        )
      })}
    </section>
  )
}

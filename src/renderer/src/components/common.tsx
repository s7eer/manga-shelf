import { forwardRef, useRef, type CSSProperties, type ReactNode } from 'react'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { useThumbnail } from '../pdf/thumbnails'

export const pad = (n: number): string => String(n).padStart(2, '0')
export const plural = (count: number, singular: string): string => `${count} ${singular}${count === 1 ? '' : 's'}`

/** Series title with the part after the last colon in the accent colour ("Tokyo Ghoul" + ":re"). */
export function SeriesTitle({ title }: { title: string }) {
  const index = title.lastIndexOf(':')
  if (index > 0 && index < title.length - 1) {
    return (
      <>
        {title.slice(0, index)}
        <span className="accent">{title.slice(index)}</span>
      </>
    )
  }
  return <>{title}</>
}

export const cssVars = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties

interface CoverProps {
  series: Series
  volume: Volume
  kind: 'card' | 'detail'
  /** Generate the thumbnail only once the cover is on screen. */
  lazy?: boolean
}

export const Cover = forwardRef<HTMLElement, CoverProps>(function Cover({ series, volume, kind, lazy = true }, outer) {
  const inner = useRef<HTMLElement | null>(null)
  const url = useThumbnail(series, volume.chapters[0], lazy ? inner : undefined)
  const setRef = (element: HTMLElement | null) => {
    inner.current = element
    if (typeof outer === 'function') outer(element)
    else if (outer) outer.current = element
  }
  const content: ReactNode = (
    <>
      {url && <img className="cover-art" src={url} alt="" draggable={false} />}
      <span className="cover-index">Vol. {pad(volume.number)}</span>
      <span className="cover-name"><SeriesTitle title={series.title} /></span>
    </>
  )
  if (kind === 'detail') {
    return <figure ref={setRef} className="cover detail-cover">{content}</figure>
  }
  return <span ref={setRef} className="cover" aria-hidden="true">{content}</span>
})

export function BooksIcon() {
  return <span className="books-icon" aria-hidden="true" />
}

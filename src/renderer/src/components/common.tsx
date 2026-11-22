import { forwardRef, useRef, type CSSProperties, type ReactNode } from 'react'
import type { Series } from '../../../shared/types'
import type { Volume } from '../../../shared/volumes'
import { useVolumeCover } from '../pdf/thumbnails'

export const pad = (n: number): string => String(n).padStart(2, '0')
export const plural = (count: number, singular: string): string => `${count} ${singular}${count === 1 ? '' : 's'}`

const RTL_SCRIPT = /[֐-ࣿיִ-﷿ﹰ-﻿]/

/** Series title with the part after the last colon in the accent colour ("Tokyo Ghoul" + ":re"). */
export function SeriesTitle({ title }: { title: string }) {
  // Arabic/Hebrew/Persian titles: letter-spacing and uppercase styles break the joined
  // letters, so render them as right-to-left text without tracking.
  if (RTL_SCRIPT.test(title)) return <span className="script-rtl" dir="rtl">{title}</span>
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
  const url = useVolumeCover(series, volume, lazy ? inner : undefined)
  const setRef = (element: HTMLElement | null) => {
    inner.current = element
    if (typeof outer === 'function') outer(element)
    else if (outer) outer.current = element
  }
  // An official cover already prints the title and number, so the detail view shows it bare,
  // like the physical book.
  const official = kind === 'detail' && !!url && !!series.customCovers?.[String(volume.number)]
  const content: ReactNode = (
    <>
      {url && <img className="cover-art" src={url} alt="" draggable={false} />}
      {!official && <span className="cover-index">Vol. {pad(volume.number)}</span>}
      {!official && <span className="cover-name"><SeriesTitle title={series.title} /></span>}
    </>
  )
  if (kind === 'detail') {
    return <figure ref={setRef} className={`cover detail-cover${official ? ' is-official' : ''}`}>{content}</figure>
  }
  return <span ref={setRef} className="cover" aria-hidden="true">{content}</span>
})

export function BooksIcon() {
  return <span className="books-icon" aria-hidden="true" />
}

import type { CSSProperties } from 'react'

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

export function BooksIcon() {
  return <span className="books-icon" aria-hidden="true" />
}

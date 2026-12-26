import { Fragment, type CSSProperties } from 'react'

export const pad = (n: number): string => String(n).padStart(2, '0')
/** A work is called after its folder at first, and Windows lets that have 255 letters. A field that allows fewer refuses to save what stands in it. */
export const MOST_LETTERS = 255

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

/** A folder on the disk. Each name in it is set apart: two Arabic ones side by side would change places. A long one breaks behind a name. */
export const FolderPath = ({ path }: { path: string }) => (
  <>{path.split(/([\\/]+)/).map((part, index) => (index % 2 ? <Fragment key={index}>{part}<wbr /></Fragment> : <bdi key={index}>{part}</bdi>))}</>
)

export const cssVars = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties

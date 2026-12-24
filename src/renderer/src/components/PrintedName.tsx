import { useMemo } from 'react'
import { printedName } from '../home/day-page'
import '../home/letters'
import { cssVars, SeriesTitle } from './common'

/** The name of a book that has no picture, printed on its cover: all of it, in letters that grow with the cover. */
export function PrintedName({ title }: { title: string }) {
  const { size, lines } = useMemo(() => printedName(title), [title])
  return (
    <span className="work-blank is-printed" dir="auto" style={cssVars({ '--printed': size.toFixed(4) })}>
      {lines.map((line, at) => <span key={at}>{lines.length === 1 ? <SeriesTitle title={line} /> : line}</span>)}
    </span>
  )
}

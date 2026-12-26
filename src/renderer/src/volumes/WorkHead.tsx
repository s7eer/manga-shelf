/**
 * The head of the page of a work in the library: its name as large as the window allows, and with it what it is about, by whom it is, and
 * what can be done. That stands beside the name where one line of it fits half the page, else under it.
 */
import { useMemo, type ReactNode } from 'react'
import { cssVars } from '../components/common'
import { clamp } from '../home/day-page'
import { headOf, isRtlName } from '../site-work/name-lines'
import { measureName, useLetters } from '../site-work/name-measure'
import type { Room } from '../strips/strip-rows'

/** What stands beside a short name needs so much of the width: the space before it, and in one row the white button, the bell, "Download" and the dots. */
const PLATES = 610

/** The page ends so far before the edge of the window: --out in series.css. */
export const outOf = (window: number): number => clamp(20, window * 0.03, 44)

interface Props {
  title: string
  room: Room
  /** A picture at the end of the line, as high as the words beside it. */
  cover?: ReactNode
  /** That picture is at least so high, px: no shelf stands under it. */
  tall?: number
  /** What it is about, by whom, and what can be done. */
  children: ReactNode
}

export function WorkHead({ title, room, cover, tall, children }: Props) {
  const lettered = useLetters(title), rtl = isRtlName(title)
  const set = useMemo(() => headOf(title, { wide: room.wide - outOf(window.innerWidth), window: window.innerWidth, high: room.high, beside: PLATES, tall }, !!cover, measureName),
    [title, room.wide, room.high, tall, !cover, lettered]) // eslint-disable-line react-hooks/exhaustive-deps
  const cut = set.lines[set.lines.length - 1].endsWith('…') && !title.endsWith('…'), isWhole = set.lines.join(' ') === title
  return (
    <header className={`work-head${set.shape === 'beside' ? '' : ' is-wide'}${cover ? ' has-cover' : ''}`} style={cssVars({ '--cover': `${set.cover}px` })}>
      <h1 className={`work-title${rtl ? ' is-arabic' : ''}`} id="shelf-title" dir={rtl ? 'rtl' : 'ltr'} title={cut ? title : undefined} aria-label={isWhole ? undefined : title} style={{ fontSize: `${set.size.toFixed(1)}px` }}>
        {set.lines.map((line, at) => <span key={at}>{line}{at < set.lines.length - 1 ? ' ' : ''}</span>)}
      </h1>
      <div className="work-side">{children}</div>
      {cover}
    </header>
  )
}

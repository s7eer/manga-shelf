/** The wall: all works of the sites, by days or by how much they are read. It goes on by itself while somebody scrolls. */
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FeedWork } from '../../../shared/feed'
import { LeanStrip } from '../strips/LeanStrip'
import { boneRows, perRow, wallRows, type Room, type Slot, type StripWork, type WallGroup, type WallRow } from '../strips/strip-rows'
import { wallStrip, type StripFacts } from './strip-of'
import type { Wall as WallNow } from './useWall'
import { beganAt, plateOf, type Day } from './wall-days'

/** Rows that are there in the first frame. The others are drawn when they come near. */
const AT_ONCE = 2
/** After so many more rows the sites are asked for a further page, and at the end of the wall as often as this without anything new. */
const ROWS = 4, TRIES = 3, GAP_MS = 1000
/** So long the place of what was asked for by hand is kept. */
const PATIENCE_MS = 8000

interface Props {
  wall: WallNow
  facts: StripFacts
  room: Room
  /** More works can be asked for. */
  more: boolean
  /** The words of the red line; none where they are said above. */
  when: string | undefined
  said: boolean
  open: string | null
  /** The strip to come back to: its row is there at once. */
  focusKey: string | undefined
  /** The chapter the reader is in, of a work of theirs that stands on the wall. */
  atOf(work: FeedWork): string | null
  onOpen(work: StripWork, event: React.MouseEvent): void
  onMenu(work: StripWork, event: React.MouseEvent): void
  onRest(key: string): void
  /** Somebody has scrolled so far back (ms). */
  onFurther(until: number): void
}

/** Rows that say the same stay the same objects, so nothing of them is drawn anew when something comes. */
function useSameRows(rows: WallRow[]): WallRow[] {
  const kept = useRef(new Map<string, { said: string; row: WallRow }>())
  return useMemo(() => {
    const next = new Map(rows.map((row) => { const said = JSON.stringify(row.slots), old = kept.current.get(row.key); return [row.key, old?.said === said ? old : { said, row }] as const }))
    kept.current = next
    return [...next.values()].map(({ row }) => row)
  }, [rows])
}

export const Wall = memo(function Wall({ wall, facts, room, more: hasMore, when, said, open, focusKey, atOf, onOpen, onMenu, onRest, onFurther }: Props) {
  const { days, ready, waiting, stand, frame } = wall
  const [rests, setRests] = useState(stand.rests), [asks, setAsks] = useState(false), more = hasMore && !rests
  const bones = useMemo(() => boneRows(room, 3, { name: 'Today' }), [room]), tail = useMemo(() => boneRows(room, 1).map(({ slots }) => slots.map((slot) => ({ ...slot, weight: 1, over: undefined })))[0], [room])
  const strip = useCallback((work: FeedWork, { seen }: Pick<Day, 'seen'>): StripWork => wallStrip(work, facts, { seen, at: atOf(work) }), [facts, atOf])
  const laid = useMemo(() => wallRows(days.map((day, at): WallGroup => {
    // Works that are left over at the very end are as wide as those above them.
    if (at === days.length - 1 && !more && (day.apart || day.known.length > perRow(room))) stand.gaps.add(day.key)
    const fills = !at && waiting ? 'bone' : (!at && stand.free) || stand.gaps.has(day.key) ? 'gap' : undefined
    return {
      key: day.key, name: day.name, known: day.known.map((work) => strip(work, day)), rest: day.rest.map((work) => strip(work, day)), apart: day.apart, leads: day.leads ?? (!at && fills && !day.line ? true : undefined),
      ...(day.line ? { line: said ? {} : { words: 'You were here', when } } : {}), fills
    }
  }), room, { more }), [days, waiting, stand, strip, room, more, said, when])
  const rows = useSameRows(laid)
  useLayoutEffect(() => { if (waiting) stand.free = rows.flatMap(({ slots }) => slots).filter(({ kind }) => kind === 'bone').length }, [rows, waiting, stand])

  /* ---------- going on ---------- */
  const latest = useRef({ rows, more, onFurther, frame, days })
  latest.current = { rows, more, onFurther, frame, days }
  /** The deepest row that was drawn, by the key of its first strip, and where the sites were asked last. */
  const reached = useRef({ deep: -1, asked: 0, rows: 0, tries: 0, at: 0 })
  const goFurther = useCallback(() => {
    const { rows, more, onFurther, frame, days } = latest.current, here = reached.current, end = here.deep >= rows.length - 2
    if (!more || !frame || Date.now() - here.at < GAP_MS) return
    if (end && rows.length === here.rows) { if (here.tries >= TRIES) { stand.rests = true; return setRests(true) } here.tries++ } else if (!end && here.deep < here.asked + ROWS) return; else here.tries = 0
    Object.assign(here, { asked: here.deep, rows: rows.length, at: Date.now() })
    const last = rows[here.deep]?.slots.find((slot) => slot.kind === 'work')?.key, day = days.find(({ known, rest }) => known.some(({ id }) => id === last) || rest.some(({ id }) => id === last))
    onFurther(end || !day ? 0 : beganAt(day.key, frame))
  }, [stand])
  // By hand: one more page of every site, and its place until it is here.
  const askAgain = () => { setAsks(true); onFurther(0) }
  useEffect(() => { setAsks(false) }, [rows.length])
  useEffect(() => {
    if (!asks) return
    const timer = window.setTimeout(() => setAsks(false), PATIENCE_MS)
    return () => window.clearTimeout(timer)
  }, [asks])
  const onDrawn = useCallback((slots: readonly Slot[]) => {
    for (const { kind, key } of slots) if (kind === 'work' || kind === 'rest') stand.drawn.add(key)
    reached.current.deep = Math.max(reached.current.deep, latest.current.rows.findIndex((row) => row.slots === slots))
    window.setTimeout(goFurther)
  }, [stand, goFurther])
  // At the end, with nothing below yet: more is asked for as long as something comes.
  useEffect(() => {
    if (!more || !ready) return
    const timer = window.setInterval(goFurther, GAP_MS)
    return () => window.clearInterval(timer)
  }, [more, ready, goFurther])

  if (!ready) return <>{bones.map(({ key, slots }) => <LeanStrip key={key} slots={slots} room={room} onOpen={onOpen} />)}</>
  const plate = open ? days.find(({ key }) => plateOf(key) === open) : undefined
  return (
    <>
      {rows.map(({ key, slots }, at) => {
        const shown = plate && slots.some((slot) => slot.key === open) ? plate : null
        return (
          <Fragment key={key}>
            <LeanStrip slots={slots} room={room} later={at >= AT_ONCE && !slots.some((slot) => slot.key === focusKey)} openRest={open} onDrawn={onDrawn} onOpen={onOpen} onMenu={onMenu} onRest={onRest} />
            {shown && <FewKnown day={shown} here={slots} room={room} strip={strip} focusKey={focusKey} onOpen={onOpen} onMenu={onMenu} />}
          </Fragment>
        )
      })}
      {(more || asks) && tail && <LeanStrip slots={tail} room={room} later onOpen={onOpen} />}
      {hasMore && rests && !asks && <p className="sites-further"><button type="button" className="reader-control" data-testid="sites-further" onClick={askAgain}>Show more</button></p>}
    </>
  )
})

/** What few know of a day, opened under the row of its plate, lower than what many know. */
function FewKnown({ day, here, room, strip, focusKey, onOpen, onMenu }: { day: Day; here: readonly Slot[]; room: Room; strip(work: FeedWork, day: Day): StripWork } & Pick<Props, 'focusKey' | 'onOpen' | 'onMenu'>) {
  const rows = useMemo(() => {
    const above = new Set(here.map(({ key }) => key))
    return wallRows([{ key: `few ${day.key}`, known: day.rest.filter(({ id }) => !above.has(id)).map((work) => strip(work, day)), leads: false }], room, { size: 'few' })
  }, [day, here, room, strip])
  return <>{rows.map(({ key, slots }, at) => <LeanStrip key={key} slots={slots} room={room} size="few" later={at > 2 && !slots.some((slot) => slot.key === focusKey)} onOpen={onOpen} onMenu={onMenu} />)}</>
}

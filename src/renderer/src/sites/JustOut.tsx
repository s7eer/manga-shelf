/** What came out last, in one row: under a search that found nothing. */
import { useMemo, type MouseEvent } from 'react'
import type { FeedWork } from '../../../shared/feed'
import { LeanStrip } from '../strips/LeanStrip'
import { perRow, type Room, type Slot, type StripWork } from '../strips/strip-rows'
import { wallStrip, type StripFacts } from './strip-of'

/** The page may stand in the order of fame, where the last chapter can be years old. */
const RECENT_MS = 2 * 86_400_000

export function JustOut({ works, facts, room, onOpen }: { works: ReadonlyMap<string, FeedWork>; facts: StripFacts; room: Room; onOpen(work: StripWork, event: MouseEvent): void }) {
  const slots = useMemo(() => {
    const recent = [...works.values()].filter(({ known, time }) => known && time !== undefined && facts.now - time < RECENT_MS).sort((a, b) => b.time! - a.time!)
    return recent.slice(0, perRow(room)).map((work): Slot => ({ kind: 'work', key: work.id, work: wallStrip(work, facts, { when: true }) }))
  }, [works, facts, room])
  if (!slots.length) return null
  return (
    <section className="found-also" aria-labelledby="just-out-title" data-testid="just-out">
      <h3 id="just-out-title">Just out</h3>
      <LeanStrip slots={slots} room={room} even onOpen={onOpen} />
    </section>
  )
}

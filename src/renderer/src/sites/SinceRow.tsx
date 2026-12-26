/** The first row: what is new for the reader, the red line where they were, and what they are in the middle of. */
import { memo, useMemo } from 'react'
import { webImageSrc } from '../state/sources'
import { LeanStrip } from '../strips/LeanStrip'
import { wallRows, type Room, type Slot, type StripWork } from '../strips/strip-rows'
import { weightsOf } from './first-row'
import type { OwnWorks } from './own-works'
import { ownStrip, wallStrip, type StripFacts } from './strip-of'
import type { Wall } from './useWall'

/** The plate behind which more of the reader's own wait. */
export const OWN_PLATE = 'own rest'

interface Props {
  wall: Wall
  own: OwnWorks
  facts: StripFacts
  room: Room
  /** When the last visit ended, in words. */
  when: string | undefined
  open: string | null
  /** Pressed on its name it leads to its page, anywhere else it goes on. */
  onOpen(work: StripWork, event: React.MouseEvent): void
  onMenu(work: StripWork, event: React.MouseEvent): void
  onRest(key: string): void
}

/** Does the row have the red line? Something stands before it, and its words are said on a page once. */
export const hasLine = ({ fresh, going, quiet, places, best, ready }: Pick<Wall, 'fresh' | 'going' | 'quiet' | 'places' | 'best' | 'ready'>): boolean => going.length > 0 && !quiet && fresh.length + (ready ? best.length : places) > 0

export const SinceRow = memo(function SinceRow({ wall, own, facts, room, when, open, onOpen, onMenu, onRest }: Props) {
  const { fresh, more, going, art, quiet, places, best, ready, atOnce } = wall
  const slots = useMemo((): Slot[] => {
    const count = ready ? best.length : places, weights = weightsOf({ fresh: fresh.length, best: count, going: going.length }, quiet || !(fresh.length + count))
    const ownSlot = (url: string, weight: number): Slot[] => { const one = own.of(url); return one ? [{ kind: 'work', key: `own ${url}`, weight, work: ownStrip(one, facts, art.get(url) ?? null) }] : [] }
    const others = Array.from({ length: count }, (_, i): Slot => (ready ? { kind: 'work', key: best[i].id, weight: weights.best[i], work: wallStrip(best[i], facts, { when: true, at: own.at(best[i]) }) } : { kind: 'bone', key: `best ${i}`, weight: weights.best[i] }))
    const mine = going.flatMap((url, i) => ownSlot(url, weights.going[i]))
    return [
      ...fresh.flatMap((url, i) => ownSlot(url, weights.fresh[i])),
      ...(more.length ? [{ kind: 'rest' as const, key: OWN_PLATE, count: more.length, words: 'also new', covers: more.flatMap((url) => { const cover = own.of(url)?.thumbnail; return cover ? [webImageSrc(cover, 480)] : [] }) }] : []),
      ...(quiet ? [] : others), ...(mine.length && hasLine(wall) ? [{ kind: 'line' as const, key: 'you were here', words: 'You were here', when }] : []), ...mine, ...(quiet ? others : [])
    ]
  }, [fresh, more, going, art, quiet, places, best, ready, own, facts, when]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (open === OWN_PLATE ? wallRows([{ key: 'own more', known: more.flatMap((url) => { const one = own.of(url); return one ? [ownStrip(one, facts, null)] : [] }), leads: false }], room) : []), [open, more, own, facts, room])
  if (!slots.length) return null
  return (
    <div className="sites-first" data-testid="since-row">
      <LeanStrip slots={slots} room={room} size="tall" label="Yours" settled={atOnce || fresh.length > 0 || (quiet && going.length > 0)} brief={!fresh.length && !going.length} openRest={open} onOpen={onOpen} onMenu={onMenu} onRest={onRest} />
      {rows.map(({ key, slots: row }) => <LeanStrip key={key} slots={row} room={room} label="Also new" onOpen={onOpen} onMenu={onMenu} />)}
    </div>
  )
})

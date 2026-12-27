/**
 * A row of leaning strips: each is a work, with its picture in it, its number cut out under it, and what is said about it. The row
 * is laid out in strip-rows.ts and knows nothing of where the works come from.
 */
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type SyntheticEvent } from 'react'
import { cssVars } from '../components/common'
import { widthOf } from '../home/day-page'
import { scrollBehavior } from '../state/motion'
import { movesFor } from '../state/page-moves'
import { forWidth } from '../state/web-image'
import { CutNumber } from './CutNumber'
import { LINE, numberSize } from './cut-number'
import { cameWide, useFirstPicture } from './look-once'
import { watchPointing } from './pointed'
import { RedLine } from './RedLine'
import { moveAmongStrips } from './strip-keys'
import { opensOf, pictureInStrip } from './strip-picture'
import { rowPlan, type Room, type Slot, type StripSize, type StripWork } from './strip-rows'
import { useChapterNumber } from './useChapterNumber'
import { useNear } from './useNear'

/** Between a strip and its number: --s3 in styles/system.css. */
const UNDER = 12
/** The name of a leader in a first row: --t-head. */
const LEADER_NAME = 24
/** A number as most works have them. */
const USUAL = '888'
/** Slivers on the plate of what few know, and how wide the cover behind each of them is at most, px. */
const SLIVERS = 9, SLIVER = 200

interface Calls {
  onOpen(work: StripWork, event: MouseEvent<HTMLElement>): void
  /** The right mouse button, or the menu key. */
  onMenu?(work: StripWork, event: MouseEvent<HTMLElement>): void
  /** The plate of what few know was pressed: its slot. */
  onRest?(key: string): void
}
interface Props extends Calls {
  slots: readonly Slot[]
  room: Room
  size?: StripSize
  /** The key of the plate that is open. */
  openRest?: string | null
  /** What the row is, for whoever cannot see it. */
  label?: string
  /** Its strips are drawn once the row comes near the screen. Until then it only keeps their room. */
  later?: boolean
  /** They are drawn. */
  onDrawn?(slots: readonly Slot[]): void
  /** Its leader was known from the beginning, so the row is only as high as that name needs. */
  settled?: boolean
  /** One line stands under its names, not two: a first row is lower by as much. */
  brief?: boolean
  /** The picture of a work without a number goes on to where a number would end, so that all names of the row stand on one line. */
  even?: boolean
}

const px = (value: number): string => `${value.toFixed(2)}px`
const saysOf = ({ name, number, lines }: StripWork): string => [name, number && `chapter ${number}`, ...(lines ?? []).map(({ text }) => text)].filter(Boolean).join(', ')

const cameIn = ({ currentTarget }: SyntheticEvent<HTMLImageElement>): void => cameWide(currentTarget.src, currentTarget.naturalWidth)

interface StripProps {
  work: StripWork; wide: number; high: number; digits: number; leads: boolean
  /** Its picture may be the one that lies across. */
  large: boolean
  /** Others in its row have a number: the place of one is kept, so that all names stand in one line. */
  numbered: boolean
  near: boolean
  /** Another strip stands on that side, not the red line or the edge of the window: it can open over it. */
  opensLeft: boolean; opensRight: boolean
  /** How far its picture goes on where there is no number, px. */
  further: number
  calls: Calls
}
/** Pointed at, a strip says its whole name. One of five lines and more leaves no room for what stands under it. */
const longNames = (strip: HTMLElement): void => {
  const name = strip.querySelector('strong')!
  strip.classList.toggle('is-long-name', name.scrollHeight > parseFloat(getComputedStyle(name).lineHeight) * 4.5)
}

const Strip = memo(function Strip({ work, wide, high: row, digits, leads, large, numbered, near, opensLeft, opensRight, further, calls }: StripProps) {
  const ref = useRef<HTMLButtonElement>(null), { src, facts, gone } = useFirstPicture(near && large ? work.art ?? null : null, near ? work.cover : null, ref)
  const number = useChapterNumber(ref, work)
  // One that comes while the page scrolls stands there at once: a row of them that fade in would have the window drawn anew in every frame.
  const atOnce = useMemo(() => !!src && movesFor() > 0, [src])
  const size = number ? numberSize(number, wide, digits, leads) : 0, isLonger = !size && further > 0, high = isLonger ? row + further : row
  const { box, vars } = useMemo(() => {
    if (!facts) return { box: null, vars: undefined }
    const shape = { wide, high, below: size ? UNDER + size * LINE : 0 }, picture = pictureInStrip(facts, shape), { left, right } = opensOf(picture, shape)
    return {
      box: { ...picture, top: picture.top - high - UNDER },
      vars: cssVars({ '--px': px(picture.left), '--py': px(picture.top), '--bw': px(picture.wide), '--bh': px(picture.high), '--l': px(opensLeft ? left : 0), '--r': px(opensRight ? right : 0) })
    }
  }, [facts, wide, high, size, opensLeft, opensRight])
  const shown = src && box ? forWidth(src, box.wide * window.devicePixelRatio) : src
  return (
    <button
      ref={ref} type="button" className={`lean${leads ? ' is-wide' : ''}${work.seen ? ' is-seen' : ''}${work.away ? ' is-away' : ''}${box ? ' is-there' : ''}${isLonger ? ' is-longer' : ''}`} style={isLonger ? { ...vars, ...cssVars({ '--h': px(high) }) } : vars}
      data-focus-key={work.key} data-testid="lean-work" aria-label={saysOf({ ...work, number })} onClick={(event) => calls.onOpen(work, event)} onFocus={(event) => longNames(event.currentTarget)}
      onContextMenu={calls.onMenu && ((event) => { event.preventDefault(); calls.onMenu!(work, event) })}
    >
      <span className="lean-art">{src ? <img key={src} className={atOnce ? 'is-at-once' : undefined} src={shown!} alt="" draggable={false} decoding="async" onLoad={cameIn} /> : gone && <b className="lean-blank" dir="auto">{work.name.trim().charAt(0).toUpperCase()}</b>}</span>
      {(number || numbered) && <span className="lean-no">{number && <CutNumber text={number} size={size} src={work.seen || work.away ? null : src} shown={shown} box={box} />}</span>}
      <span className="lean-words">
        <strong dir="auto">{work.name}</strong>
        {work.lines?.map(({ text, mark }, at) => <small key={at} className={mark && `is-${mark}`}>{text}</small>)}
      </span>
    </button>
  )
})

/** What few know, behind one quiet plate: slivers of their covers, and how many they are. */
function Rest({ slot, digits, near, open, onRest }: { slot: Slot & { kind: 'rest' }; digits: number; near: boolean; open: boolean; onRest?(key: string): void }) {
  const words = slot.words ?? 'lesser known'
  return (
    <button type="button" className="lean is-rest" data-focus-key={slot.key} data-testid="lean-rest" aria-expanded={open} aria-label={`${slot.count} ${words}`} onClick={() => onRest?.(slot.key)}>
      <span className="lean-art">{slot.covers.slice(0, SLIVERS).map((src) => <i key={src}>{near && <img src={forWidth(src, SLIVER * window.devicePixelRatio)} alt="" draggable={false} decoding="async" onLoad={cameIn} />}</i>)}</span>
      <span className="lean-no"><CutNumber text={String(slot.count)} size={digits} src={null} /></span>
      <span className="lean-words"><strong>{words}</strong></span>
    </button>
  )
}
const Bone = () => <span className="lean is-bone" aria-hidden="true"><span className="lean-art bone" /><span className="lean-no"><i className="bone" /></span><span className="lean-words"><i className="bone" /><i className="bone" /></span></span>

export const LeanStrip = memo(function LeanStrip({ slots, room, size = 'low', openRest = null, label, later = false, onDrawn, settled = false, brief = false, even = false, onOpen, onMenu, onRest }: Props) {
  const box = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null)
  const near = useNear(box), drawn = near || !later
  const plan = useMemo(() => rowPlan(slots, room, size), [slots, room, size])
  // The strips stay as they are when only what a press does has changed.
  const latest = useRef({ onOpen, onMenu, onRest })
  latest.current = { onOpen, onMenu, onRest }
  const hasMenu = !!onMenu
  useLayoutEffect(() => { if (drawn) onDrawn?.(slots) }, [drawn, slots, onDrawn])
  useLayoutEffect(() => watchPointing(longNames), [])
  const calls = useMemo<Calls>(() => ({ onOpen: (work, event) => latest.current.onOpen(work, event), ...(hasMenu ? { onMenu: (work, event) => latest.current.onMenu?.(work, event) } : {}) }), [hasMenu])

  // A row that goes on past the edge of the window: which way there is more.
  const [ends, setEnds] = useState({ before: false, after: false })
  const look = useCallback(() => {
    // Only read where it is needed: asking for it makes the window lay out the page at once.
    const at = plan.long ? row.current?.scrollLeft ?? 0 : 0, before = at > 4, after = plan.long && at < plan.wide - room.wide - 4
    setEnds((was) => (was.before === before && was.after === after ? was : { before, after }))
  }, [plan.long, plan.wide, room.wide])
  useLayoutEffect(look, [look])
  const goOn = (way: 1 | -1) => row.current?.scrollBy({ left: way * room.wide * 0.7, behavior: scrollBehavior() })

  const isStrip = (at: number): boolean => !!plan.places[at] && plan.places[at].slot.kind !== 'line' && plan.places[at].slot.kind !== 'gap'
  // Numbers of one row share their foot and the words under them their first line, whichever of them leads.
  const leads = plan.places.some((place) => place.leads), tall = size === 'tall', numbered = plan.places.some(({ slot }) => slot.kind === 'rest' || (slot.kind === 'work' && !!(slot.work.number || slot.work.workUrl)))
  // One line of the leader's large name is no higher than two of the others.
  const isShort = tall && settled && plan.places.every(({ slot, wide, leads: first }) => !first || (slot.kind === 'work' && widthOf(slot.work.name) * LEADER_NAME < wide - 8))
  // Works that come into the places of bones find the room that was kept for them.
  const line = tall ? Math.max(...plan.places.map(({ slot, wide, leads: first }) => {
    if (slot.kind === 'work' && slot.work.number) return numberSize(slot.work.number, wide, plan.digits, first)
    if (slot.kind === 'line' || (settled && !(slot.kind === 'work' && slot.work.workUrl && !slot.work.number))) return 0
    return numberSize(USUAL, wide, plan.digits, first)
  })) : plan.digits
  return (
    <div ref={box} className={`lean-box is-${size}${leads ? ' has-leader' : ''}${isShort ? ' is-short' : ''}${brief ? ' is-brief' : ''}${plan.places[0]?.slot.over ? ' has-name' : ''}${plan.places.some(({ slot }) => slot.kind === 'line') ? ' has-line' : ''}`} style={cssVars({ '--h': `${plan.high}px`, '--no-h': px(line * LINE) })}>
      <div ref={row} className={`lean-row${plan.long ? ' is-long' : ''}`} role="group" aria-label={label} data-testid="lean-row" onKeyDown={moveAmongStrips} onScroll={plan.long ? look : undefined}>
        {drawn && plan.places.map(({ slot, wide, leads: first }, at) => (
          slot.kind === 'line' ? <RedLine key={slot.key} words={slot.words} when={slot.when} /> : (
            <div key={slot.key} className="lean-cell" style={{ width: px(wide) }}>
              {slot.over && <h3 className="lean-over" style={{ maxWidth: plan.places[at].room }}>{slot.over}</h3>}
              {slot.kind === 'bone' ? <Bone /> : slot.kind === 'rest' ? <Rest slot={slot} digits={plan.digits} near={near} open={openRest === slot.key} onRest={onRest} /> : slot.kind === 'work' && (
                <Strip work={slot.work} wide={wide} high={plan.high} digits={plan.digits} leads={first} large={tall || first} numbered={numbered && !even} near={near} opensLeft={isStrip(at - 1)} opensRight={isStrip(at + 1)} further={even ? UNDER + line * LINE : 0} calls={calls} />
              )}
            </div>
          )
        ))}
      </div>
      {ends.before && <button type="button" className="lean-go is-back" aria-label="Back" onClick={() => goOn(-1)}><span aria-hidden="true">&#8592;</span></button>}
      {ends.after && <button type="button" className="lean-go" aria-label="Further" onClick={() => goOn(1)}><span aria-hidden="true">&#8594;</span></button>}
    </div>
  )
})

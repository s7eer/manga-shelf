/**
 * The striped bar of a work: which chapters are here, which are missing, what is read, and where the reader stands. `large` holds the
 * work's wide picture, `bar` belongs over a list of volumes, `line` is one site among others. Pressing a place gives its chapter.
 */
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cssVars } from '../components/common'
import { clamp } from '../home/day-page'
import { chapterOf, chaptersIn, edgeOf, flaggedIn, flagsOn, hereWords, inGap, marksOf, missingWords, rulingOf, strokeAt, strokeOf, strokesOf, type Piece, type RulerChapter, type RulerFlag, type RulerPlace, type RulerVolume, type Ruling } from './chapter-ruler'
import { usePicture, type PictureFacts } from './look-once'
import { pictureInRuler, slipOf } from './strip-picture'
import { chapterWords, strokeWords } from './stroke-words'

/** The narrowest and the widest gap behind a stroke, px. */
const GAPS = { large: [2, 6], bar: [2, 6], line: [3, 4] } as const
/** So wide is the red line, px. */
const RED = { large: 9, bar: 7, line: 5 } as const
/** From here on a stroke shows enough of the picture to be lit when one points at it. A thinner one is white then, or it would not be found. */
const LIT = 20
/** The cloth of a flag with a short word on it, px. */
const CLOTH = 66
/** The line under the volume that is open is at least so long, px. */
const LEAST_CHOSEN = 7
const NO_FLAGS: readonly RulerFlag[] = []
/** A note stands over what is missing where that is at least so wide, else under the ruler. */
const NOTE = 300

interface Props {
  /** Every chapter of the work in the order it is read, also those that are not here (`chaptersOf` makes them out of numbers). */
  chapters: readonly RulerChapter[]
  place?: RulerPlace | null
  look?: 'large' | 'bar' | 'line'
  /** The work's wide picture, for `large`. Without one it is a plain, lower bar. */
  picture?: string | null
  /** Their numbers stand under it instead of the chapters'. */
  volumes?: readonly RulerVolume[]
  /** The volume that is open, by its name, or by its index where two can have one name. */
  chosen?: string | number | null
  /** What stands behind some of the chapters: where the anime stops. Not on a `line`. */
  flags?: readonly RulerFlag[]
  /** What stands under its end instead of the last number: "386, in July". */
  end?: string
  /** About the longest stretch that is missing. */
  note?: ReactNode
  /** What it is called for whoever cannot see it. */
  label?: string
  /** A place was pressed: the index of its chapter, also of one that is missing. */
  onPick?(index: number): void
}

/** Its width without the lean, and its height. One observer for all of them. */
const sizes = new WeakMap<Element, (wide: number, high: number) => void>()
let observer: ResizeObserver | null = null
function useSize(): [React.RefObject<HTMLDivElement | null>, { wide: number; high: number }] {
  const ref = useRef<HTMLDivElement>(null), [size, setSize] = useState({ wide: 0, high: 0 })
  useLayoutEffect(() => {
    const element = ref.current!
    const take = (wide: number, high: number) => setSize((was) => (Math.abs(was.wide - wide) < 0.5 && was.high === high ? was : { wide, high }))
    take(element.clientWidth, element.clientHeight)
    observer ??= new ResizeObserver((entries) => { for (const { target, contentRect } of entries) sizes.get(target)?.(contentRect.width, contentRect.height) })
    sizes.set(element, take)
    observer.observe(element)
    return () => { observer!.unobserve(element); sizes.delete(element) }
  }, [])
  return [ref, size]
}

/** So long the picture is on its way to its new place (--settle, and a little). */
const GLIDE_MS = 700
/** More chapters are known than a moment ago, because another site has them: everything on the ruler glides to its new place instead of jumping. How many they were. */
function useGlide(total: number): number | null {
  const known = useRef(total), [, setTurn] = useState(0)
  useEffect(() => {
    if (known.current === total) return
    const timer = window.setTimeout(() => { known.current = total; setTurn((turn) => turn + 1) }, GLIDE_MS)
    return () => window.clearTimeout(timer)
  }, [total])
  return known.current === total ? null : known.current
}

/** Where the picture lies: over the strokes that are not gone. */
function pictureOver(facts: PictureFacts, gone: readonly Piece[], { count, step }: Ruling, high: number): { left: number; top: number; width: number; height: number } | null {
  const edges = [0, ...gone.flatMap(({ from, to }) => [from, to]), count]
  const runs = edges.flatMap((from, i): [number, number][] => (i % 2 === 0 && edges[i + 1] > from ? [[from * step, edges[i + 1] * step]] : []))
  if (!runs.length) return null
  const { left, top, wide, high: tall } = pictureInRuler(facts, runs, high)
  return { left, top, width: wide, height: tall }
}

interface PiecesProps { list: readonly Piece[]; ruling: Ruling; name: string }
const Pieces = ({ list, ruling: { step, gap }, name }: PiecesProps) => (
  <>{list.map(({ from, to }) => <i key={from} className={name} style={{ left: from * step, width: (to - from) * step - gap }} />)}</>
)
/**
 * What lies dark over the picture, from the middle of one gap to the middle of another, so that no bright hair is left at an edge.
 * `lit`: the stroke one points at, whose picture comes out of the dark; undefined where strokes are too thin for that.
 */
function Shade({ list, ruling: { step, gap }, name, lit }: PiecesProps & { lit: number | null | undefined }) {
  const each = lit === undefined ? list.map((piece) => ({ ...piece, stroke: piece.from })) : list.flatMap(({ from, to }) => Array.from({ length: Math.ceil(to) - Math.floor(from) }, (_, i) => { const stroke = Math.floor(from) + i; return { stroke, from: Math.max(from, stroke), to: stroke + 1 } }))
  return <>{each.map(({ stroke, from, to }) => <i key={stroke} className={`${name}${stroke === lit ? ' is-lit' : ''}`} style={{ left: from * step - gap / 2, width: (to - from) * step }} />)}</>
}

export const ChapterRuler = memo(function ChapterRuler({ chapters, place: given = null, look = 'large', picture = null, volumes, chosen, flags = NO_FLAGS, end, note, label = 'Chapters', onPick }: Props) {
  const [ref, { wide, high }] = useSize(), id = useId()
  const seen = usePicture(look === 'large' ? picture : null), facts = seen === 'gone' ? null : seen
  const hasPicture = look === 'large' && !!picture && seen !== 'gone'
  const total = chapters.length, place = given && chapters[given.index] ? given : null
  const ruling = useMemo(() => rulingOf(total, wide, GAPS[look]), [total, wide, look]), { count, step, gap, per } = ruling
  const strokes = useMemo(() => strokesOf(chapters, ruling, place), [chapters, ruling, place])
  const marks = useMemo(() => (look === 'line' ? [] : marksOf(chapters, ruling, place, { volumes, end })), [chapters, ruling, look, place, volumes, end])
  const lies = facts && count ? pictureOver(facts, strokes.gone, ruling, high) : null, were = useGlide(total)
  // The strokes glide with the picture as long as they stand for as many chapters as before.
  const spreads = were !== null && rulingOf(were, wide, GAPS[look]).per === per
  const standing = useMemo(() => (look === 'line' ? [] : flagsOn(flags, ruling, { place: strokes.place, red: RED[look], cloth: CLOTH })), [flags, ruling, strokes, look])

  // The chapter that is pointed at, or that the arrow keys went to. `all`: the mouse means all chapters of its stroke.
  const [at, setAt] = useState<{ index: number; all?: boolean } | null>(null)
  const pointed = at && at.index < total ? at.index : null
  const under = (event: PointerEvent<HTMLElement>): { index: number; all?: boolean } => {
    const box = ref.current!.getBoundingClientRect(), flag = (event.target as Element).closest<HTMLElement>('.ruler-flag')
    if (flag) return { index: Number(flag.dataset.index) }
    const stroke = strokeAt((event.clientX - box.left - slipOf(high) * (1 - clamp(0, (event.clientY - box.top) / high, 1))) / (count * step), ruling), index = flaggedIn(standing, stroke, ruling)
    return index === null ? { index: chapterOf(chapters, stroke, ruling, place), all: true } : { index }
  }
  const start = place?.index ?? 0, told = pointed ?? start, flagged = flags.find(({ index }) => index === told)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const now = pointed ?? start, far = Math.max(1, Math.round(total / 10))
    const to = { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, PageUp: now + far, PageDown: now - far, Home: 0, End: total - 1 }[event.key]
    if (to !== undefined) setAt({ index: clamp(0, to, total - 1) })
    else if (event.key === 'Enter' || event.key === ' ') onPick!(now)
    else return
    event.preventDefault()
  }
  const own = pointed === null || !count ? null : strokeOf(pointed, ruling)
  const words = !total ? '' : at?.all && own !== null ? strokeWords(chapters, ...chaptersIn(own, ruling), volumes) : chapterWords(chapters, told, volumes)
  const says = [hereWords(chapters), missingWords(chapters), place && `You are at ${chapters[place.index]?.name}`, ...flags.filter(({ index }) => index < total).map(({ index, says: words }) => `After ${chapters[index].name}: ${words}`)].filter(Boolean).join('. ')
  const pressed = onPick && total ? {
    role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-describedby': id, 'aria-valuemin': 1, 'aria-valuemax': total, 'aria-valuenow': told + 1, 'aria-valuetext': [words, flagged?.says].filter(Boolean).join('. '), onKeyDown,
    onPointerMove: (event: PointerEvent<HTMLElement>) => { if (count) { const now = under(event); setAt((was) => (was?.index === now.index && was.all === now.all ? was : now)) } }, onPointerLeave: () => setAt(null), onBlur: () => setAt(null),
    onPointerUp: (event: PointerEvent<HTMLElement>) => { if (count && !event.button) onPick(under(event).index) }
  } : { role: 'img', 'aria-label': `${label}. ${says}` }

  const open = typeof chosen === 'number' ? volumes?.[chosen] : chosen ? volumes?.find(({ name }) => name === chosen) : undefined
  const isLit = step >= LIT, lit = isLit ? own : undefined, edge = (index: number): number => edgeOf(index, ruling) * step
  const empty = note ? [...strokes.gone].sort((a, b) => b.to - b.from - a.to + a.from)[0] : undefined
  const over = hasPicture && !!empty && (empty.to - empty.from) * step >= NOTE
  return (
    <div className={`ruler is-${look}${hasPicture ? '' : ' is-plain'}${onPick ? ' can-pick' : ''}${were === null ? '' : ' is-gliding'}${spreads ? ' is-spreading' : ''}`} data-testid="ruler">
      <div ref={ref} className="ruler-bar" {...pressed}>
        <div className="ruler-art" style={cssVars({ '--ruler-step': `${step}px`, '--ruler-gap': `${gap}px` })}>
          {hasPicture ? <div className="ruler-in">{lies && <img src={picture!} alt="" draggable={false} decoding="async" style={lies} />}</div>
            : <><Pieces list={strokes.here} ruling={ruling} name="ruler-here" />{look !== 'line' && <Pieces list={strokes.holes} ruling={ruling} name="ruler-here is-half" />}</>}
          {look === 'line' && strokes.holes.map(({ from, to, share }) => <i key={from} className="ruler-here is-part" style={cssVars({ left: `${from * step}px`, width: `${(to - from) * step - gap}px`, '--part': String(share) })} />)}
          {look !== 'line' && <Shade list={strokes.ahead} ruling={ruling} name="ruler-ahead" lit={lit} />}
          <Shade list={strokes.waits} ruling={ruling} name="ruler-waits" lit={lit} />
          {look !== 'line' && <Pieces list={strokes.gone} ruling={ruling} name="ruler-gone" />}
          {look !== 'line' && <Pieces list={strokes.holes} ruling={ruling} name="ruler-gone is-half" />}
        </div>
        {own !== null && <i className={`ruler-pointed${isLit ? ' is-lit' : ''}`} style={{ left: own * step, width: step - gap }} />}
        {open && <i className="ruler-chosen" style={{ left: edge(open.from), width: Math.max(LEAST_CHOSEN, edge(open.to + 1) - edge(open.from) - gap) }} />}
        {standing.map(({ index, left, isBack, isQuiet, word, says: words }) => (
          <i key={index} className={`flag ruler-flag${word ? '' : ' is-small'}${isQuiet ? ' is-quiet' : ''}${isBack ? ' is-back' : ''}`} data-index={index} title={onPick ? undefined : words} style={{ left }}>{word && <b><span>{word}</span></b>}</i>
        ))}
        {strokes.place !== null && count > 0 && <i className="ruler-place" style={{ left: inGap(strokes.place, ruling, RED[look]) }} />}
        {over && <div className="ruler-note" style={{ left: empty.from * step + 30, maxWidth: (empty.to - empty.from) * step - 60 }}>{note}</div>}
        {own !== null && <span className="ruler-says" aria-hidden="true" style={cssVars({ left: `${((own + 0.5) * step + slipOf(high)).toFixed(1)}px`, '--at': ((own + 0.5) / count).toFixed(3) })}>{words}{flagged && <em>{flagged.says}</em>}</span>}
      </div>
      {look !== 'line' && (
        <div className="ruler-marks" aria-hidden="true">
          {marks.map(({ at: x, text, side, isPlace }) => <span key={`${text} ${x}`} className={`${side === 'to' ? 'is-to' : ''}${isPlace ? ' is-place' : ''}`} style={{ left: x }}>{text}</span>)}
        </div>
      )}
      {note && !over && <div className="ruler-note is-under">{note}</div>}
      {onPick && <span id={id} className="sr-only">{says}</span>}
    </div>
  )
})

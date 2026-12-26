/**
 * The striped bar of a work: which chapters are here, which are missing, what is read, and where the reader stands. `large` holds the
 * work's wide picture, `bar` belongs over a list of volumes, `line` is one site among others. Pressing a place gives its chapter.
 */
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cssVars } from '../components/common'
import { clamp } from '../home/day-page'
import { chapterAt, flaggedNear, flagsOn, hereWords, marksOf, missingWords, strokesIn, strokesOf, type Piece, type RulerChapter, type RulerFlag, type RulerPlace, type RulerVolume, type Strokes } from './chapter-ruler'
import { usePicture, type PictureFacts } from './look-once'
import { pictureInRuler, slipOf } from './strip-picture'

/** A stroke and the space behind it, px. */
const STROKE = { large: [7, 2], bar: [7, 2], line: [4, 3] } as const
/** The red line stands so far before the stroke it belongs to, and is so wide. */
const PLACE = { large: 6, bar: 5, line: 3 } as const, RED = { large: 9, bar: 7, line: 5 } as const
/** The cloth of a flag with a short word on it, px. */
const CLOTH = 66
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
/** More chapters are known than a moment ago, because another site has them: everything on the ruler glides to its new place instead of jumping. */
function useGlide(total: number): boolean {
  const known = useRef(total), [, setTurn] = useState(0)
  useEffect(() => {
    if (known.current === total) return
    const timer = window.setTimeout(() => { known.current = total; setTurn((turn) => turn + 1) }, GLIDE_MS)
    return () => window.clearTimeout(timer)
  }, [total])
  return known.current !== total
}

/** Where the picture lies: over the strokes that are not gone. */
function pictureOver(facts: PictureFacts, { count, gone }: Strokes, step: number, high: number): { left: number; top: number; width: number; height: number } | null {
  const edges = [0, ...gone.flatMap(({ from, to }) => [from, to]), count]
  const runs = edges.flatMap((from, i): [number, number][] => (i % 2 === 0 && edges[i + 1] > from ? [[from * step, edges[i + 1] * step]] : []))
  if (!runs.length) return null
  const { left, top, wide, high: tall } = pictureInRuler(facts, runs, high)
  return { left, top, width: wide, height: tall }
}

const Pieces = ({ list, step, apart = 0, name }: { list: readonly Piece[]; step: number; apart?: number; name: string }) => (
  <>{list.map(({ from, to }) => <i key={from} className={name} style={{ left: from * step, width: (to - from) * step - apart }} />)}</>
)

export const ChapterRuler = memo(function ChapterRuler({ chapters, place: given = null, look = 'large', picture = null, volumes, chosen, flags = NO_FLAGS, end, note, label = 'Chapters', onPick }: Props) {
  const [ref, { wide, high }] = useSize(), id = useId()
  const seen = usePicture(look === 'large' ? picture : null), facts = seen === 'gone' ? null : seen
  const hasPicture = look === 'large' && !!picture && seen !== 'gone'
  const [stroke, apart] = STROKE[look], step = stroke + apart, total = chapters.length, place = given && chapters[given.index] ? given : null
  const count = Math.max(0, Math.floor((wide + apart) / step)), long = count * step - apart
  const strokes = useMemo(() => strokesOf(chapters, count, place), [chapters, count, place])
  const marks = useMemo(() => (look === 'line' || !count ? [] : marksOf(chapters, long, place, { volumes, end })), [chapters, count, long, look, place, volumes, end])
  const lies = facts && count ? pictureOver(facts, strokes, step, high) : null, glides = useGlide(total)
  const standing = useMemo(() => (look === 'line' ? [] : flagsOn(flags, { total, count, step, place: strokes.place, red: [-PLACE[look], RED[look] - PLACE[look]], cloth: CLOTH })), [flags, total, count, step, strokes, look])

  // The chapter that is pointed at, or that the arrow keys went to.
  const [at, setAt] = useState<number | null>(null)
  const pointed = at !== null && at < total ? at : null
  const under = (event: PointerEvent<HTMLElement>): number => {
    const box = ref.current!.getBoundingClientRect(), flag = (event.target as Element).closest<HTMLElement>('.ruler-flag')
    if (flag) return Number(flag.dataset.index)
    const own = chapterAt(chapters, count, clamp(0, (event.clientX - box.left - slipOf(high) * (1 - clamp(0, (event.clientY - box.top) / high, 1))) / (count * step), 0.99999))
    return flaggedNear(standing, own, count, total)
  }
  const start = place?.index ?? 0, told = pointed ?? start, flagged = flags.find(({ index }) => index === told)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const now = pointed ?? start, far = Math.max(1, Math.round(total / 10))
    const to = { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, PageUp: now + far, PageDown: now - far, Home: 0, End: total - 1 }[event.key]
    if (to !== undefined) setAt(clamp(0, to, total - 1))
    else if (event.key === 'Enter' || event.key === ' ') onPick!(now)
    else return
    event.preventDefault()
  }
  const nameOf = (index: number): string => {
    const { name, label: whole, here } = chapters[index], volume = volumes?.find(({ from, to, isPart }) => !isPart && index >= from && index <= to)
    // An extra has no number and says what it is.
    const own = whole ?? (/^\d/.test(name) ? `chapter ${name}` : name)
    const inside = volume && !own.startsWith('Volume') ? `${/^\d/.test(volume.name) ? `Volume ${volume.name}` : volume.name}, ${own}` : own.charAt(0).toUpperCase() + own.slice(1)
    return `${inside}${here ? '' : ' is not here'}`
  }
  const own = pointed === null || !count ? null : strokesIn(pointed, count, total)
  const says = [hereWords(chapters), missingWords(chapters), place && `You are at ${chapters[place.index]?.name}`, ...flags.filter(({ index }) => index < total).map(({ index, says: words }) => `After ${chapters[index].name}: ${words}`)].filter(Boolean).join('. ')
  const pressed = onPick && total ? {
    role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-describedby': id, 'aria-valuemin': 1, 'aria-valuemax': total, 'aria-valuenow': told + 1, 'aria-valuetext': [nameOf(told), flagged?.says].filter(Boolean).join('. '), onKeyDown,
    onPointerMove: (event: PointerEvent<HTMLElement>) => count && setAt(under(event)), onPointerLeave: () => setAt(null), onBlur: () => setAt(null),
    onPointerUp: (event: PointerEvent<HTMLElement>) => { if (count && !event.button) onPick(under(event)) }
  } : { role: 'img', 'aria-label': `${label}. ${says}` }

  const open = typeof chosen === 'number' ? volumes?.[chosen] : chosen ? volumes?.find(({ name }) => name === chosen) : undefined
  const edge = (index: number): number => index / total * long, middle = own ? (own.from + own.to) / 2 : 0
  const empty = note ? [...strokes.gone].sort((a, b) => b.to - b.from - a.to + a.from)[0] : undefined
  const over = hasPicture && !!empty && (empty.to - empty.from) * step >= NOTE
  return (
    <div className={`ruler is-${look}${hasPicture ? '' : ' is-plain'}${onPick ? ' can-pick' : ''}${glides ? ' is-gliding' : ''}`} data-testid="ruler">
      <div ref={ref} className="ruler-bar" {...pressed}>
        <div className="ruler-art" style={{ width: Math.max(0, long) }}>
          {hasPicture ? <div className="ruler-in">{lies && <img src={picture!} alt="" draggable={false} decoding="async" style={lies} />}</div>
            : <><Pieces list={strokes.here} step={step} apart={apart} name="ruler-here" />{look !== 'line' && <Pieces list={strokes.holes} step={step} apart={apart} name="ruler-here is-half" />}</>}
          {look === 'line' && strokes.holes.map(({ from, to, share }) => <i key={from} className="ruler-here is-part" style={cssVars({ left: `${from * step}px`, width: `${(to - from) * step - apart}px`, '--part': String(share) })} />)}
          {look !== 'line' && <Pieces list={strokes.ahead} step={step} name="ruler-ahead" />}
          <Pieces list={strokes.waits} step={step} name="ruler-waits" />
          {look !== 'line' && <Pieces list={strokes.gone} step={step} apart={apart} name="ruler-gone" />}
          {look !== 'line' && <Pieces list={strokes.holes} step={step} apart={apart} name="ruler-gone is-half" />}
        </div>
        {own && <i className="ruler-pointed" style={{ left: own.from * step, width: Math.max(1, own.to - own.from) * step - apart }} />}
        {open && <i className="ruler-chosen" style={{ left: edge(open.from), width: Math.max(stroke, edge(open.to + 1) - edge(open.from)) }} />}
        {standing.map(({ index, left, isBack, isQuiet, word, says: words }) => (
          <i key={index} className={`flag ruler-flag${word ? '' : ' is-small'}${isQuiet ? ' is-quiet' : ''}${isBack ? ' is-back' : ''}`} data-index={index} title={onPick ? undefined : words} style={{ left }}>{word && <b><span>{word}</span></b>}</i>
        ))}
        {strokes.place !== null && count > 0 && <i className="ruler-place" style={{ left: strokes.place * step - PLACE[look] }} />}
        {over && <div className="ruler-note" style={{ left: empty.from * step + 30, maxWidth: (empty.to - empty.from) * step - 60 }}>{note}</div>}
        {pointed !== null && own && <span className="ruler-says" aria-hidden="true" style={cssVars({ left: `${(middle * step + slipOf(high)).toFixed(1)}px`, '--at': (middle / count).toFixed(3) })}>{nameOf(pointed)}{flagged && <em>{flagged.says}</em>}</span>}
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

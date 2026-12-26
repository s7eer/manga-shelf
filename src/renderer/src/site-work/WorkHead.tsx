/**
 * The head of the page of a work: its name as large as the page allows, what it is about, who made it, and what can be done
 * with it. A work without a wide picture shows its cover at the end. Its shapes are worked out in name-lines.ts.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { cssVars } from '../components/common'
import { shapeShown, SitePicture } from '../components/SitePicture'
import { widthOf } from '../home/day-page'
import '../home/letters'
import { useNetworkReturn } from '../state/network'
import { shapeSeen } from '../strips/look-once'
import type { Room } from '../strips/strip-rows'
import { coverShape, headOf, isRtlName } from './name-lines'

let pen: CanvasRenderingContext2D | null = null
/** Arabic names stand in the bold letters of the text face; everything else in the display face, which home/letters.ts measures. */
function measure(text: string): number {
  if (!isRtlName(text)) return widthOf(text)
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = "700 100px 'Schibsted Grotesk', 'Readex Pro', system-ui, sans-serif"
  return pen.measureText(text).width / 100
}

/** Covers that did not come: the next time the page stands without them from the beginning. */
const lost = new Set<string>()
/** A picture that is nearly as its place fills it; any other stands whole in it. */
const NEARLY = 0.05

/** How far the page is from the edge of the window (styles/prototype.css, .shell). */
export const edgeOf = (window: number): number => Math.min(44, Math.max(20, window * 0.03))

interface Props {
  name: string
  room: Room
  /** Shown at the end where there is no wide picture. */
  cover: string | null
  /** The story, or what went wrong. */
  about: ReactNode
  does: ReactNode
  /** It was drawn before the site of the work had answered: the name stays where it is, however little comes to stand under it. */
  isEarly?: boolean
}

export function WorkHead({ name, room, cover, about, does, isEarly = false }: Props) {
  /** Letters are only measured rightly once they are here. */
  const [lettered, setLettered] = useState(0)
  useEffect(() => {
    if (!isRtlName(name) || document.fonts.check("700 100px 'Readex Pro'", name)) return
    let gone = false
    void document.fonts.load("700 100px 'Readex Pro'", name).then(() => { if (!gone) setLettered((turn) => turn + 1) }, () => {})
    return () => { gone = true }
  }, [name])
  const [, setTurn] = useState(0), failed = cover !== null && lost.has(cover)
  useNetworkReturn(failed, () => { lost.delete(cover!); setTurn((turn) => turn + 1) })
  const picture = failed ? null : cover, window = innerWidth
  /** The place of the cover has its shape where it was seen before. A cover that is seen for the first time changes nothing around it any more. */
  const place = useRef(0)
  if (picture && !place.current) place.current = coverShape(shapeShown(picture) ?? shapeSeen(picture))
  const [stands, setStands] = useState('')
  const onPicture = ({ currentTarget: { naturalWidth, naturalHeight } }: SyntheticEvent<HTMLImageElement>): void => {
    const shape = naturalWidth / naturalHeight
    setStands(Math.abs(shape / place.current - 1) < NEARLY ? ' is-here' : shape > place.current ? ' is-here is-flat' : ' is-here is-slim')
  }
  const head = useMemo(() => headOf(name, { wide: room.wide - edgeOf(window), window, high: room.high }, picture !== null && place.current, measure), [name, room, window, picture, lettered]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <header className={`site-work-head is-${head.shape}${isEarly ? ' is-early' : ''}`} style={cssVars({ '--name': `${head.size.toFixed(1)}px`, '--cover': `${head.cover}px`, '--shape': place.current })}>
      <h1 className={`site-work-name${isRtlName(name) ? ' is-rtl' : ''}`} id="source-manga-title" dir="auto" title={head.lines.at(-1)!.endsWith('…') ? name : undefined} aria-label={name}>
        {head.lines.map((line, at) => <span key={at}>{line}{at < head.lines.length - 1 && ' '}</span>)}
      </h1>
      <div className="site-work-side">
        <div className="site-work-about">{about}</div>
        <div className="site-work-does">{does}</div>
      </div>
      {head.shape === 'cover' && <span className={`site-work-cover${stands}`} aria-hidden="true"><SitePicture url={picture!} size="large" onLoad={onPicture} onError={() => { lost.add(picture!); setTurn((turn) => turn + 1) }} /></span>}
    </header>
  )
}

/** Three lines of the story, and the rest of it with the genres after "More". */
export function Story({ text, genres, wide }: { text: string | null; genres: readonly string[]; wide: number }) {
  const [open, setOpen] = useState(false), [long, setLong] = useState(false)
  const words = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const element = words.current
    if (element && !open) setLong(element.scrollHeight > element.clientHeight + 2)
  }, [text, wide, open])
  if (!text && !genres.length) return null
  return (
    <div className={`site-work-story${open || !text ? ' is-open' : ''}`}>
      {text && <p ref={words} dir="auto">{text}</p>}
      {(open || !text) && genres.length > 0 && <ul className="site-work-genres" aria-label="Genres">{genres.map((genre) => <li key={genre} dir="auto">{genre}</li>)}</ul>}
      {text && (long || genres.length > 0) && <button type="button" className="site-work-more" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? 'Less' : 'More'}</button>}
    </div>
  )
}

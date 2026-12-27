/**
 * The head of the page of a work: its name as large as the page allows, what it is about, who made it, and what can be done
 * with it. A work without a wide picture shows its cover at the end. Its shapes are worked out in name-lines.ts.
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { cssVars } from '../components/common'
import { shapeShown, SitePicture } from '../components/SitePicture'
import { useNetworkReturn } from '../state/network'
import { pictureGone, shapeSeen } from '../strips/look-once'
import type { Room } from '../strips/strip-rows'
import { coverShape, headOf, isRtlName } from './name-lines'
import { measureName, useLetters } from './name-measure'

/** A picture that is nearly as its place fills it; any other stands whole in it. */
const NEARLY = 0.05

/** How far the page is from the edge of the window (styles/base.css, .shell). */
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
  const lettered = useLetters(name)
  // A cover that did not come in a list does not come here either: the page stands without it from the beginning, and stays so.
  const [again, setAgain] = useState(false), [lost, setLost] = useState(false), failed = cover !== null && (lost || (!again && (shapeShown(cover) === null || pictureGone(cover))))
  const hasCover = useRef<boolean | null>(null)
  hasCover.current ??= cover !== null && !failed
  useNetworkReturn(failed, () => { hasCover.current = null; setAgain(true); setLost(false) })
  const picture = failed || !hasCover.current ? null : cover, window = innerWidth
  /** The place of the cover has its shape where it was seen before. A cover that is seen for the first time changes nothing around it any more. */
  const place = useRef(0)
  if (picture && !place.current) place.current = coverShape(shapeShown(picture) ?? shapeSeen(picture))
  const [stands, setStands] = useState('')
  const onPicture = ({ currentTarget: { naturalWidth, naturalHeight } }: SyntheticEvent<HTMLImageElement>): void => {
    const shape = naturalWidth / naturalHeight
    setStands(Math.abs(shape / place.current - 1) < NEARLY ? ' is-here' : shape > place.current ? ' is-here is-flat' : ' is-here is-slim')
  }
  const head = useMemo(() => headOf(name, { wide: room.wide - edgeOf(window), window, high: room.high }, picture !== null && place.current, measureName), [name, room, window, picture, lettered]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <header className={`site-work-head is-${head.shape}${isEarly ? ' is-early' : ''}`} style={cssVars({ '--name': `${head.size.toFixed(1)}px`, '--cover': `${head.cover}px`, '--shape': place.current })}>
      <h1 className={`site-work-name${isRtlName(name) ? ' is-rtl' : ''}`} id="source-manga-title" dir="auto" title={head.lines.at(-1)!.endsWith('…') ? name : undefined} aria-label={name}>
        {head.lines.map((line, at) => <span key={at}>{line}{at < head.lines.length - 1 && ' '}</span>)}
      </h1>
      <div className="site-work-side">
        <div className="site-work-about">{about}</div>
        <div className="site-work-does">{does}</div>
      </div>
      {head.shape === 'cover' && <span className={`site-work-cover${stands}`} aria-hidden="true"><SitePicture url={picture!} size="large" onLoad={onPicture} onError={() => setLost(true)} /></span>}
    </header>
  )
}

/** Three lines of the story, and the rest of it with the genres after "More". One that fits has its genres under it at once. */
export function Story({ text, genres, wide }: { text: string | null; genres: readonly string[]; wide: number }) {
  const [open, setOpen] = useState(false), [long, setLong] = useState(false)
  const words = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const element = words.current
    if (element && !open) setLong(element.scrollHeight > element.clientHeight + 2)
  }, [text, wide, open])
  if (!text && !genres.length) return null
  const isWhole = !text || !long
  return (
    <div className={`site-work-story${open || !text ? ' is-open' : ''}`}>
      {text && <p ref={words} dir="auto">{text}</p>}
      {(open || isWhole) && genres.length > 0 && <ul className={`site-work-genres${isWhole ? ' is-line' : ''}`} aria-label="Genres">{genres.map((genre) => <li key={genre} dir="auto">{genre}</li>)}</ul>}
      {!isWhole && <button type="button" className="site-work-more" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? 'Less' : 'More'}</button>}
    </div>
  )
}

/** The work that is being read: its name as large as the window allows, its book lying open in front of its key art. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { believable } from '../../../shared/last-read'
import { nextUp, nextUpWords, type NextUp } from '../../../shared/next-up'
import { cssVars, SeriesTitle } from '../components/common'
import { tiltBook } from '../components/shelf-motion'
import { volumeWords } from '../library/work-facts'
import { goOnRoute, workRoute } from '../library/work-route'
import { useVolumeCover } from '../pdf/thumbnails'
import { readSet, useLibrary } from '../state/library'
import { prefersReducedMotion } from '../state/motion'
import { useNav } from '../state/nav'
import { closedAt, isPlain, setName, shortTitle, type SetName } from './day-page'
import { behindBook } from './framing'
import { HeroBook } from './HeroBook'
import './letters'
import { HeroCover } from './HeroPicture'
import { useArt, type Art } from './key-art'
import { useNextChapter } from './next-chapter'
import { placeOf } from './place'
import type { ResumeInfo } from './resume'
import { Ticks } from './Ticks'
import type { HomeSize } from './useHomeSize'
import { useOpenBook } from './useOpenBook'
import { useWorkColour } from './work-colour'

/** A long chapter gets a stroke for every few pages. */
const MOST_TICKS = 90

/** What stands beside Resume needs this much room at least. */
const LEAST_EDGE = 500
/** The middle of the open book, in the width of the page, and half of the book next to the height of the first part (see .hero-book). Its board stands out a little further. */
const BOOK_MIDDLE = 0.794
const HALF_BOOK = 1.08 * 0.67
const BOARD = 26

/**
 * Sets the name as large as the window allows. Then the picture: its edge just past the name, and the face in the gap
 * between that edge and the book.
 */
function fit(title: string, art: Art | null, page: number, high: number): { name: SetName; vars: CSSProperties } {
  const tall = high * 0.86 - 86 - Math.max(24, page * 0.018 + 6)   // the day, the strokes and Resume take their part first
  const name = setName(title, page * 0.376, tall, page * 0.077)
  const edge = Math.max(name.wide + page * 0.038, LEAST_EDGE)
  const px = (value: number) => `${value.toFixed(1)}px`
  // In a small window the book comes further to the left than the picture does: the words end before it.
  const words = Math.min(edge + 24, page * BOOK_MIDDLE - high * HALF_BOOK - BOARD)
  const vars: Record<string, string> = { '--edge-x': px(edge), '--words-x': px(words), '--name-w': px(name.wide) }
  if (art) {
    const { left, top, wide } = behindBook(art, art.isCover, edge, page, high)
    Object.assign(vars, { '--art-x': px(left), '--art-w': px(wide), '--art-y': px(top) })
  }
  return { name, vars: cssVars(vars) }
}

export function Lead({ resume, now, size }: { resume: ResumeInfo; now: number; size: HomeSize }) {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const { series, volume, progress } = resume
  const section = useRef<HTMLElement>(null)
  const coverUrl = useVolumeCover(series, volume, section)
  const art = useArt(series, coverUrl)
  useWorkColour(art?.url ?? null)
  const book = useOpenBook(resume)
  const coming = useNextChapter(series, now)
  /** Arabic names are measured, and that needs their letters. */
  const [lettered, setLettered] = useState(0)

  const title = shortTitle(series.title)
  useEffect(() => {
    if (isPlain(title)) return
    let gone = false
    void document.fonts.load("400 100px 'Readex Pro'", title).then(() => { if (!gone) setLettered((turn) => turn + 1) }, () => {})
    return () => { gone = true }
  }, [title])
  const set = useMemo(() => fit(title, art, size.page, size.lead), [title, art, size, lettered]) // eslint-disable-line react-hooks/exhaustive-deps

  // The book stays open where reading stopped; the words and the button say what comes next.
  const next: NextUp = nextUp(series, progress ?? undefined, readSet(library, series.id)) ?? { chapter: resume.chapter, page: 1, variant: null, step: 'start' }
  const place = placeOf(next)
  const { step } = next
  const read = (focusKey: string) => () => navigate(goOnRoute(series, next), { focusKey })
  const action = { start: 'Start reading', resume: 'Resume reading', next: nextUpWords(next), done: 'All chapters' }[step]
  const closed = progress && believable(progress.updatedAt, now) ? closedAt(progress.updatedAt, now) : ''
  // Written straight to the book: a render for each move of the mouse would make it stutter.
  const lean = (event: PointerEvent<HTMLElement>) => {
    const body = event.currentTarget.querySelector<HTMLElement>('.hero-book-body')
    if (!body || event.pointerType === 'touch' || prefersReducedMotion()) return
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    body.style.setProperty('--lean-x', ((event.clientX - left) / width * 2 - 1).toFixed(2))
    body.style.setProperty('--lean-y', ((event.clientY - top) / height * 2 - 1).toFixed(2))
  }
  const today = new Date(now)

  return (
    <section
      ref={section} className={`lead is-reading${set.name.lines.length === 1 ? ' is-one-line' : ''}`} aria-labelledby="hero-title"
      style={set.vars} onPointerMove={lean}
    >
      <div className={`lead-art${art?.isCover ? ' is-cover' : ''}`} aria-hidden="true">{art && <img key={art.url} src={art.url} alt="" draggable={false} />}</div>
      <div className="lead-words">
        <p className="lead-day">
          <span><b>{today.toLocaleDateString('en-GB', { weekday: 'long' })}</b> {today.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</span>
          {coming && <small id="hero-coming" title={coming.whole}>{coming.line}</small>}
        </p>
        <h1 className="lead-name" id="hero-title" dir="auto" title={title === series.title ? undefined : series.title} aria-label={series.title} style={{ fontSize: set.name.size }}>
          {set.name.lines.map((line, at) => <span key={at}>{line}{' '}</span>)}
        </h1>
        {place.ticks ? <Ticks {...place.ticks} most={MOST_TICKS} /> : <span className="ticks" />}
        <div className="lead-go">
          <button type="button" className="button" id="resume" onClick={read('resume')} data-focus-key="resume">
            {action} <span aria-hidden="true">&#8594;</span>
          </button>
          <p>
            <b><bdi id="hero-details">{place.chapter}</bdi>{step !== 'done' && <>, <span id="hero-page">{place.inside}</span></>}</b>
            <span id="hero-when">{{ start: closed || 'New in your library', resume: closed, next: closed && `Up next. ${closed}`, done: 'You have read every chapter here' }[step]}</span>
          </p>
        </div>
      </div>
      {book && <HeroBook key={series.id} book={book} rtl={series.readingDirection !== 'ltr'} label={step === 'resume' ? `Go on reading ${series.title}, ${place.inside}` : `${series.title}: ${action}`} onOpen={read('hero-book')} />}
      {/* A work that was not started yet, or whose pages cannot be reached: the closed book. */}
      {book === null && (
        <button type="button" className="book hero-cover" aria-label={`Open ${series.title}`} data-focus-key="hero-cover" onClick={() => navigate(workRoute(series), { focusKey: 'hero-cover' })} onPointerMove={tiltBook}>
          <span className="book-body" aria-hidden="true">
            <span className="book-pages" />
            <span className="book-spine" style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined} />
            <span className="book-cover">
              {coverUrl ? <HeroCover url={coverUrl} /> : <span className="book-blank"><SeriesTitle title={series.title} />{volumeWords(series, volume) && <b>{volume.number}</b>}</span>}
              <span className="book-glare" />
            </span>
          </span>
        </button>
      )}
    </section>
  )
}

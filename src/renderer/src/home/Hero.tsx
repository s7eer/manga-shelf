import { useRef, type PointerEvent } from 'react'
import { SeriesTitle } from '../components/common'
import { tiltBook } from '../components/shelf-motion'
import { useVolumeCover } from '../pdf/thumbnails'
import { chapterPageCount, currentResume, useLibrary } from '../state/library'
import { prefersReducedMotion } from '../state/motion'
import { useNav } from '../state/nav'
import { readRoute } from '../state/web-library'
import { HeroBook } from './HeroBook'
import { HeroCover, HeroGlow } from './HeroPicture'
import { useOpenBook } from './useOpenBook'

/** Longer names are set smaller, so the button under them stays in view. */
const LONG_TITLE = 22
const MOST_TICKS = 44

/** One stroke for each page of the chapter, the red one where reading stopped. */
function PageTicks({ page, total }: { page: number; total: number }) {
  const count = Math.min(total, MOST_TICKS)
  const at = Math.min(count, Math.max(1, Math.ceil((page / total) * count)))
  return (
    <span className="page-ticks" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <i key={index} className={index + 1 < at ? 'is-read' : index + 1 === at ? 'is-here' : undefined} />)}
    </span>
  )
}

export function Hero({ onAdd }: { onAdd: () => void }) {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const resume = currentResume(library)
  const artRef = useRef<HTMLDivElement>(null)
  const coverUrl = useVolumeCover(resume?.series, resume?.volume, artRef)
  const book = useOpenBook(resume)

  if (!resume) {
    return (
      <div className="hero hero-welcome">
        <div className="hero-art" ref={artRef} />
        <div className="hero-content">
          <p className="eyebrow"><span className="status-dot" />Welcome</p>
          <h1 id="hero-title">Manga <span className="accent">Shelf</span></h1>
          <p className="hero-details">Your manga and novels, on a shelf. Pick the folder where your chapters are, or drop it here, and start reading.</p>
          <div className="hero-actions">
            <button type="button" className="button" onClick={onAdd} data-focus-key="hero-add">
              Add your first manga <span aria-hidden="true">&#8594;</span>
            </button>
          </div>
        </div>
        <ol className="welcome-steps" aria-label="How it works">
          <li><b>1</b><span><strong>Choose folders or files</strong>A folder for each series, single chapters, or books.</span></li>
          <li><b>2</b><span><strong>It sorts itself</strong>Chapters are ordered and grouped into volumes.</span></li>
          <li><b>3</b><span><strong>Read</strong>Your place is saved; Resume brings you back.</span></li>
        </ol>
      </div>
    )
  }

  const { series, chapter, volume, progress } = resume
  const total = chapterPageCount(chapter, progress?.variant ?? null)
  const page = progress?.page ?? 1
  const read = (focusKey: string) => () => navigate(readRoute(series, chapter.key, page, progress?.variant ?? null), { focusKey })
  /** The work's own page: its shelf, or the site's page for a work that is only read there. */
  const openWork = () => navigate(
    series.web && !series.web.shelved ? { name: 'source-manga', sourceId: series.web.sourceId, url: series.web.url } : { name: 'shelf', seriesId: series.id },
    { focusKey: 'hero-cover' }
  )
  // Written straight to the element: a render per mouse move would make the book stutter.
  const lean = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch' || prefersReducedMotion()) return
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--lean-x', ((event.clientX - box.left) / box.width * 2 - 1).toFixed(2))
    event.currentTarget.style.setProperty('--lean-y', ((event.clientY - box.top) / box.height * 2 - 1).toFixed(2))
  }

  return (
    <div className={`hero is-reading${series.title.length > LONG_TITLE ? ' has-long-title' : ''}`} onPointerMove={lean}>
      <div className="hero-art" ref={artRef}><HeroGlow url={coverUrl} /></div>
      {book && <HeroBook key={series.id} book={book} rtl={series.readingDirection !== 'ltr'} label={`Go on reading ${series.title} at page ${page}`} onOpen={read('hero-book')} />}
      <div className="hero-content">
        <p className="eyebrow"><span className="status-dot" />{progress ? 'Continue reading' : 'Start reading'}</p>
        <h1 id="hero-title"><SeriesTitle title={series.title} /></h1>
        <p className="hero-details" id="hero-details">{chapter.label} &#183; Volume {volume.number}</p>
        <div className="hero-actions">
          <button type="button" className="button" id="resume" onClick={read('resume')} data-focus-key="resume">
            {progress ? 'Resume reading' : 'Start reading'} <span aria-hidden="true">&#8594;</span>
          </button>
          <div className="hero-progress">
            {progress && total ? <PageTicks page={page} total={total} /> : null}
            <span className="micro" id="hero-page">
              {progress ? (total ? `Page ${page} of ${total}` : `Page ${page}`) : 'Not started'}
            </span>
          </div>
        </div>
      </div>
      {/* A work that was not started yet, or whose pages cannot be reached: the closed book. */}
      {book === null && (
        <button type="button" className="book hero-cover" aria-label={`Open ${series.title}`} data-focus-key="hero-cover" onClick={openWork} onPointerMove={tiltBook}>
          <span className="book-body" aria-hidden="true">
            <span className="book-pages" />
            <span className="book-spine" style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined} />
            <span className="book-cover">
              {coverUrl ? <HeroCover url={coverUrl} /> : <span className="book-blank"><SeriesTitle title={series.title} /><b>{volume.number}</b></span>}
              <span className="book-glare" />
            </span>
          </span>
        </button>
      )}
    </div>
  )
}

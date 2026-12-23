import { useEffect, useRef } from 'react'
import { chapterPageCount, currentResume, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { readRoute } from '../state/web-library'
import { useVolumeCover } from '../pdf/thumbnails'
import { cssVars, SeriesTitle } from './common'
import { tiltBook } from './shelf-motion'

type Paint = (ctx: CanvasRenderingContext2D, image: HTMLImageElement) => void

/** Fill the canvas with the picture, cut to its shape, `from` of the spare height down. */
const fill = (ctx: CanvasRenderingContext2D, image: HTMLImageElement, from: number, edge = 0): void => {
  const width = ctx.canvas.width + edge * 2, height = ctx.canvas.height + edge * 2
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale
  ctx.drawImage(image, (width - w) / 2 - edge, (height - h) * from - edge, w, h)
}
/** The colours of the cover as a soft light. A tiny blurred picture, stretched: a live blur this wide is slow to draw. */
const paintGlow: Paint = (ctx, image) => {
  ctx.filter = 'blur(9px) saturate(1.9)'
  fill(ctx, image, 0.35, 20)
}
/** The cover itself, made smaller carefully: left to the page, the fine lines of a large cover turn rough. */
const paintCover: Paint = (ctx, image) => {
  ctx.imageSmoothingQuality = 'high'
  fill(ctx, image, 0.5)
}

function Painted({ url, paint, className, width, height }: { url: string | null; paint: Paint; className: string; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!url) return
    let gone = false
    const image = new Image()
    image.onload = () => {
      const ctx = ref.current?.getContext('2d')
      if (gone || !ctx) return
      paint(ctx, image)
      ctx.canvas.dataset.ready = ''
    }
    image.src = url
    return () => { gone = true }
  }, [url, paint])
  return <canvas key={url} className={className} ref={ref} width={width} height={height} aria-hidden="true" />
}

export function Hero({ onAdd }: { onAdd: () => void }) {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const resume = currentResume(library)
  const artRef = useRef<HTMLDivElement>(null)
  const coverUrl = useVolumeCover(resume?.series, resume?.volume, artRef)

  if (!resume) {
    return (
      <div className="hero hero-welcome">
        <div className="hero-art" ref={artRef} />
        <div className="hero-content">
          <p className="eyebrow"><span className="status-dot" />Welcome</p>
          <h1 id="hero-title">Manga <span className="accent">Shelf</span></h1>
          <p className="hero-details">Your manga, on a shelf. Pick the folder where your chapters are and start reading.</p>
          <div className="hero-actions">
            <button type="button" className="button" onClick={onAdd} data-focus-key="hero-add">
              Add your first manga <span aria-hidden="true">&#8594;</span>
            </button>
          </div>
        </div>
        <ol className="welcome-steps" aria-label="How it works">
          <li><b>1</b><span><strong>Choose a folder</strong>One folder per series, with a file per chapter.</span></li>
          <li><b>2</b><span><strong>It sorts itself</strong>Chapters are ordered and grouped into volumes.</span></li>
          <li><b>3</b><span><strong>Read</strong>Your place is saved; Resume brings you back.</span></li>
        </ol>
      </div>
    )
  }

  const { series, chapter, volume, progress } = resume
  const total = chapterPageCount(chapter, progress?.variant ?? null)
  const page = progress?.page ?? 1
  const percent = progress && total ? Math.min(100, (page / total) * 100) : 0
  const open = () =>
    navigate(
      readRoute(series, chapter.key, page, progress?.variant ?? null),
      { focusKey: 'resume' }
    )
  /** The work's own page: its shelf, or the site's page for a work that is only read there. */
  const openWork = () => navigate(
    series.web && !series.web.shelved ? { name: 'source-manga', sourceId: series.web.sourceId, url: series.web.url } : { name: 'shelf', seriesId: series.id },
    { focusKey: 'hero-cover' }
  )

  return (
    <div className="hero has-cover">
      <div className="hero-art" ref={artRef}>
        <Painted url={coverUrl} paint={paintGlow} className="hero-glow" width={240} height={60} />
      </div>
      <div className="hero-content">
        <p className="eyebrow"><span className="status-dot" />{progress ? 'Continue reading' : 'Start reading'}</p>
        <h1 id="hero-title"><SeriesTitle title={series.title} /></h1>
        <p className="hero-details" id="hero-details">{chapter.label} &#183; Volume {volume.number}</p>
        <div className="hero-actions">
          <button type="button" className="button" id="resume" onClick={open} data-focus-key="resume">
            {progress ? 'Resume reading' : 'Start reading'} <span aria-hidden="true">&#8594;</span>
          </button>
          <div className="hero-progress">
            <span className="micro" id="hero-page">
              {progress ? (total ? `Page ${page} of ${total}` : `Page ${page}`) : 'Not started'}
            </span>
            <div className="meter" aria-hidden="true"><span style={cssVars({ '--progress': `${percent}%` })} /></div>
          </div>
        </div>
      </div>
      <button type="button" className="book hero-cover" aria-label={`Open ${series.title}`} data-focus-key="hero-cover" onClick={openWork} onPointerMove={tiltBook}>
        <span className="book-body" aria-hidden="true">
          <span className="book-pages" />
          <span className="book-spine" style={coverUrl ? { backgroundImage: `url("${coverUrl}")` } : undefined} />
          <span className="book-cover">
            {coverUrl ? <Painted url={coverUrl} paint={paintCover} className="hero-picture" width={448} height={672} /> : <span className="book-blank"><SeriesTitle title={series.title} /><b>{volume.number}</b></span>}
            <span className="book-glare" />
          </span>
        </span>
      </button>
    </div>
  )
}

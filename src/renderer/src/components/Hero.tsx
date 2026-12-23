import { useRef } from 'react'
import { chapterPageCount, currentResume, useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { readRoute } from '../state/web-library'
import { useVolumeCover } from '../pdf/thumbnails'
import { cssVars, pad, SeriesTitle } from './common'

export function Hero({ onAdd }: { onAdd: () => void }) {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const resume = currentResume(library)
  const artRef = useRef<HTMLDivElement>(null)
  // Queue the 480 px cover first: on a cold cache the serial chain then renders
  // the cheaper base layer before the 1280 px hero backdrop.
  const coverUrl = useVolumeCover(resume?.series, resume?.volume, artRef)
  const heroUrl = useVolumeCover(resume?.series, resume?.volume, artRef, 'hero')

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
  const artUrl = heroUrl ?? coverUrl

  return (
    <div className="hero">
      <div className="hero-art" ref={artRef}>
        {artUrl && <img className="hero-cover" src={artUrl} alt="" draggable={false} />}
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
      <span className="micro hero-volume" id="hero-volume">Vol. {pad(volume.number)}</span>
    </div>
  )
}

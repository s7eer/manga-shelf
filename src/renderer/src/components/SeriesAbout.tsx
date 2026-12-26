/** What a work is about: three lines of it beside the name, and after "More" all of it, with what AniList knows besides. */
import { useLayoutEffect, useRef, useState } from 'react'
import { anilistFacts, type AniListMetadata } from '../../../shared/anilist'
import { hasBackend } from '../state/library'

interface Props {
  text: string | null
  info?: AniListMetadata
  /** Somebody was asked and has not answered: the place is kept. */
  waits?: boolean
  /** The width of the page: another one breaks the lines anew. */
  wide: number
}

export function SeriesAbout({ text, info, waits = false, wide }: Props) {
  const [open, setOpen] = useState(false), [isLong, setIsLong] = useState(true)
  const words = useRef<HTMLParagraphElement>(null)
  // What was waited for keeps its room until the page is left, also when it is short or never comes: nothing under it moves.
  const held = useRef(false)
  if (waits) held.current = true
  useLayoutEffect(() => {
    const element = words.current
    if (element && !open) setIsLong(element.scrollHeight > element.clientHeight + 2)
  }, [text, wide, open])
  if (!text && !info) return held.current ? <div className="work-story is-held" aria-hidden="true">{waits && <p className="work-story-waits"><i className="bone" /><i className="bone" /><i className="bone" /></p>}</div> : null
  // Its year stands in the line under the story.
  const facts = info ? anilistFacts({ ...info, startYear: null }) : []
  return (
    <div className={`work-story${open ? ' is-open' : ''}${held.current ? ' is-held' : ''}`} data-testid={info ? 'anilist-info' : undefined}>
      {text && <p ref={words} dir="auto" data-testid="anilist-synopsis">{text}</p>}
      {open && info && (
        <div className="work-details">
          {facts.length > 0 && <p data-testid="anilist-facts">{facts.join(' · ')}</p>}
          {info.genres.length > 0 && (
            <ul className="marks" aria-label="Genres" data-testid="anilist-genres">
              {info.genres.slice(0, 6).map((genre) => <li key={genre} className="mark">{genre}</li>)}
            </ul>
          )}
          {hasBackend() && <button type="button" className="work-more" data-testid="anilist-link" onClick={() => window.mangaShelf.openExternal(info.siteUrl)}>Open on AniList</button>}
        </div>
      )}
      {(isLong || info) && <button type="button" className="work-more" data-testid="anilist-more" data-focus-key="story" aria-expanded={open} onClick={() => setOpen((now) => !now)}>{open ? 'Less' : 'More'}</button>}
    </div>
  )
}

/** What AniList knows about the series: credits, facts, synopsis and genres. */
import { useState } from 'react'
import type { AniListMetadata } from '../../../shared/anilist'
import { anilistAuthorLine, anilistFacts } from '../../../shared/anilist'
import { hasBackend } from '../state/library'

export function SeriesAbout({ info }: { info: AniListMetadata }) {
  const [synopsisOpen, setSynopsisOpen] = useState(false)
  const description = info.description ?? ''
  const short = description.length > 300 ? `${description.slice(0, 300).trimEnd()}…` : description
  const facts = anilistFacts(info)
  const author = anilistAuthorLine(info)
  return (
    <section className="anilist-info" aria-labelledby="anilist-info-title" data-testid="anilist-info">
      <div className="anilist-head">
        <h2 id="anilist-info-title">About</h2>
        <span className="micro">AniList</span>
      </div>
      {author && <p className="anilist-author" data-testid="anilist-author">{author}</p>}
      {facts.length > 0 && <p className="micro anilist-facts" data-testid="anilist-facts">{facts.join(' · ')}</p>}
      {description && (
        <p className="anilist-synopsis" data-testid="anilist-synopsis">
          {synopsisOpen ? description : short}
        </p>
      )}
      {description.length > 300 && (
        <button type="button" className="link-button" data-testid="anilist-more"
          aria-expanded={synopsisOpen} onClick={() => setSynopsisOpen((open) => !open)}>
          {synopsisOpen ? 'Less' : 'More'}
        </button>
      )}
      {info.genres.length > 0 && (
        <ul className="anilist-genres" aria-label="Genres" data-testid="anilist-genres">
          {info.genres.slice(0, 6).map((genre) => <li key={genre} className="anilist-chip">{genre}</li>)}
        </ul>
      )}
      {hasBackend() && (
        <button type="button" className="link-button anilist-link" data-testid="anilist-link"
          onClick={() => window.mangaShelf.openExternal(info.siteUrl)}>
          Open on AniList
        </button>
      )}
    </section>
  )
}

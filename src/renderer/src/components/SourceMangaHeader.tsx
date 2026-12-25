/**
 * The details panel of a web-source work: cover over a blurred backdrop, the
 * source, title, status, credits, genres, a clamped description, and the
 * actions (follow, read, open on the site, download all).
 */
import { useState, type ReactNode } from 'react'
import { languageName } from '../../../shared/languages'
import type { SourceInfo, SourceMangaDetails } from '../../../shared/sources'
import { LANGUAGE_NAME } from '../sites/names'
import { SeriesTitle } from './common'
import { SourceMangaBackdrop, SourceMangaCover } from './SourceMangaCover'

const STATUS_LABEL: Record<SourceMangaDetails['status'], string> = {
  ongoing: 'Ongoing',
  completed: 'Completed',
  unknown: 'Status unknown'
}

/** Descriptions longer than this start clamped, with a More toggle. */
const LONG_DESCRIPTION = 320
const RTL_TEXT = /[֐-ࣿיִ-﷿ﹰ-﻿]/

interface HeaderProps {
  details: SourceMangaDetails
  source: SourceInfo | null
  sourceName: string
  /** The follow toggle, read, open-on-site and download-all actions, in that order. */
  actions: ReactNode
}

export function SourceMangaHeader({ details, source, sourceName, actions }: HeaderProps) {
  return (
    <section className="source-hero" aria-labelledby="source-manga-title">
      <SourceMangaBackdrop thumbnail={details.thumbnail} />
      <SourceMangaCover thumbnail={details.thumbnail} title={details.title} />
      <div className="source-hero-info">
        <p className="eyebrow source-hero-from">From <SourceName name={sourceName} /></p>
        <h1 className="section-title" id="source-manga-title"><SeriesTitle title={details.title} /></h1>
        <Credits author={details.author} artist={details.artist} />
        <ul className="source-facts" aria-label="About this work">
          <li className={`source-status is-${details.status}`}>{STATUS_LABEL[details.status]}</li>
          {/* A site with many languages is read in one of them. Where neither Arabic nor English is there, this is the only word about it. */}
          {source && <li className="source-fact" data-testid="source-language">{source.language === 'multi' && details.language ? `Chapters in ${languageName(details.language)}` : LANGUAGE_NAME[source.language]}</li>}
          {/* Said where it is not plain from the site. */}
          {source?.alsoNovels && details.kind === 'novel' && <li className="source-fact" data-testid="source-kind">Novel</li>}
        </ul>
        {details.description && <Description text={details.description} />}
        {details.genres.length > 0 && (
          <ul className="source-genres" aria-label="Genres">
            {details.genres.map((genre) => <li key={genre} className="source-genre" dir="auto">{genre}</li>)}
          </ul>
        )}
        <div className="source-detail-actions">{actions}</div>
      </div>
    </section>
  )
}

function SourceName({ name }: { name: string }) {
  const parts = name.split(/(\s+[—–-]\s+)/)
  return (
    <bdi>
      {parts.map((part, index) => RTL_TEXT.test(part)
        ? <span key={index} className="script-rtl" dir="rtl">{part}</span>
        : <span key={index}>{part}</span>)}
    </bdi>
  )
}

/** "Story & art by X", or "Story by X · Art by Y"; nothing when the site names no one. */
function Credits({ author, artist }: { author: string | null; artist: string | null }) {
  if (!author && !artist) return null
  if (author && artist && author.trim() === artist.trim()) {
    return <p className="source-credits">Story &amp; art by <bdi className="source-credit">{author}</bdi></p>
  }
  return (
    <p className="source-credits">
      {author && <>Story by <bdi className="source-credit">{author}</bdi></>}
      {author && artist && <span className="source-credits-sep" aria-hidden="true"> · </span>}
      {artist && <>Art by <bdi className="source-credit">{artist}</bdi></>}
    </p>
  )
}

/**
 * paragraphs. React escapes the result, so this is about looks, not safety.
 */
function plainDescription(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The synopsis, clamped to a few lines when long, with a More/Less toggle. */
function Description({ text: raw }: { text: string }) {
  const [open, setOpen] = useState(false)
  const text = plainDescription(raw)
  if (!text) return null
  const long = text.length > LONG_DESCRIPTION || text.split('\n').length > 5
  return (
    <div className="source-description">
      <p className={`source-description-text${long && !open ? ' is-clamped' : ''}`} dir="auto">{text}</p>
      {long && (
        <button type="button" className="link-button source-description-more" aria-expanded={open}
          onClick={() => setOpen((value) => !value)}>
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  )
}

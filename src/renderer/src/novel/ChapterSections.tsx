import { useEffect, useMemo, useState } from 'react'
import type { Chapter } from '../../../shared/types'
import { Icon } from '../components/icons'
import type { MenuPlace } from '../components/PopMenu'
import { PlaceLeft } from '../reader/WayBackButton'
import { findChapters, type Section } from './contents'

/** More rows than this say nothing: a few more letters find the chapter sooner. */
const MOST_FOUND = 200

interface Props {
  sections: Section[]
  chapters: readonly Chapter[]
  /** Words to look for; empty shows the sections. */
  query: string
  /** The chapter being read, and what is said at its end ("42%"). */
  current: string | null
  note: string | null
  /** The other place where somebody has read, "35%": its chapter opens there. */
  left: { key: string; inside: string } | null
  read: ReadonlySet<string>
  fresh: ReadonlySet<string>
  onOpen(key: string): void
  /** A right click on a chapter, or its button: what else can be done with it. Without this there is no button. */
  onMore?(chapter: Chapter, at: MenuPlace): void
}

/** The chapters of a novel by volume. Only sections that are open draw their rows, so 5,000 chapters open at once. */
export function ChapterSections({ sections, chapters, query, current, note, left, read, fresh, onOpen, onMore }: Props) {
  const home = useMemo(() => sections.find((section) => section.chapters.some((chapter) => chapter.key === current))
    ?? sections.find((section) => section.chapters.some((chapter) => !read.has(chapter.key))) ?? sections[0], [sections, current]) // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(home ? [home.id] : []))
  useEffect(() => { if (home) setOpen((now) => (now.has(home.id) ? now : new Set([...now, home.id]))) }, [home?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const found = useMemo(() => (query.trim() ? findChapters(chapters, query) : null), [chapters, query])
  const rows = (list: readonly Chapter[]) => (
    <ol className="chapters">
      {list.map((chapter) => {
        const here = chapter.key === current
        const isRead = read.has(chapter.key)
        return (
          <li key={chapter.key} className={`chapter-row${here ? ' is-active' : ''}${isRead ? ' is-read' : ''}`} onContextMenu={onMore && ((event) => {
            event.preventDefault()
            // The menu key on the keyboard sends no place of its own.
            onMore(chapter, event.button === 2 ? { x: event.clientX, y: event.clientY } : { below: event.currentTarget.getBoundingClientRect() })
          })}>
            <button type="button" className="chapter-button" data-chapter={chapter.key} data-focus-key={`chapter-${chapter.key}`} aria-current={here || undefined} onClick={() => onOpen(chapter.key)}>
              <span className="chapter-label">
                <bdi>{chapter.label}</bdi>
                {fresh.has(chapter.key) && <b className="chapter-new" data-testid={`chapter-new-${chapter.key}`}>New</b>}
                {isRead && <b className="chapter-check"><span aria-hidden="true">&#10003;</span><span className="sr-only">read</span></b>}
              </span>
              {here && note && <span className="chapter-end"><span className="chapter-pages">{note}</span></span>}
              {!here && left?.inside && left.key === chapter.key && <span className="chapter-end"><span className="chapter-pages"><PlaceLeft inside={left.inside} /></span></span>}
            </button>
            {onMore && (
              <button type="button" className="chapter-more" data-testid={`chapter-more-${chapter.key}`} data-focus-key={`chapter-${chapter.key}-more`} aria-haspopup="menu" aria-label={`More for ${chapter.label}`}
                onClick={(event) => onMore(chapter, { below: event.currentTarget.getBoundingClientRect() })}><Icon name="more" size={18} /></button>
            )}
          </li>
        )
      })}
    </ol>
  )
  if (found) {
    return (
      <div className="novel-sections" data-testid="found-chapters">
        <p className="micro" role="status">{found.length === 0 ? 'No chapter has these words in its name.' : `${found.length} ${found.length === 1 ? 'chapter' : 'chapters'} found${found.length > MOST_FOUND ? `, the first ${MOST_FOUND} are shown` : ''}`}</p>
        {rows(found.slice(0, MOST_FOUND))}
      </div>
    )
  }
  if (sections.length === 1 && sections[0].name === null) return <div className="novel-sections">{rows(sections[0].chapters)}</div>
  return (
    <div className="novel-sections">
      {sections.map((section) => {
        const done = section.chapters.reduce((count, chapter) => count + (read.has(chapter.key) ? 1 : 0), 0)
        const news = section.chapters.reduce((count, chapter) => count + (fresh.has(chapter.key) ? 1 : 0), 0)
        return (
          <details key={section.id} className="novel-section" open={open.has(section.id)} onToggle={(event) => {
            const wanted = event.currentTarget.open
            setOpen((now) => {
              if (now.has(section.id) === wanted) return now
              const next = new Set(now)
              if (wanted) next.add(section.id)
              else next.delete(section.id)
              return next
            })
          }}>
            <summary>
              <bdi>{section.name}</bdi>
              {news > 0 && <b className="chapter-new">{news} new</b>}
              <span className="volume-read">{done ? `${done} of ${section.chapters.length} read` : section.chapters.length === 1 ? '1 chapter' : `${section.chapters.length} chapters`}</span>
            </summary>
            {open.has(section.id) && rows(section.chapters)}
          </details>
        )
      })}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Chapter } from '../../../shared/types'
import { Icon } from '../components/icons'
import type { MenuPlace } from '../components/PopMenu'
import { PlaceLeft } from '../reader/WayBackButton'
import { scrollBehavior } from '../state/motion'
import { RedLine } from '../strips/RedLine'
import { TranslatedMark } from '../translation-files/menu'
import { rowOf } from '../volumes/chapter-plate'
import { findChapters, type Section } from './contents'

/** More rows than this say nothing: a few more letters find the chapter sooner. */
const MOST_FOUND = 200
/** So many chapters before the reader's place are shown with it. Fewer than these are not worth a button. */
const SHOWN_BEFORE = 3, LEAST_FOLDED = 8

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
  /** The name a chapter has among the marks of translations (translation-files). */
  markOf?(chapter: Chapter): string
  /** A right click on a chapter, or its button: what else can be done with it. Without this there is no button. */
  onMore?(chapter: Chapter, at: MenuPlace): void
  /** On the page of the novel each row has its number large and a name of its own, and the red line says this: "You are at 86". */
  place?: string | null
  /** The chapter to show, and how often one was asked for. */
  shown?: { key: string; turn: number } | null
}

/** The chapters of a novel by volume. Only sections that are open draw their rows, so 5,000 chapters open at once. */
export function ChapterSections({ sections, chapters, query, current, note, left, read, fresh, onOpen, markOf, onMore, place, shown }: Props) {
  const isPage = place !== undefined
  const home = useMemo(() => sections.find((section) => section.chapters.some((chapter) => chapter.key === current))
    ?? sections.find((section) => section.chapters.some((chapter) => !read.has(chapter.key))) ?? sections[0], [sections, current]) // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(home ? [home.id] : []))
  useEffect(() => { if (home) setOpen((now) => (now.has(home.id) ? now : new Set([...now, home.id]))) }, [home?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const found = useMemo(() => (query.trim() ? findChapters(chapters, query) : null), [chapters, query])
  // A place of the ruler was pressed: its section opens, and its row comes into sight with the focus on it.
  const box = useRef<HTMLDivElement>(null)
  const holds = shown && sections.find((section) => section.chapters.some((chapter) => chapter.key === shown.key))?.id
  useEffect(() => { if (holds) setOpen((now) => (now.has(holds) ? now : new Set([...now, holds]))) }, [holds, shown?.turn])
  const isOpen = !!holds && open.has(holds)
  // The list begins near the reader's place, until somebody wants the chapters before it.
  const [whole, setWhole] = useState(false)
  const before = (list: readonly Chapter[]): number => {
    const at = isPage && !whole && !shown ? list.findIndex((chapter) => chapter.key === current) : -1
    return at > SHOWN_BEFORE + LEAST_FOLDED ? at - SHOWN_BEFORE : 0
  }
  useEffect(() => {
    if (!isOpen || !shown) return
    const row = box.current?.querySelector<HTMLElement>(`[data-chapter="${CSS.escape(shown.key)}"]`)
    row?.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
    row?.focus({ preventScroll: true })
  }, [isOpen, shown?.key, shown?.turn]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Names of chapters further on than the next one can tell too much. */
  const reached = useMemo(() => (isPage ? chapters.findIndex((chapter) => chapter.key === current) : -1), [chapters, current, isPage])
  const ahead = useMemo(() => new Set(isPage ? chapters.slice(Math.max(0, reached) + 1).map((chapter) => chapter.key) : []), [chapters, reached, isPage])
  const rows = (all: readonly Chapter[], folded = 0, list = folded ? all.slice(folded) : all) => {
    const plates = isPage ? list.map(rowOf) : null
    return (
      <ol className={`chapters${plates ? ` is-rows${plates.some(({ number }) => number) ? '' : ' is-named'}` : ''}`}>
        {folded > 0 && <li className="chapter-earlier"><button type="button" className="reader-control small" data-testid="earlier-chapters" onClick={() => setWhole(true)}>Show {folded} earlier chapter{folded === 1 ? '' : 's'}</button></li>}
        {list.flatMap((chapter, at) => {
          const here = chapter.key === current
          const isRead = read.has(chapter.key)
          const row = plates?.[at] ?? null
          const covered = !!row?.name && ahead.has(chapter.key) && !isRead, asked = isPage && shown?.key === chapter.key
          return [here && place ? <RedLine key="place" across="li" words={place} /> : null, (
            <li key={chapter.key} className={`chapter-row${here ? ' is-active' : ''}${isRead ? ' is-read' : ''}${covered ? ' is-covered' : ''}${asked ? ' is-asked' : ''}`} onContextMenu={onMore && ((event) => {
              event.preventDefault()
              // The menu key on the keyboard sends no place of its own.
              onMore(chapter, event.button === 2 ? { x: event.clientX, y: event.clientY } : { below: event.currentTarget.getBoundingClientRect() })
            })}>
              <button type="button" className="chapter-button" data-chapter={chapter.key} data-focus-key={`chapter-${chapter.key}`} aria-current={here || undefined}
                aria-label={covered ? `${row!.number ? `Chapter ${row!.number}` : 'A chapter'}, its name is covered` : undefined} onClick={() => onOpen(chapter.key)}>
                {row && <b className="chapter-no" aria-hidden="true">{row.number}</b>}
                <span className="chapter-label">
                  {row ? <span className="chapter-name" dir="auto"><span className="sr-only">{row.name ? row.before : chapter.label}</span>{row.name}</span> : <bdi>{chapter.label}</bdi>}
                  {fresh.has(chapter.key) && <b className="chapter-new" data-testid={`chapter-new-${chapter.key}`}>New</b>}
                  {isRead && <b className="chapter-check"><span aria-hidden="true">&#10003;</span><span className="sr-only">read</span></b>}
                  {markOf && <TranslatedMark id={markOf(chapter)} />}
                </span>
                {here && (note || isPage) && <span className="chapter-end"><span className="chapter-pages">{note ?? 'Next'}</span></span>}
                {!here && left?.inside && left.key === chapter.key && <span className="chapter-end"><span className="chapter-pages"><PlaceLeft inside={left.inside} /></span></span>}
              </button>
              {onMore && (
                <button type="button" className="chapter-more" data-testid={`chapter-more-${chapter.key}`} data-focus-key={`chapter-${chapter.key}-more`} aria-haspopup="menu" aria-label={`More for ${chapter.label}`}
                  onClick={(event) => onMore(chapter, { below: event.currentTarget.getBoundingClientRect() })}><Icon name="more" size={18} /></button>
              )}
            </li>
          )]
        })}
      </ol>
    )
  }
  if (found) {
    return (
      <div className="novel-sections" data-testid="found-chapters">
        <p className="micro" role="status">{found.length === 0 ? 'No chapter has these words in its name.' : `${found.length} ${found.length === 1 ? 'chapter' : 'chapters'} found${found.length > MOST_FOUND ? `, the first ${MOST_FOUND} are shown` : ''}`}</p>
        {rows(found.slice(0, MOST_FOUND))}
      </div>
    )
  }
  if (sections.length === 1 && sections[0].name === null) return <div ref={box} className="novel-sections">{rows(sections[0].chapters, before(sections[0].chapters))}</div>
  return (
    <div ref={box} className="novel-sections">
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
            {open.has(section.id) && rows(section.chapters, before(section.chapters))}
          </details>
        )
      })}
    </div>
  )
}

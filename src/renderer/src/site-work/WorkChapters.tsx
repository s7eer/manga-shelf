/**
 * The chapters of a work on its page: a few around the place of the reader, and all of them, with a search, one press away.
 * What the ruler over it asks for is shown in the same place. How somebody left the list is kept for when they come back.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SourceChapter } from '../../../shared/sources'
import { useFromTheStart } from '../anime/useAnimeMarks'
import { cssVars } from '../components/common'
import { Icon } from '../components/icons'
import { widthOf } from '../home/day-page'
import { scrollBehavior } from '../state/motion'
import { useNav } from '../state/nav'
import { ChapterRows, focusKeyOf, type RowFacts } from './ChapterRows'
import { allRows, rowsAround, rowsFound, type Heading, type ListFacts } from './chapter-rows'

/** A list as long as this has a search. */
const SEARCH_FROM = 20

interface ListState {
  /** All chapters, or a few. */
  all: boolean
  /** The address of the chapter that was asked for or opened last; for one that is missing its place in the line. */
  center: string | number | null
  query: string
  /** The chapter that was opened last: it is drawn at once for whoever comes back. */
  opened?: string
}
const FEW: ListState = { all: false, center: null, query: '' }
/** How the list of a page was left, for whoever comes back to that page. Somebody who opens the work anew begins at their place. */
const lists = new Map<string, ListState>()
/** The order somebody chose, for every list until the window closes. */
let newestFirst = false

interface Props {
  url: string
  facts: ListFacts
  heading: Heading
  /** "165 chapters · 12 saved": over all of them, where the heading does not say it. */
  counts: string
  rows: Omit<RowFacts, 'asked'>
  /** A press on the ruler: the place in the line. Another object is another press. */
  asked: { index: number } | null
  /** The site is silent, and this is the first chapter that can be read all the same: the list begins there. -1 = it does not. */
  firstHere: number
}

export function WorkChapters({ url, facts: known, heading, counts, rows: rowFacts, asked, firstHere }: Props) {
  const { line } = known, { entry } = useNav(), page = `${entry.id} ${url}`
  const [state, setState] = useState<ListState>(() => lists.get(page) ?? FEW)
  const [turned, setTurned] = useState(newestFirst)
  const isChanged = useRef(false)
  const change = useCallback((next: Partial<ListState>) => { isChanged.current = true; setState((old) => { const now = { ...old, ...next }; lists.set(page, now); return now }) }, [page])
  /** The line of the anime would push the rows about when it came later than they did: then it waits until somebody changes the list. */
  const early = useFromTheStart(known.anime?.size ? known.anime : null), anime = isChanged.current ? known.anime : early ?? undefined
  const facts = useMemo(() => ({ ...known, anime }), [known, anime])
  const root = useRef<HTMLElement>(null)
  const own = useMemo(() => line.filter(({ chapter }) => chapter !== null).length, [line])
  /** What the list has to bring on the screen once it is drawn; `from`: a row that must not move for it, and where it stands. */
  const goal = useRef<{ index?: number; field?: true; button?: true; from?: { key: string; top: number } } | null>(null)

  const center = useMemo(() => (typeof state.center === 'string' ? line.findIndex(({ chapter }) => chapter?.url === state.center) : state.center ?? -1), [line, state.center])
  const isAsked = center >= 0 && center < line.length
  const { rows, hidden } = useMemo(() => {
    if (state.query.trim()) return { rows: rowsFound(facts, state.query), hidden: { before: 0, after: 0 } }
    return state.all ? { rows: allRows(facts, turned), hidden: { before: 0, after: 0 } } : rowsAround(facts, isAsked ? center : null, firstHere)
  }, [facts, state.all, state.query, turned, center, isAsked, firstHere])

  const show = useCallback((index: number) => {
    const { chapter } = line[index] ?? {}
    goal.current = { index }
    change({ center: chapter ? chapter.url : index, query: '' })
  }, [line, change])
  useEffect(() => { if (asked) show(asked.index) }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const wanted = goal.current, section = root.current
    if (!wanted || !section) return
    goal.current = null
    if (wanted.from) {
      const row = section.querySelector(`[data-focus-key="${CSS.escape(wanted.from.key)}"]`)
      if (row) window.scrollBy(0, row.getBoundingClientRect().top - wanted.from.top)
    }
    if (wanted.field) section.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
    if (wanted.button) section.querySelector<HTMLElement>('.site-work-further button:nth-last-of-type(1)')?.focus({ preventScroll: true })
    if (wanted.index === undefined) return
    const chapter = line[wanted.index]?.chapter, row = chapter ? section.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKeyOf(chapter))}"]`) : section.querySelector<HTMLElement>('.source-chapter-gap.is-asked')
    ;(row?.matches('button') ? row : row?.querySelector('button'))?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: state.all ? 'center' : 'nearest', behavior: state.all ? 'auto' : scrollBehavior() })
  })

  /** All of them, and the rows somebody looks at stay where they are. */
  const openAll = (field = false): void => {
    const first = [...root.current!.querySelectorAll<HTMLElement>('.source-chapter-open')].find((row) => row.getBoundingClientRect().bottom > 0)
    goal.current = { ...(first ? { from: { key: first.dataset.focusKey!, top: first.getBoundingClientRect().top } } : {}), ...(field ? { field: true } : {}) }
    change({ all: true, query: '' })
  }
  const openFew = (byKey = false): void => { goal.current = byKey ? { button: true } : null; change(FEW); root.current?.scrollIntoView({ block: 'nearest' }) }
  const drawn = goal.current?.from ? goal.current.from.key.replace(/^chapter /, '') : (isAsked && line[center].chapter?.url) || state.opened || null
  /** Room for the longest number, so that every name begins at the same place. */
  const digits = useMemo(() => widthOf(line.reduce((longest, { name }) => (/^\d/.test(name) && name.length > longest.length ? name : longest), '')), [line])
  const last = line.findLast(({ chapter }) => chapter !== null)?.name
  const { onOpen } = rowFacts
  const open = useCallback((chapter: SourceChapter): void => { lists.set(page, { ...(lists.get(page) ?? FEW), opened: chapter.url }); onOpen(chapter) }, [page, onOpen])
  const asking = useMemo((): RowFacts => ({ ...rowFacts, asked: isAsked ? center : null, onOpen: open }), [rowFacts, isAsked, center, open])

  return (
    <section ref={root} className="site-work-chapters" aria-labelledby="source-chapters-title" style={cssVars({ '--digits': digits.toFixed(2) })}>
      <h2 id="source-chapters-title">{heading.title}{heading.small && <small>{heading.small}</small>}</h2>
      {state.all && (
        <div className="site-work-tools">
          <label className="field">
            <Icon name="find" size={18} />
            <input
              type="search" dir="auto" value={state.query} placeholder="Chapter or name" aria-label="Find a chapter" data-testid="chapter-search" autoComplete="off" spellCheck={false}
              onChange={(event) => change({ query: event.target.value })}
              onKeyDown={(event) => {
                // What is open closes first: the search, then the whole list, and only then the page.
                if (event.key === 'Escape') { event.preventDefault(); if (state.query) change({ query: '' }); else openFew(true) }
                if (event.key === 'Enter' || event.key === 'ArrowDown') { event.preventDefault(); root.current?.querySelector<HTMLElement>('.source-chapter-open')?.focus() }
              }}
            />
          </label>
          <div className="switcher" role="group" aria-label="Order">
            {[false, true].map((newest) => <button key={String(newest)} type="button" aria-pressed={turned === newest} onClick={() => { newestFirst = newest; setTurned(newest) }}>{newest ? 'Newest' : 'Oldest'}</button>)}
          </div>
          <button type="button" className="reader-control small" onClick={() => openFew()}>Less</button>
        </div>
      )}
      {state.all && counts && !state.query.trim() && <p className="site-work-counts" data-testid="chapter-counts">{counts}</p>}
      <ChapterRows rows={rows} facts={asking} drawn={drawn} />
      {state.query.trim() !== '' && !rows.length && <p className="site-work-none" role="status">Nothing found.</p>}
      {!state.all && (hidden.before > 0 || hidden.after > 0 || own > SEARCH_FROM) && (
        <p className="site-work-further">
          {(hidden.before > 0 || hidden.after > 0) && <button type="button" className="reader-control small" data-testid="all-chapters" onClick={() => openAll()}>{hidden.after ? `${hidden.after} more${hidden.before ? `, up to ${last}` : ''}` : `All ${own}`}</button>}
          {own > SEARCH_FROM && <button type="button" className="reader-control small" data-testid="find-chapter" onClick={() => openAll(true)}>Find a chapter</button>}
          {isAsked && <button type="button" className="reader-control small" data-testid="to-place" onClick={() => change({ center: null })}>{facts.standing?.place ? 'Where you left off' : 'From the beginning'}</button>}
        </p>
      )}
    </section>
  )
}

/**
 * "Your library": every book once, with its whole cover. By when they were read they share one floor, large to small;
 * in any other order they are all the same. The more there are, the more there is to find them with.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { believable } from '../../../shared/last-read'
import { isShelved } from '../../../shared/web-series'
import { pad } from '../components/common'
import { Icon } from '../components/icons'
import { MenuButton } from '../components/MenuButton'
import { SeriesCard } from '../components/SeriesCard'
import { keyName } from '../reader/key-name'
import { daysAgo, frontRow, hasCorner, nearness } from '../home/day-page'
import { useLibrary } from '../state/library'
import { sourceName, useSourceList } from '../state/sources'
import { countShelves, isOn, kindThatExists, SHELF_NAMES, SORT_NAMES, SORTS, sortWorks } from './arrange-works'
import { AwayWorks } from './AwayWorks'
import { findWorks } from './find-works'
import { KindTabs } from './KindTabs'
import { useLibraryChoice, type LibraryChoice } from './library-choice'
import { factsOf, namesOf } from './work-facts'

/** Up to here everything is seen at a glance: no search field, no shelves, and room for "Add" beside the works. */
const A_HANDFUL = 8

/**
 * When the app starts, the first covers come with the page and the rest right after it: the library begins at the foot of
 * the window, and should not hold up what stands above it. Coming back from a work everything is there at once, in its place.
 */
const FIRST_COVERS = 4
let shownBefore = false

interface PartProps {
  choice: LibraryChoice
  change(next: Partial<LibraryChoice>): void
}

function FindField({ choice, change, open, onClose }: PartProps & { open: boolean; onClose(): void }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) input.current?.focus() }, [open])
  return (
    <div className="field library-find" role="search">
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4.5 4.5" /></svg>
      <input
        id="library-search" ref={input} type="search" dir="auto" value={choice.query} placeholder="Find in your library" aria-label="Find in your library"
        onChange={(event) => change({ query: event.target.value })}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          event.preventDefault()
          if (choice.query) change({ query: '' })
          else { event.currentTarget.blur(); onClose() }
        }}
        // Not for its own menu, which may be about to paste a name.
        onBlur={({ relatedTarget }) => { if (!choice.query && !relatedTarget?.closest('[role="menu"]')) onClose() }}
      />
      {choice.query && <button type="button" className="field-clear" onClick={() => { change({ query: '' }); input.current?.focus() }}>Clear</button>}
    </div>
  )
}

function SortButton({ choice, change }: PartProps) {
  return (
    <MenuButton
      label="Order of the library" id="library-sort" focusKey="library-sort" says={`Order: ${SORT_NAMES[choice.sort]}`}
      items={SORTS.map((sort) => ({ label: SORT_NAMES[sort], checked: sort === choice.sort, run: () => change({ sort }) }))}
    >{SORT_NAMES[choice.sort]}</MenuButton>
  )
}

/** `width` = of the whole page beside the rail. */
export function LibraryShelf({ onAdd, now, width }: { onAdd(): void; now: number; width: number }) {
  const { library, missingSeries } = useLibrary()
  const { sources, loading } = useSourceList()
  const [choice, change] = useLibraryChoice()
  const [finding, setFinding] = useState(false)

  const works = useMemo(
    () => library.series.filter(isShelved).map((series) => factsOf(series, library)),
    [library.series, library.progress, library.read] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const away = useMemo(() => works.filter((work) => missingSeries.has(work.series.id)).map((work) => work.series), [works, missingSeries])
  const many = works.length > A_HANDFUL
  const searching = many || finding || choice.query !== ''

  // Typing stays quick on a slow PC: the covers follow when there is time.
  const query = useDeferredValue(choice.query)
  const searchedFor = query !== ''
  const found = useMemo(() => findWorks(sortWorks(works, choice.sort), query, (work) => namesOf(work.series)), [works, choice.sort, query])
  const chosenKind = kindThatExists(works, choice.kind)
  const ofKind = useMemo(() => (chosenKind ? works.filter((work) => work.kind === chosenKind) : works), [works, chosenKind])
  const shelves = many ? countShelves(ofKind) : []
  const chosenShelf = shelves.length > 1 && shelves.some(({ key }) => key === choice.shelf) ? choice.shelf : null
  const inPlace = useMemo(
    () => (chosenKind || chosenShelf ? found.filter((work) => (!chosenKind || work.kind === chosenKind) && (!chosenShelf || isOn(chosenShelf, work))) : found),
    [found, chosenKind, chosenShelf]
  )
  // A search that finds nothing under the open tab looks through the whole library instead of saying "nothing".
  const everywhere = query !== '' && inPlace.length === 0
  const [kind, shelf, shown] = everywhere ? [null, null, found] : [chosenKind, chosenShelf, inPlace]
  const covers = useDeferredValue(shown, shownBefore ? shown : shown.slice(0, FIRST_COVERS))
  useEffect(() => { shownBefore = true }, [])

  // Ctrl + F looks here, as everywhere else.
  const find = useCallback(() => { setFinding(true); document.querySelector<HTMLInputElement>('#library-search')?.focus() }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || keyName(event).toLowerCase() !== 'f' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      find()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [find])

  const parts = { choice, change }
  const mixed = works.some((work) => work.kind !== works[0].kind)
  // What was read last stands in front, large to small. A choice or a search is looked through, so there every book is the same.
  const inOrder = choice.sort === 'read' && !searchedFor && !kind && !shelf
  const near = inOrder ? shown.map((work) => nearness(believable(work.readAt, now) ? daysAgo(work.readAt, now) : Infinity)) : []
  const front = inOrder ? frontRow(near, width) : 0
  const whole = front === shown.length && !many
  // The name of the row stands in the corner that the small covers leave free.
  const corner = whole && !mixed && !searching && !away.length && hasCorner([...near, 0.5], width, Math.min(96, Math.max(30, window.innerWidth * 0.036)))
  const card = (work: (typeof covers)[number], size: number | null) => (
    <SeriesCard
      key={work.series.id} work={work} near={size} showKind={mixed} missing={missingSeries.has(work.series.id)} now={now}
      site={work.series.web && !loading ? sourceName(sources, work.series.web.sourceId, work.series.web.url) : null}
    />
  )
  const add = !many && !query && (
    <div className="tome is-add">
      <button type="button" className="tome-book add-card" id="add" onClick={onAdd} data-focus-key="add">
        <span className="tome-cover"><Icon name="plus" size={28} /></span>
        <span className="tome-words"><strong>Add</strong></span>
      </button>
    </div>
  )
  return (
    <section className={`library${choice.query || kind || shelf ? ' is-narrowed' : ''}${corner ? ' has-corner' : ''}`} aria-labelledby="library-title">
      <div className="library-head">
        <h2 className="section-title" id="library-title">Your library</h2>
        <span className="micro" id="series-count">{pad(works.length)} series</span>
        {works.length > 1 && (
          <div className="library-tools">
            {searching ? <FindField {...parts} open={finding} onClose={() => setFinding(false)} /> : (
              <button type="button" className="reader-control" id="library-find" data-focus-key="library-find" onClick={find}><Icon name="search" size={16} />Find</button>
            )}
            <SortButton {...parts} />
            {many && <button type="button" className="reader-control" id="add" data-focus-key="add" onClick={onAdd}>+ Add</button>}
          </div>
        )}
      </div>
      {(mixed || shelves.length > 1) && (
        <div className="library-filters">
          <KindTabs works={works} chosen={kind} onChoose={(next) => change({ kind: next })} />
          {shelves.length > 1 && (
            <div className="library-shelves" role="group" aria-label="Shelves" data-testid="library-shelves">
              {shelves.map(({ key, count }) => (
                <button key={key} type="button" data-shelf={key} aria-pressed={shelf === key} onClick={() => change({ shelf: shelf === key ? null : key })}>{SHELF_NAMES[key]} <small>{count}</small></button>
              ))}
            </div>
          )}
        </div>
      )}
      {away.length > 0 && <AwayWorks works={away} />}
      <div id="collection">
        {(front > 0 || whole) && <div className="tomes">{covers.slice(0, front).map((work, at) => card(work, near[at]))}{whole && add}</div>}
        {!whole && (front < shown.length || add) && <div className={`tomes is-rest${front ? '' : ' is-all'}`}>{covers.slice(front).map((work) => card(work, null))}{add}</div>}
      </div>
      {works.length > 0 && shown.length === 0 && (
        <div className="source-state" role="status">
          <p className="source-state-title">{query ? <>No series is called “<bdi>{query}</bdi>”</> : 'Nothing here now'}</p>
          <button type="button" className="reader-control" onClick={() => change({ query: '', shelf: null, kind: null })}>Show the whole library</button>
        </div>
      )}
    </section>
  )
}

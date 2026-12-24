/**
 * "Your library": every work with its whole cover. A handful of works is only a
 * shelf; the more there are, the more there is to find them with.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { isShelved } from '../../../shared/web-series'
import { pad } from '../components/common'
import { Icon } from '../components/icons'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { SeriesCard } from '../components/SeriesCard'
import { useWidth } from '../sites/useWidth'
import { useLibrary } from '../state/library'
import { sourceName, useSourceList } from '../state/sources'
import { countShelves, isOn, kindThatExists, shelfColumns, SHELF_NAMES, SORT_NAMES, SORTS, sortWorks } from './arrange-works'
import { findWorks } from './find-works'
import { KindTabs } from './KindTabs'
import { useLibraryChoice, type LibraryChoice } from './library-choice'
import { factsOf, namesOf } from './work-facts'

/** Up to here everything is seen at a glance: no search field, no shelves, and room for "Add" beside the works. */
const A_HANDFUL = 8

/**
 * When the app starts, the covers that fit a large window come with the page and the rest right after it,
 * so a big library does not hold the window up. Coming back from a work everything is there at once, in its place.
 */
const FIRST_COVERS = 16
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
        onBlur={() => { if (!choice.query) onClose() }}
      />
      {choice.query && <button type="button" className="field-clear" onClick={() => { change({ query: '' }); input.current?.focus() }}>Clear</button>}
    </div>
  )
}

function SortButton({ choice, change }: PartProps) {
  const [menu, setMenu] = useState<MenuPlace | null>(null)
  return (
    <>
      <button
        type="button" className="reader-control has-menu" id="library-sort" data-focus-key="library-sort" aria-haspopup="menu" aria-expanded={menu !== null}
        aria-label={`Order: ${SORT_NAMES[choice.sort]}`}
        onClick={(event) => { const at = { below: event.currentTarget.getBoundingClientRect() }; setMenu((open) => (open ? null : at)) }}
      >{SORT_NAMES[choice.sort]}</button>
      {menu && (
        <PopMenu label="Order of the library" at={menu} onClose={() => setMenu(null)}
          items={SORTS.map((sort) => ({ label: SORT_NAMES[sort], checked: sort === choice.sort, run: () => change({ sort }) }))} />
      )}
    </>
  )
}

export function LibraryShelf({ onAdd }: { onAdd(): void }) {
  const { library, missingSeries } = useLibrary()
  const { sources } = useSourceList()
  const [choice, change] = useLibraryChoice()
  const [finding, setFinding] = useState(false)
  const [grid, width] = useWidth<HTMLDivElement>()

  const works = useMemo(
    () => library.series.filter(isShelved).map((series) => factsOf(series, library)),
    [library.series, library.progress, library.read] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const many = works.length > A_HANDFUL
  const searching = many || finding || choice.query !== ''

  // Typing stays quick on a slow PC: the covers follow when there is time.
  const query = useDeferredValue(choice.query)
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
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      find()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [find])

  const parts = { choice, change }
  const mixed = works.some((work) => work.kind !== works[0].kind)
  return (
    <section className={`library${choice.query || kind || shelf ? ' is-narrowed' : ''}`} aria-labelledby="library-title">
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
      <div className="works" id="collection" ref={grid} style={{ '--cols': shelfColumns(works.length + (many ? 0 : 1), width) } as React.CSSProperties}>
        {covers.map((work) => (
          <SeriesCard
            key={work.series.id} work={work} showKind={mixed} missing={missingSeries.has(work.series.id)}
            site={work.series.web && sources.length > 0 ? sourceName(sources, work.series.web.sourceId) : null}
          />
        ))}
        {!many && !query && (
          <button type="button" className="add-card" id="add" onClick={onAdd} data-focus-key="add">
            <span className="add-icon" aria-hidden="true">+</span>
            <strong>Add</strong>
            <small>Folders, CBZ, CBR, PDF, or books</small>
          </button>
        )}
      </div>
      {works.length > 0 && shown.length === 0 && (
        <div className="source-state" role="status">
          <p className="source-state-title">{query ? 'Nothing is called that' : 'Nothing here now'}</p>
          <p className="source-state-text">{query ? <>No work here is named like “<bdi>{query}</bdi>”.</> : 'Works come to this shelf by themselves.'}</p>
          <button type="button" className="reader-control" onClick={() => change({ query: '', shelf: null, kind: null })}>Show the whole library</button>
        </div>
      )}
    </section>
  )
}

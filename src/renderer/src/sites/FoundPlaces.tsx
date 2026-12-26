/** Where the work is, by language: a line for each site that has it, and for the next ones that are still being asked. */
import { memo, useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { languageName } from '../../../shared/languages'
import type { SourceId, SourceInfo } from '../../../shared/sources'
import type { Place } from './chapters-there'
import { glide } from './glide'
import { shortName, silentNames } from './names'
import { SiteLine } from './SiteLine'

export interface LanguageColumn {
  language: string
  places: readonly Place[]
  /** Sites in this language that have not said yet whether they have it. */
  looking: readonly SourceInfo[]
  /** Sites in this language that did not answer. */
  silent: readonly SourceInfo[]
}
interface Props {
  columns: readonly LanguageColumn[]
  last: number
  /** The chapter the reader is in, and how much of it is read. */
  place: { number: number; inside: number } | null
  home: SourceId | null
  /** So many lines have room: when a site turns out not to have it, what stands below stays where it is. */
  room: number
  onOpen(place: Place): void
  /** Asks the silent ones once more; undefined while others are still being asked. */
  onAgain?(): void
  /** All lines are shown, also of a work that half of the sites have. */
  all: boolean
  onAll(): void
}

/** With more lines than this the last ones stand behind one: the fullest come first. */
const MOST = 8
const shownOf = (places: readonly Place[], all: boolean): readonly Place[] => (all || places.length <= MOST ? places : places.slice(0, MOST - 1))
export const linesIn = ({ places, looking, silent }: LanguageColumn, all: boolean): number =>
  Math.max(1, (all ? places.length : Math.min(places.length, MOST)) + looking.length + Number(silent.length > 0))
const headingOf = (language: string): string => `In ${languageName(language)}`

/** The sites that did not answer share one line: nobody can say whether they have the work. */
function SilentLine({ silent, onAgain }: { silent: readonly SourceInfo[]; onAgain?(): void }) {
  const inside = <><b><bdi>{silentNames(silent)}</bdi></b><em>No answer{onAgain && <small>Ask again</small>}</em></>
  return onAgain
    ? <button type="button" className="found-line is-silent is-many" data-testid="search-again" data-focus-key="found-again" onClick={onAgain}>{inside}</button>
    : <div className="found-line is-silent is-many">{inside}</div>
}

/** The height of a line in styles/found.css. */
const LINE = 47
/** The lines of sites that have it, in one column: when their order changes, they glide to their places. */
function useLineOrder(places: readonly Place[]) {
  const box = useRef<HTMLDivElement>(null), before = useRef<readonly string[]>([])
  const urls = places.map(({ url }) => url), order = urls.join('\n')
  useLayoutEffect(() => {
    const old = before.current, lines = box.current!.children
    before.current = urls
    if (old.length === urls.length) urls.forEach((url, at) => { const was = old.indexOf(url); if (was >= 0) glide(lines[at], { y: (was - at) * LINE }) })
  }, [order]) // eslint-disable-line react-hooks/exhaustive-deps
  return box
}
function Lines({ column: { language, places, looking, silent }, last, place, home, onOpen, onAgain, all, onAll }: Omit<Props, 'columns' | 'room'> & { column: LanguageColumn }) {
  const box = useLineOrder(places), shown = shownOf(places, all), opened = useRef(-1)
  // The line that was pressed is gone: the first one it opened is next.
  useEffect(() => {
    if (all && opened.current >= 0) (box.current!.children[opened.current] as HTMLElement).focus({ preventScroll: true })
    opened.current = -1
  }, [all, box])
  return (
    <div className="found-lines" ref={box}>
      {shown.map((one) => (
        <SiteLine
          key={one.url} name={shortName(one.site.name)} language={one.language && one.language !== language ? languageName(one.language) : undefined} state={one.state} stock={one.stock} last={last} place={place} isHome={one.site.id === home}
          focusKey={`found-${one.url}`} testId="found-place" onOpen={() => onOpen(one)}
        />
      ))}
      {shown.length < places.length && <button type="button" className="found-line is-many" data-testid="found-more" onClick={() => { opened.current = shown.length; onAll() }}><b>{places.length - shown.length} more sites</b></button>}
      {looking.map((site) => <SiteLine key={site.id} name={shortName(site.name)} state="looking" last={last} testId="found-looking" />)}
      {silent.length > 0 && <SilentLine silent={silent} onAgain={onAgain} />}
      {!places.length && !looking.length && !silent.length && <p className="found-nowhere">Not found</p>}
    </div>
  )
}

export const FoundPlaces = memo(function FoundPlaces({ columns, room, ...lines }: Props) {
  // One language has both halves of the page.
  const alone = columns.length === 1
  return (
    <div className={`found-places${alone ? ' is-one' : ''}`} style={{ '--room': alone ? Math.ceil(room / 2) : room } as CSSProperties}>
      {columns.map((column) => (
        <section key={column.language} aria-label={headingOf(column.language)} data-language={column.language}>
          <h3>{headingOf(column.language)}</h3>
          <Lines column={column} {...lines} />
        </section>
      ))}
    </div>
  )
})

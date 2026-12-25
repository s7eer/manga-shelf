/** What a search in the calendar found: the best match large with everything about it, the others as covers with their sentence. */
import type { Day } from '../../../shared/calendar/days'
import { plural } from '../components/common'
import { WorkBones } from '../components/WorkCard'
import { planGrid } from '../sites/grid-plan'
import { tellApart, type Entry } from './calendar-days'
import { CalendarCard } from './DayRow'
import { WorkDetails } from './WorkDetails'

/** How far a search has come. */
export type SearchState = { kind: 'typing' | 'asking' | 'done' } | { kind: 'failed'; offline: boolean }

interface Props {
  words: string
  entries: Entry[]
  state: SearchState
  today: Day
  width: number
  onOpen(entry: Entry): void
  onAsk(): void
  onClear(): void
}
/** Covers beside the best one. */
const MOST = 24

export function FoundOnCalendar({ words, entries, state, today, width, onOpen, onAsk, onClear }: Props) {
  const [best, ...others] = entries
  const { columns } = planGrid(others.length, others.length, width, false, false)
  const nothing = !entries.length && state.kind !== 'asking'
  const apart = tellApart(entries)
  const say = {
    typing: entries.length ? 'Not the one?' : '',
    asking: 'Asking AniList', done: entries.length ? `${plural(entries.length, 'work')} found` : '',
    failed: ''
  }[state.kind]
  return (
    <div className="cal-found" data-testid="cal-found">
      {best && <section className="best cal-best" aria-labelledby="cal-work-title" data-testid="cal-best"><WorkDetails entry={best} today={today} titleId="cal-work-title" apart={apart.get(best.key)} /></section>}
      <p className="micro" role="status" data-testid="cal-search-status">
        {state.kind === 'failed' ? `AniList ${state.offline ? 'could not be reached' : 'did not answer'}.` : say}
        {(state.kind === 'failed' || (state.kind === 'typing' && entries.length > 0)) && <> <button type="button" className="link-button" data-testid="ask-anilist" onClick={onAsk}>{state.kind === 'typing' ? 'Search AniList' : 'Try again'}</button></>}
      </p>
      {others.length > 0 && (
        <section className="section" aria-label="Also found">
          <div className="works" style={{ '--cols': columns } as React.CSSProperties}>
            {others.slice(0, MOST).map((entry) => <CalendarCard key={entry.key} entry={entry} day={apart.get(entry.key)} line={!entry.when ? 'In your library' : entry.when.state === 'unasked' ? 'Press to look for its day' : entry.when.text} onOpen={onOpen} />)}
          </div>
        </section>
      )}
      {!entries.length && state.kind === 'asking' && <WorkBones count={columns} columns={columns} large={false} />}
      {nothing && (
        <div className="source-state" data-testid="cal-nothing">
          {/* Until AniList has answered, only what is known here was looked through. */}
          <p className="source-state-title">{state.kind === 'done' ? 'Nothing was found for' : 'Nothing here is called'} “<bdi>{words}</bdi>”</p>
          {state.kind === 'done' && <p className="source-state-text">Try its English or Japanese name.</p>}
          {state.kind === 'typing' ? <button type="button" className="reader-control" onClick={onAsk}>Search AniList</button> : <button type="button" className="reader-control" onClick={onClear}>Clear the search</button>}
        </div>
      )}
    </div>
  )
}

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
    typing: 'From what is known here. Not the one you meant?',
    asking: 'Asking AniList', done: entries.length ? `${plural(entries.length, 'work')} found` : '',
    failed: ''
  }[state.kind]
  return (
    <div className="cal-found" data-testid="cal-found">
      {best && <section className="best cal-best" aria-labelledby="cal-work-title" data-testid="cal-best"><WorkDetails entry={best} today={today} titleId="cal-work-title" apart={apart.get(best.key)} /></section>}
      <p className="micro" role="status" data-testid="cal-search-status">
        {state.kind === 'failed' ? `AniList ${state.offline ? 'could not be reached' : 'did not answer'}, so this is only what is known here.` : say}
        {(state.kind === 'failed' || state.kind === 'typing') && <> <button type="button" className="link-button" data-testid="ask-anilist" onClick={onAsk}>{state.kind === 'typing' ? 'Look through all of AniList' : 'Try again'}</button></>}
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
          <p className="source-state-title">{state.kind === 'typing' ? 'Not among what is known here' : <>Nothing was found for “<bdi>{words}</bdi>”</>}</p>
          <p className="source-state-text">{state.kind === 'typing'
            ? <>Your library and the famous works have nothing named like “<bdi>{words}</bdi>”. AniList may know it.</>
            : 'Try its English or Japanese name, or fewer words of it. Some works are not on AniList at all.'}</p>
          {state.kind === 'typing' ? <button type="button" className="reader-control" onClick={onAsk}>Ask AniList</button> : <button type="button" className="reader-control" onClick={onClear}>Clear the search</button>}
        </div>
      )}
    </div>
  )
}

/** Calendar: when the next chapters come. The person's own works, then the next two weeks by day with the most famous ones, and a search for any other. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { dayHere, dayWords } from '../../../shared/calendar/days'
import type { CalendarWork } from '../../../shared/calendar/work'
import { calendarPage, foldedYours, isWorthAsking, searchCalendar, type Entry } from '../calendar/calendar-days'
import { CalendarSearch } from '../calendar/CalendarSearch'
import { CalendarCard, DayBones, DayRow } from '../calendar/DayRow'
import { FoundOnCalendar, type SearchState } from '../calendar/FoundWorks'
import { Origins } from '../calendar/Origins'
import { fromMetadata, type OwnWork } from '../calendar/own-works'
import { useOwnWorks } from '../calendar/useOwnWorks'
import { OwnTile } from '../calendar/OwnTile'
import { japanHour, WorkSheet } from '../calendar/WorkDetails'
import { Icon } from '../components/icons'
import { useMissingArt } from '../home/key-art'
import { useNow } from '../home/useNow'
import { planGrid } from '../sites/grid-plan'
import { useWidth } from '../sites/useWidth'
import { lookAtCalendar, readCalendar, useCalendarSnapshot } from '../state/calendar'
import { hasBackend } from '../state/library'
import { useNav } from '../state/nav'
import { useNetworkReturn } from '../state/network'
import { useReminders } from '../state/reminders'

/** Of what a search found, so many running works are looked up at once; the others when they are pressed. */
const LOOK_UP = 5

/** What was on screen last: opening a work and coming back lands on the same search. */
let last: { words: string; state: SearchState; found: number[] } = { words: '', state: { kind: 'typing' }, found: [] }

/** What the library itself knows of its works from AniList: enough for one that is finished. */
const library = (own: OwnWork) => (own.series?.anilist ? fromMetadata(own.series.anilist) : null)

/** The time the page is drawn for. At 18:00 what was ahead is there: it moves on by itself too. */
function useClock(): number {
  const looked = useNow()
  const [beat, setBeat] = useState(looked)
  useEffect(() => { const timer = window.setInterval(() => setBeat(Date.now()), 5 * 60_000); return () => window.clearInterval(timer) }, [])
  return Math.max(looked, beat)
}

export function CalendarView() {
  const { navigate } = useNav()
  const snapshot = useCalendarSnapshot()
  const now = useClock()
  const today = dayHere(now)
  const [box, width] = useWidth<HTMLDivElement>()
  /** The famous works come first: a library of strangers would hold them up. */
  const own = useOwnWorks(!!snapshot?.famous.length && snapshot.allowed)
  const { reminders, isOn } = useReminders()
  const [search, setSearch] = useState(last)
  const [opened, setOpened] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const run = useRef(0)
  useEffect(() => { last = search }, [search])

  // From the disk at once, then what is due from the network.
  const ids = [...new Set([...own.flatMap((work) => (work.id !== null && (work.kept || work.series?.anilist) ? [work.id] : [])), ...reminders.map(({ id }) => id)])]
  const mine = ids.join(' ')
  const [read, setRead] = useState(false)
  useEffect(() => {
    let gone = false
    // Once it is being asked for, the page knows whether something is on its way.
    void readCalendar(ids).then(() => (gone ? undefined : lookAtCalendar({ works: ids, famous: true }))).then(() => { if (!gone) setRead(true) })
    return () => { gone = true }
  }, [mine, today]) // eslint-disable-line react-hooks/exhaustive-deps
  useNetworkReturn(!!snapshot?.offline, () => void lookAtCalendar({ works: ids, famous: true }))

  const page = useMemo(() => (snapshot ? calendarPage(snapshot, own, reminders, now) : null), [snapshot, own, reminders, now])
  const yours = page && !all ? foldedYours(page.yours, isOn) : page?.yours ?? []
  const { words, state, found } = search
  /** The most famous works of any state. Read when somebody begins to type: nothing else needs them. */
  const [heard, setHeard] = useState<CalendarWork[]>([])
  const isSearching = !!words.trim()
  useEffect(() => { if (isSearching && hasBackend()) void window.mangaShelf.getKnownWorks().then(setHeard, () => undefined) }, [isSearching, !snapshot?.asking])
  const results = useMemo(() => searchCalendar(words, { snapshot, own, library, known: heard, found }, now), [words, snapshot, own, heard, found, now])
  useMissingArt(useMemo(() => (page ? foldedYours(page.yours, () => false) : []).flatMap(({ own: work }) => work?.series ?? []), [page]))
  const ask = async (text: string): Promise<void> => {
    if (!text) { setSearch({ words: '', state: { kind: 'typing' }, found: [] }); return }
    const turn = ++run.current
    setSearch({ words: text, state: { kind: 'asking' }, found: [] })
    window.scrollTo(0, 0)
    const answer = await window.mangaShelf.findCalendarWorks(text).catch(() => null)
    if (turn !== run.current) return
    setSearch({ words: text, state: answer?.ok ? { kind: 'done' } : { kind: 'failed', offline: answer?.error === 'offline' }, found: answer?.ok ? answer.value : [] })
  }
  const type = (text: string): void => { run.current++; setSearch({ words: text, state: { kind: 'typing' }, found: [] }) }

  // Somebody left while AniList was asked, and came back.
  useEffect(() => { if (search.state.kind === 'asking') void ask(search.words) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // The days of what was found: somebody asked for them, so also while looking up by itself is switched off.
  const strangers = state.kind === 'done' ? results.slice(0, 12).filter(isWorthAsking).slice(0, LOOK_UP).map(({ work }) => work!.id).join(' ') : ''
  useEffect(() => { if (strangers) void lookAtCalendar({ works: strangers.split(' ').map(Number), famous: false, byHand: true }) }, [strangers])
  if (!hasBackend()) return <p className="boot-status">The calendar needs the desktop app.</p>

  const open = (entry: Entry): void => {
    if (entry.own) { navigate(entry.own.route, { focusKey: `cal-${entry.key}` }); return }
    setOpened(entry.key)
    if (entry.work && isWorthAsking(entry)) void lookAtCalendar({ works: [entry.work.id], famous: false, byHand: true })
  }
  const everything = [...results, ...(page ? [...page.yours, ...page.days.flatMap(({ entries }) => entries), ...page.later, ...page.coming] : [])]
  const sheet = opened ? everything.find(({ key }) => key === opened) ?? null : null

  const hour = japanHour(now)
  const nothing = read && snapshot && !snapshot.famous.length && !snapshot.asking
  const loading = !nothing && !snapshot?.famous.length
  const { columns } = planGrid(12, 12, width, false, false)
  // Beside the number of the day, as styles/calendar.css sets it; in a narrow window the covers stand under it.
  const shelf = width > 640 ? width - Math.min(230, Math.max(164, width * 0.16)) - 24 : width
  return (
    <div className="cal" ref={box}>
      <div className="sites-top">
        <h2 className="section-title" id="calendar-title">Calendar</h2>
        <CalendarSearch words={words} onType={type} onSearch={(text) => void ask(text)} />
      </div>

      {words.trim() ? (
        <FoundOnCalendar words={words.trim()} entries={results} state={state} today={today} width={width} onOpen={open} onAsk={() => void ask(words.trim())} onClear={() => type('')} />
      ) : (
        <>
          {page && page.yours.length > 0 && (
            <section className="cal-yours" aria-labelledby="yours-title">
              <div className="section-top">
                <h3 id="yours-title">Yours</h3>
                <p className="micro cal-note" data-testid="reminder-note"><Icon name="bell" size={14} />The bell reminds you of a work while Manga Shelf is open, or when you open it next.</p>
              </div>
              <div className="own-works">
                {yours.map((entry, index) => <OwnTile key={entry.key} entry={entry} today={today} turn={index} onOpen={open} />)}
              </div>
              {(all || yours.length < page.yours.length) && <button type="button" className="reader-control small cal-all" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${page.yours.length}`}</button>}
            </section>
          )}

          {loading && <DayBones width={shelf} reading={snapshot?.asking ?? null} />}
          {nothing && (
            <div className="source-state" data-testid="cal-empty">
              <p className="source-state-title">{snapshot.allowed ? 'Nothing could be read yet' : 'The calendar asks for nothing by itself'}</p>
              <p className="source-state-text">{snapshot.allowed
                ? snapshot.offline ? 'You seem to be offline, and the calendar was not read on this PC before. It is asked again when the connection is back.' : 'AniList did not send its list of famous works, and the calendar begins with that one.'
                : '“Look up new series online” is switched off in Settings. You can still search, or have it looked up once.'}</p>
              <button type="button" className="reader-control" data-testid="look-now" onClick={() => void lookAtCalendar({ works: ids, famous: true, byHand: true })}>{snapshot.allowed ? 'Try again' : 'Look it up now'}</button>
            </div>
          )}

          {page && snapshot!.famous.length > 0 && (
            <section className="section cal-days" aria-labelledby="days-title">
              <div className="section-top">
                <h3 id="days-title">The next two weeks</h3>
                <p className="micro">{snapshot!.asking ? <span data-testid="cal-reading">Reading, {snapshot!.asking.done} of {snapshot!.asking.total}</span> : <>{hour ? `By your clock: a day in Japan begins here at ${hour} the day before. ` : ''}A magazine can come out without your work in it.</>}</p>
              </div>
              {page.days.map(({ day, entries }) => <DayRow key={day} day={day} entries={entries} now={now} width={shelf} onOpen={open} />)}
            </section>
          )}
          {page && page.later.length > 0 && (
            <section className="section" aria-labelledby="later-title">
              <div className="section-top"><h3 id="later-title">Later</h3><p className="micro">After the two weeks: mostly magazines that come once a month.</p></div>
              <div className="works" style={{ '--cols': columns } as React.CSSProperties}>{page.later.slice(0, columns * 2).map((entry) => <CalendarCard key={entry.key} entry={entry} day={dayWords(entry.when!.day!, today)} line={entry.when!.short} onOpen={open} />)}</div>
            </section>
          )}
          {page && page.coming.length > 0 && (
            <section className="section" aria-labelledby="coming-title">
              <div className="section-top"><h3 id="coming-title">New works on their way</h3><p className="micro">The most awaited ones on AniList.</p></div>
              <div className="works" style={{ '--cols': columns } as React.CSSProperties}>{page.coming.slice(0, columns).map((entry) => <CalendarCard key={entry.key} entry={entry} line={entry.when!.short} onOpen={open} />)}</div>
            </section>
          )}
          {snapshot && <Origins snapshot={snapshot} now={now} onLook={() => void lookAtCalendar({ works: ids, famous: true, byHand: true })} />}
        </>
      )}
      <WorkSheet entry={sheet} today={today} onClose={() => setOpened(null)} />
    </div>
  )
}

/** One day: its number, and the covers of what comes on it standing on the same floor, large to small. */
import { aheadWords, clockHere, dayHere, dayWords, monthName, weekdayName, type Day } from '../../../shared/calendar/days'
import { cssVars, plural } from '../components/common'
import { COVER } from '../components/SitePicture'
import { WorkCard } from '../components/WorkCard'
import { webImageSrc } from '../state/sources'
import type { Entry } from './calendar-days'
import { RemindButton } from './RemindButton'
import { rowOf } from './row-plan'

/** A cover with its name, why it stands here, and its bell. */
export function CalendarCard({ entry, day, line, onOpen, size }: { entry: Entry; day?: string; line: string; onOpen(entry: Entry): void; size?: number }) {
  return (
    <div className="cal-card" style={size ? cssVars({ '--wide': `${size}px` }) : undefined} data-testid="cal-card" data-work={entry.key}>
      <WorkCard title={entry.title} thumbnail={entry.work?.cover ?? entry.own?.thumbnail ?? null} focusKey={`cal-${entry.key}`} mark={entry.own && <span className="mark">Yours</span>} onOpen={() => onOpen(entry)}>
        <span className="cal-line">{day && <b>{day}</b>}{line}</span>
      </WorkCard>
      <RemindButton entry={entry} corner />
    </div>
  )
}

/** The shape of the days while they are on their way for the first time. */
export function DayBones({ width, reading }: { width: number; reading: { done: number; total: number } | null }) {
  return (
    <section className="section cal-days" role="status" aria-label="Loading">
      <div className="section-top"><h3>The next two weeks</h3><p className="micro">{reading?.total ? `Reading, ${reading.done} of ${reading.total}` : 'Reading'}</p></div>
      {[7, 5, 6].map((count, row) => (
        <div key={row} className="cal-day" aria-hidden="true">
          <span className="cal-date"><i className="bone" /><small /></span>
          <span className="cal-shelf">{rowOf(count, width).sizes.map((size, index) => <span key={index} className="cal-card bone-work" style={cssVars({ '--wide': `${size}px` })}><i className="bone" /><i className="bone" /></span>)}</span>
        </div>
      ))}
    </section>
  )
}

interface Props {
  day: Day
  entries: Entry[]
  now: number
  width: number
  /** The famous works are among them. Without AniList's list they are not. */
  hasFamous: boolean
  /** All of them are shown, not only one row. */
  whole: boolean
  onFold(): void
  onOpen(entry: Entry): void
}

export function DayRow({ day, entries, now, width, hasFamous, whole, onFold, onOpen }: Props) {
  const { sizes, shown } = rowOf(entries.length, width, whole)
  const rest = entries.length - shown
  const canFold = rest > 0 || (whole && rowOf(entries.length, width).shown < entries.length)
  const today = dayHere(now)
  const isToday = day === today
  /** What comes from Japan today is not there before this. The sites do not all begin at the same hour. */
  const still = isToday ? entries.flatMap(({ when }) => (when!.sure !== 'likely' && when!.at! > now ? [when!.at!] : [])) : []
  const from = still.length ? Math.min(...still) : null
  /** What comes today is there to be read: one looks through the number into the first cover, as on Home. */
  const through = isToday ? entries[0]?.work?.cover ?? null : null
  const ahead = aheadWords(day, today)
  return (
    <section className="cal-day" aria-labelledby={`day-${day}`} data-testid="cal-day" data-day={day}>
      <h4 className="cal-date" id={`day-${day}`}>
        <span className="sr-only">{dayWords(day, today)}</span>
        <b aria-hidden="true">{ahead ? weekdayName(day) : dayWords(day, today)}</b>
        <span className={`cal-no${through ? ' is-open' : ''}`} aria-hidden="true" style={through ? cssVars({ '--art': `url("${webImageSrc(through, COVER.card)}")` }) : undefined}>{Number(day.slice(8))}</span>
        <small aria-hidden="true">{ahead ? '' : `${weekdayName(day)}, `}{monthName(day)}<br />{from ? `Magazines from ${clockHere(from)}` : ahead}</small>
      </h4>
      <div className="cal-shelf">
        {entries.slice(0, shown).map((entry, index) => <CalendarCard key={entry.key} entry={entry} line={entry.when!.short} onOpen={onOpen} size={sizes[index]} />)}
        {!entries.length && <p className="cal-nothing">None of {hasFamous ? 'the famous works' : 'your works'} comes out today.</p>}
        {canFold && (
          <button type="button" className="cal-more" aria-expanded={whole} aria-label={whole ? 'Show fewer' : `Show ${plural(rest, 'more work')}`} onClick={onFold}>{whole ? 'Fewer' : <><b>+{rest}</b>more</>}</button>
        )}
      </div>
    </section>
  )
}

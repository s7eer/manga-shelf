/** A day as the calendar prints it: its number large, its names beside it. */
import { aheadWords, monthName, weekdayName, type Day } from '../../../shared/calendar/days'

export function DateNumber({ day, today }: { day: Day; today: Day }) {
  return (
    <span className="date-number" aria-hidden="true" data-testid="date-number">
      <b>{Number(day.slice(8))}</b>
      <span><strong>{day === today ? 'Today' : weekdayName(day)}</strong>{monthName(day)}<small>{aheadWords(day, today)}</small></span>
    </span>
  )
}

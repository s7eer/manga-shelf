/** The switch that asks to be told of a work's next chapter: a plate with words, or a small bell on the corner of a cover. */
import type { When } from '../../../shared/calendar/when'
import { Icon } from '../components/icons'
import { useCalendarSnapshot } from '../state/calendar'
import { useReminders } from '../state/reminders'
import type { Entry } from './calendar-days'

/** Nothing comes any more after these. */
const isOver = (when: When | null): boolean => when?.state === 'finished' || when?.state === 'stopped'

/** Only MangaUpdates could tell of a chapter of this one, and nobody asks there. `allowed`: the app may ask by itself. */
export const isDeaf = ({ when, site }: Entry, allowed: boolean): boolean => !allowed && !site && when?.state !== 'day' && !when?.at

/** What being reminded means for this work, in one line. The app tells nothing while it is closed. */
export function remindWords(entry: Entry, allowed: boolean): string {
  const { when, site } = entry
  if (isDeaf(entry, allowed)) return 'Needs “Look up new series online” in Settings.'
  const at = site ? 'when the chapter is on your site' : when?.state === 'day' || (when?.state === 'ahead' && when.at) ? 'on the day' : 'when a new chapter is out'
  return `You are told ${at}, or when you open Manga Shelf next.`
}

export function RemindButton({ entry, corner = false }: { entry: Entry; corner?: boolean }) {
  const { isOn, set } = useReminders()
  const allowed = useCalendarSnapshot()?.allowed ?? true
  const { work, site, title } = entry
  const on = !!work && isOn(work.id)
  // One that is on can always be switched off, also when nothing comes any more.
  if (!work || (!on && isOver(entry.when))) return null
  /** The name of the switch. Whether it is on the switch says itself. */
  const words = `Remind me of ${title}`
  const press = () => set({ id: work.id, title, cover: work.cover, ...(site ? { site } : {}), last: entry.when?.last }, !on)
  return corner ? (
    <button type="button" role="switch" className="bell" aria-checked={on} aria-label={words} title={on ? 'Reminder on' : 'Remind me'} data-testid="remind" onClick={press}>
      <Icon name="bell" size={16} />
    </button>
  ) : (
    <button type="button" role="switch" className="reader-control small remind" aria-checked={on} aria-label={words} title={remindWords(entry, allowed)} data-testid="remind" onClick={press}>
      <Icon name="bell" size={16} />{on ? 'Reminder on' : 'Remind me'}
    </button>
  )
}

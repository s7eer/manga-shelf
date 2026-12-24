/** The switch that asks to be told of a work's next chapter: a plate with words, or a small bell on the corner of a cover. */
import type { When } from '../../../shared/calendar/when'
import { Icon } from '../components/icons'
import { useCalendarSnapshot } from '../state/calendar'
import { readsOnSite, useReminders } from '../state/reminders'
import type { Entry } from './calendar-days'

/** Nothing comes any more after these. */
const isOver = (when: When | null): boolean => when?.state === 'finished' || when?.state === 'stopped'

/** What being reminded means for this work, in one line. The app tells nothing while it is closed. `allowed`: it may ask by itself. */
export function remindWords({ when, own }: Entry, allowed: boolean): string {
  // Only MangaUpdates could tell of a chapter of this one, and nobody asks there.
  if (!allowed && !readsOnSite(own) && when?.state !== 'day' && !when?.at) return '“Look up new series online” is switched off, so the app does not hear of new chapters of this work.'
  const at = readsOnSite(own) ? 'when the chapter is on your site' : when?.state === 'day' || (when?.state === 'ahead' && when.at) ? 'on the day' : 'when a new chapter is out'
  return `You are told ${at}, or when you open Manga Shelf next.`
}

export function RemindButton({ entry, corner = false }: { entry: Entry; corner?: boolean }) {
  const { isOn, set } = useReminders()
  const allowed = useCalendarSnapshot()?.allowed ?? true
  const { work, own, title } = entry
  const on = !!work && isOn(work.id)
  // One that is on can always be switched off, also when nothing comes any more.
  if (!work || (!on && isOver(entry.when))) return null
  /** The name of the switch. Whether it is on the switch says itself. */
  const words = `Remind me of ${title}`
  const press = () => set({ id: work.id, title, cover: work.cover, ...(readsOnSite(own) ? { site: own!.site!.url } : {}), last: entry.when?.last }, !on)
  return corner ? (
    <button type="button" role="switch" className="bell" aria-checked={on} aria-label={words} title={on ? 'You will be told. Press to switch it off' : `Remind me. ${remindWords(entry, allowed)}`} data-testid="remind" onClick={press}>
      <Icon name="bell" size={16} />
    </button>
  ) : (
    <button type="button" role="switch" className="reader-control small remind" aria-checked={on} aria-label={words} title={remindWords(entry, allowed)} data-testid="remind" onClick={press}>
      <Icon name="bell" size={16} />{on ? 'Reminder on' : 'Remind me'}
    </button>
  )
}

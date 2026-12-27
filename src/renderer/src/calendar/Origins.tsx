/** At the foot of the calendar: how fresh its days are, and who did not answer. Where they come from is said in Settings, About. */
import type { CalendarSnapshot } from '../../../shared/calendar/api'
import { agoText } from '../../../shared/new-chapters'
import { useOnline } from '../sites/useOnline'

/** Places named before "and 4 more". */
const NAMED = 3

export function Origins({ snapshot, now, onLook }: { snapshot: CalendarSnapshot; now: number; onLook(): void }) {
  const { asking, silent, offline, lookedAt, allowed } = snapshot
  const online = useOnline()
  // How far it has read stands over the days.
  const state = asking ? ''
    : offline ? `You seem to be offline.${lookedAt ? ` What is shown here was read ${agoText(lookedAt, now)}.` : ''}`
    : !allowed ? '“Look up new series online” is off.'
    : lookedAt ? `Looked ${agoText(lookedAt, now)}.` : ''
  return (
    <section className="cal-origins" aria-label="How fresh the days are">
      <p className="micro" role="status" data-testid="cal-status">
        {state}
        {!asking && silent.length > 0 && !offline && <> <span title={silent.join(', ')} data-testid="cal-silent">No answer from {silent.slice(0, NAMED).join(', ')}{silent.length > NAMED && ` and ${silent.length - NAMED} more`}.</span></>}
        {!asking && (!allowed || (online && (offline || silent.length > 0))) && <> <button type="button" className="link-button" onClick={onLook}>{allowed ? 'Try again' : 'Look now'}</button></>}
      </p>
    </section>
  )
}

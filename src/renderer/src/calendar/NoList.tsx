/** In place of the famous works, when there are none: nobody was asked, or AniList did not send its list. */
import type { CalendarSnapshot } from '../../../shared/calendar/api'
import { useOnline } from '../sites/useOnline'

/** `hasOwn`: the person's own works stand on the page all the same. */
export function NoList({ snapshot: { allowed, offline }, hasOwn, onLook }: { snapshot: CalendarSnapshot; hasOwn: boolean; onLook(): void }) {
  const online = useOnline()
  return (
    <div className="source-state" data-testid="cal-empty">
      <p className="source-state-title">{!allowed ? '“Look up new series online” is off' : hasOwn ? 'Popular series could not be loaded yet' : 'Could not load anything yet'}</p>
      {allowed && <p className="source-state-text">{offline ? `You seem to be offline.${online ? '' : ' This page loads by itself once you are back online.'}` : 'AniList did not answer.'}</p>}
      {(!allowed || online) && <button type="button" className="reader-control" data-testid="look-now" onClick={onLook}>{allowed ? 'Try again' : 'Look it up now'}</button>}
    </div>
  )
}

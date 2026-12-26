/** "Remind me" on the page of a work in the library. */
import { useEffect, useMemo } from 'react'
import { whenOf } from '../../../shared/calendar/when'
import type { Series } from '../../../shared/types'
import type { Entry } from '../calendar/calendar-days'
import { fromMetadata, ownWorks } from '../calendar/own-works'
import { RemindButton } from '../calendar/RemindButton'
import { readCalendar, useCalendarSnapshot } from '../state/calendar'
import { useLibrary } from '../state/library'
import { useReminders } from '../state/reminders'

const OVER = new Set(['FINISHED', 'CANCELLED'])

/** What the library has from AniList is enough for the button to be there at once; when the next chapter comes is read from the disk. */
export function RemindMe({ series }: { series: Series }) {
  const { library: { followed } } = useLibrary(), { isOn } = useReminders(), snapshot = useCalendarSnapshot(), { anilist } = series
  useEffect(() => { if (anilist) void readCalendar([anilist.id]) }, [anilist?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const entry = useMemo((): Entry | null => {
    if (!anilist) return null
    const own = ownWorks({ series: [series], followed: followed.filter(({ url }) => url === series.web?.url) }).find((work) => work.series === series) ?? null
    const work = snapshot?.works.find(({ id }) => id === anilist.id) ?? fromMetadata(anilist)
    return { key: String(anilist.id), title: series.title, work, own, when: snapshot ? whenOf(work, snapshot.pages, Date.now()) : null, site: own?.watched ? own.site!.url : null }
  }, [series, anilist, followed, snapshot])
  // One that is on can always be switched off.
  return entry && (!OVER.has(anilist!.status ?? '') || isOn(anilist!.id)) ? <RemindButton entry={entry} /> : null
}

/** Where else a work of the library is: the same lines as on its page of a site. Another site is asked for it once the page is calm. */
import { useMemo } from 'react'
import { isNovel } from '../../../shared/kinds'
import { partRead, type NextUp } from '../../../shared/next-up'
import type { Series } from '../../../shared/types'
import { chapterPageCount } from '../../../shared/variants'
import { namesOf } from '../library/work-facts'
import { lastAnywhere, lastOf } from '../site-work/chapter-line'
import { useOtherSite } from '../site-work/useOtherSite'
import { useReading } from '../site-work/useReading'
import { WhereElse } from '../site-work/WhereElse'
import { useSourceList } from '../state/sources'
import { useWorkPlaces } from '../state/work-places'
import { siteDetails } from './site-details'
import { stoppedAt } from './work-facts-line'

export function Elsewhere({ series, next }: { series: Series; next: NextUp | null }) {
  const { sourceId, url, before } = series.web!, { sources } = useSourceList()
  const work = useMemo(() => siteDetails(series), [series]), names = useMemo(() => namesOf(series), [series])
  const language = sources.find(({ id }) => id === sourceId)?.language ?? 'multi', wanted = next?.chapter.number
  const places = useWorkPlaces(sources, { sourceId, url, title: series.title, names, language, novel: isNovel(series), before, work, isAnswer: true, gone: false, ready: navigator.onLine })
  const { busy, open, dialog } = useOtherSite(url, useReading(url, work), sources, next?.step === 'start' ? null : next)
  const last = lastAnywhere(places.places.flatMap(({ has, count }) => (has ? [{ last: lastOf(has), count }] : [])))
  return (
    <div className="work-places">
      <WhereElse
        url={url} places={places} sources={sources} last={last} at={stoppedAt(series, next)} inside={next?.step === 'resume' ? partRead(next, chapterPageCount(next.chapter, next.variant)) : undefined} wish={{ language, next: Number.isFinite(wanted) ? wanted! : null }}
        readOn={url} before={before?.url} isSilent={false} unknown={null} busy={busy} isAsked={false} onChoose={(place) => void open(place)} onAlike={({ id }, item) => void open({ sourceId: id, url: item.url })}
      />
      {dialog}
    </div>
  )
}

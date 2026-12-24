/**
 * "Currently following" on the library home page: one row of cover cards for the
 * works followed on web sources (library.followed), with a "Show all" toggle when
 * more are followed than fit on the row. Each card opens the work's page; a small
 * two-step button on the cover unfollows it.
 */
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { kindOf } from '../../../shared/kinds'
import { newsDay } from '../../../shared/new-chapters'
import type { FollowedWork } from '../../../shared/sources'
import { useKindTabs } from '../library/KindTabs'
import { useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useNetworkReturn } from '../state/network'
import { shortName } from '../sites/names'
import { sourceName, useFollow, useSourceList } from '../state/sources'
import { pad, SeriesTitle } from './common'
import { SitePicture } from './SitePicture'

/** Cards shown before the row has been measured (one full row at the widest layout). */
const FALLBACK_COLUMNS = 8

/** How long the unfollow button waits for its confirming second click. */
const CONFIRM_MS = 3000

/** Columns the grid actually lays out right now (it auto-fills to the available width). */
function useGridColumns(): [(grid: HTMLUListElement | null) => void, number] {
  const [grid, setGrid] = useState<HTMLUListElement | null>(null)
  const [columns, setColumns] = useState(FALLBACK_COLUMNS)
  useLayoutEffect(() => {
    if (!grid) return
    const measure = () => {
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length
      if (tracks > 0) setColumns(tracks)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [grid])
  return [setGrid, columns]
}

/** The cover, or the title set on a dark panel when there is no image or it fails to load. */
function FollowingCover({ work }: { work: FollowedWork }) {
  const [failed, setFailed] = useState(false)
  useNetworkReturn(failed, () => setFailed(false))
  const showImage = !!work.thumbnail && !failed
  return (
    <span className={`following-cover${showImage ? '' : ' is-fallback'}`} aria-hidden="true">
      {showImage ? (
        <SitePicture url={work.thumbnail!} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="following-fallback" dir="auto"><SeriesTitle title={work.title} /></span>
      )}
    </span>
  )
}

/** Unfollow in two clicks: the first arms it ("Unfollow?"), the second within a few seconds confirms. */
function UnfollowButton({ work }: { work: FollowedWork }) {
  const { unfollow } = useFollow()
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [armed])
  return (
    <button
      type="button"
      className={`following-unfollow${armed ? ' is-armed' : ''}`}
      aria-label={armed ? `Confirm: stop following ${work.title}` : `Unfollow ${work.title}`}
      title={armed ? 'Click again to unfollow' : 'Unfollow'}
      data-testid="following-unfollow"
      onClick={() => (armed ? unfollow(work.url) : setArmed(true))}
      onBlur={() => setArmed(false)}
    >
      {armed ? 'Unfollow?' : <span aria-hidden="true">&#215;</span>}
    </button>
  )
}

/** One followed work; opens its page on the source it was followed from. */
function FollowingCard({ work, sourceName, fresh }: { work: FollowedWork; sourceName: string; fresh: number }) {
  const { navigate } = useNav()
  return (
    <li className="following-card-wrap">
      <button
        type="button"
        className="recent-item following-card"
        data-focus-key={`following-${work.url}`}
        title={`${work.title} — ${sourceName}`}
        onClick={() => navigate({ name: 'source-manga', sourceId: work.sourceId, url: work.url })}
      >
        <FollowingCover work={work} />
        {fresh > 0 && <span className="mark is-new">{fresh} new</span>}
        <span className="following-info">
          <span className="recent-name following-name" dir="auto"><SeriesTitle title={work.title} /></span>
          <span className="following-source" dir="auto">{shortName(sourceName)}</span>
        </span>
      </button>
      <UnfollowButton work={work} />
    </li>
  )
}

/** The whole section; renders nothing while no work is followed. */
export function FollowingStrip() {
  const { followed } = useFollow()
  const { library } = useLibrary()
  const { sources } = useSourceList()
  const [expanded, setExpanded] = useState(false)
  const [gridRef, columns] = useGridColumns()
  const { shown, tabs } = useKindTabs('following', followed, (work) => {
    const series = library.series.find((entry) => entry.web?.url === work.url)
    return series?.workKind ? kindOf(series) : work.kind ?? 'manga'
  })
  const { news } = library
  const waiting = useMemo(() => {
    const counts = new Map<string, number>()
    for (const entry of news) if (!entry.opened && newsDay(entry, Date.now())) counts.set(entry.work, (counts.get(entry.work) ?? 0) + 1)
    return counts
  }, [news])
  if (followed.length === 0) return null
  const sourceNameOf = (id: string): string => sourceName(sources, id)
  const overflow = shown.length > columns
  const visible = expanded || !overflow ? shown : shown.slice(0, columns)
  return (
    <section className="recent following" aria-labelledby="following-title">
      <div className="following-head">
        <h2 className="eyebrow recent-title" id="following-title">Currently following</h2>
        <span className="micro following-count">{pad(followed.length)} {followed.length === 1 ? 'work' : 'works'}</span>
        {tabs}
        {overflow && (
          <button
            type="button"
            className="following-toggle"
            aria-expanded={expanded}
            aria-controls="following-row"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show fewer' : `Show all ${shown.length}`}
          </button>
        )}
      </div>
      <ul className="following-row" id="following-row" ref={gridRef}>
        {visible.map((work) => (
          <FollowingCard key={work.url} work={work} sourceName={sourceNameOf(work.sourceId)} fresh={waiting.get(work.url) ?? 0} />
        ))}
      </ul>
    </section>
  )
}

import { useRef, type PointerEvent } from 'react'
import type { Series } from '../../../shared/types'
import { useLibrary, volumesOf } from '../state/library'
import { useNav } from '../state/nav'
import { prefersReducedMotion } from '../state/motion'
import { Cover, plural } from './common'
import { Icon } from './icons'
import { sourceName, useSourceList } from '../state/sources'
import { MissingFolder } from './MissingFolder'

export function SeriesCard({ series }: { series: Series }) {
  const { navigate } = useNav()
  const { missingSeries } = useLibrary()
  const ref = useRef<HTMLButtonElement>(null)
  const { sources } = useSourceList()
  const volumes = volumesOf(series)
  const missing = missingSeries.has(series.id)
  const newCount = series.newChapters?.length ?? 0

  const tilt = (event: PointerEvent<HTMLButtonElement>) => {
    const button = ref.current
    if (!button || event.pointerType !== 'mouse' || prefersReducedMotion()) return
    const box = button.getBoundingClientRect()
    button.style.setProperty('--rx', `${(0.5 - (event.clientY - box.top) / box.height) * 12}deg`)
    button.style.setProperty('--ry', `${((event.clientX - box.left) / box.width - 0.5) * 13}deg`)
  }
  const reset = () => {
    ref.current?.style.removeProperty('--rx')
    ref.current?.style.removeProperty('--ry')
  }

  return (
    <div className={`series-card-wrap${missing ? ' is-missing' : ''}`}>
      <button
        ref={ref}
        type="button"
        className="series-card"
        data-focus-key={`series-${series.id}`}
        onClick={() => navigate({ name: 'shelf', seriesId: series.id })}
        onPointerMove={tilt}
        onPointerLeave={reset}
      >
        {volumes[0] && <Cover series={series} volume={volumes[0]} kind="card" />}
        <span className="card-details">
          <span>
            <strong className="card-name">{series.title}</strong>
            <span className="card-meta">
              {plural(volumes.length, 'volume')} &#183; {plural(series.chapters.length, 'chapter')}
            </span>
            {series.web && sources.length > 0 && <span className="card-site" dir="auto"><Icon name="globe" size={13} />{sourceName(sources, series.web.sourceId)}</span>}
            {newCount > 0 && <span className="card-new" data-testid="card-new">{newCount} new</span>}
            {missing && <span className="card-missing">Folder not found</span>}
          </span>
          <span className="card-arrow" aria-hidden="true">&#8599;</span>
        </span>
      </button>
      {missing && <MissingFolder series={series} compact />}
    </div>
  )
}

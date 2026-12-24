/** The sites, as a strip of leaning panels. Each shows covers of its own newest works. */
import { useEffect, useRef } from 'react'
import type { SourceId, SourceInfo } from '../../../shared/sources'
import { useDragScroll } from '../components/shelf-motion'
import { LANGUAGE_NAME, shortName } from './names'
import { loadPage } from './site-pages'
import { useSiteArt } from './site-art'

interface Props {
  /** Every site, and the ones of the chosen group. */
  sources: SourceInfo[]
  shown: SourceInfo[]
  /** The group of novels is chosen: a site that has comics too stands here for its novels. */
  novels: boolean
  active: SourceId | null
  onChoose(site: SourceId): void
  onAdd(): void
}

export function SiteStrip({ sources, shown, novels, active, onChoose, onAdd }: Props) {
  const art = useSiteArt(sources, active, loadPage)
  const strip = useRef<HTMLDivElement>(null)
  const drag = useDragScroll(strip)
  useEffect(() => {
    // Moved by hand: scrollIntoView would also pull the page up to the strip on the way back from a work.
    const box = strip.current
    const panel = box?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (box && panel) box.scrollLeft = panel.offsetLeft - (box.clientWidth - panel.offsetWidth) / 2
  }, [active, shown.length])
  return (
    <div className="strip" ref={strip} role="group" aria-label="Sites" {...drag}>
      {shown.map((source, index) => (
        <button key={source.id} type="button" className={`panel${source.novels && index > 0 && !shown[index - 1].novels ? ' starts-group' : ''}`} data-testid="source-tab" data-focus-key={`site-${source.id}`} aria-pressed={source.id === active} title={source.name} onClick={() => onChoose(source.id)}>
          <span className="panel-art" aria-hidden="true">
            {art[source.id]?.pictures.map((picture, index) => <img key={index} src={picture} alt="" draggable={false} />)}
          </span>
          <span className="panel-label"><bdi>{shortName(source.name)}</bdi><small>{(source.novels || novels) && 'Novels · '}{LANGUAGE_NAME[source.language]}</small></span>
        </button>
      ))}
      <button type="button" className="panel is-add" data-testid="add-site" aria-label="Add a site" onClick={onAdd}>
        <span className="panel-label"><i aria-hidden="true">+</i>Add</span>
      </button>
    </div>
  )
}

/** What one site has: its newest works, or what it found. */
import type { ReactNode } from 'react'
import { agoText } from '../../../shared/new-chapters'
import type { SourceInfo, SourceMangaSummary } from '../../../shared/sources'
import { WorkBones, WorkCard } from '../components/WorkCard'
import { useNav } from '../state/nav'
import { planGrid } from './grid-plan'
import { shortName } from './names'
import type { useReading } from './reading'
import { useSitePages } from './site-pages'
import { useWidth } from './useWidth'

/** Works on a site's page, as far as is known before it answers. */
const USUAL_PAGE = 20

/** The newest chapter and how long it has been there, as far as the site's list says. `named`: comics stand beside it, so a novel is called one. */
function LatestChapter({ work, named }: { work: SourceMangaSummary; named: boolean }) {
  const latest = work.latestChapter?.trim()
  const novel = named && work.kind === 'novel'
  if (!latest && !work.latestAt && !novel) return null
  return (
    <span className="work-line">
      {novel && 'Novel'}{novel && (latest || work.latestAt) && <> &#183; </>}
      {latest && <bdi>{/^\d+(?:\.\d+)?$/.test(latest) ? `Chapter ${latest}` : latest}</bdi>}
      {latest && work.latestAt && <> &#183; </>}
      {work.latestAt && agoText(work.latestAt, Date.now())}
    </span>
  )
}

interface Props {
  site: SourceInfo
  query: string
  /** Of a site that has comics too, only its novels. */
  onlyNovels: boolean
  reading: ReturnType<typeof useReading>
  /** Beside the heading: the options of a site the reader added. */
  options: ReactNode
  onClear(): void
  /** The site leads to another address now, and the reader wants to use that one. */
  onMove(address: string): void
}

export function SiteWorks({ site, query, onlyNovels, reading, options, onClear, onMove }: Props) {
  const { navigate } = useNav()
  const { pages, trouble, busy, showMore, retry } = useSitePages(site.id, query, onlyNovels ? 'novel' : undefined)
  const [box, width] = useWidth<HTMLDivElement>()
  const name = shortName(site.name)
  const work = onlyNovels ? 'novel' : 'work'
  const plan = planGrid(pages?.first ?? USUAL_PAGE, pages?.items.length ?? USUAL_PAGE, width, pages ? pages.more : true, !query)
  return (
    <section className="section" aria-labelledby="works-title">
      <div className="section-top">
        <h3 id="works-title">{query ? <><q dir="auto">{query}</q> {onlyNovels && 'among the novels '}on <bdi>{name}</bdi></> : <>New {onlyNovels && 'novels '}on <bdi>{name}</bdi></>}</h3>
        {options}
      </div>
      <div ref={box}>
        {!pages && busy && <WorkBones count={plan.shown} columns={plan.columns} large={plan.large} />}
        {pages && pages.items.length > 0 && (
          <div className="works" style={{ '--cols': plan.columns } as React.CSSProperties}>
            {pages.items.slice(0, plan.shown).map((item, index) => {
              const mine = reading.of(item.title, item.kind === 'novel')
              return (
                <WorkCard
                  key={item.url} title={item.title} thumbnail={item.thumbnail} first={plan.large && index === 0}
                  focusKey={`source-${item.sourceId}-${item.url}`}
                  mark={mine && <span className="mark is-here">{mine.chapter.label}</span>}
                  onOpen={() => navigate({ name: 'source-manga', sourceId: item.sourceId, url: item.url })}
                ><LatestChapter work={item} named={!!site.alsoNovels && !onlyNovels} /></WorkCard>
              )
            })}
          </div>
        )}
        {pages && pages.items.length === 0 && (
          <div className="source-state">
            <p className="source-state-title">{query ? 'Nothing is called that' : 'Nothing here now'}</p>
            <p className="source-state-text">{query ? `${name} has no ${work} named like “${query}”. Try its Japanese or English name, or look on all sites.` : `${name} lists no ${work}s at the moment.`}</p>
            {query && <button type="button" className="reader-control" onClick={onClear}>Clear the search</button>}
          </div>
        )}
        {trouble?.movedTo ? (
          <div className="source-state" role="alert" data-testid="site-moved">
            <p className="source-state-title"><bdi>{name}</bdi> has moved</p>
            <p className="source-state-text">Its address leads to <bdi>{new URL(trouble.movedTo).host}</bdi> now. What you follow stays.</p>
            <button type="button" className="reader-control" data-testid="site-new-address" onClick={() => onMove(trouble.movedTo!)}>Check the new address</button>
          </div>
        ) : trouble && (
          <div className="source-state" role="alert">
            <p className="source-state-title"><bdi>{name}</bdi> {trouble.shut ? 'keeps Manga Shelf out' : 'did not answer'}</p>
            <p className="source-state-text">{trouble.error}</p>
            <div className="source-state-buttons">
              <button type="button" className="reader-control" onClick={pages ? showMore : retry}>Try again</button>
              {trouble.shut && <a className="reader-control" href={site.baseUrl} target="_blank" rel="noreferrer">Open the site <span aria-hidden="true">&#8599;</span></a>}
            </div>
          </div>
        )}
        {pages?.more && !trouble && (
          <div className="works-more"><button type="button" className="reader-control" data-testid="show-more" disabled={busy} onClick={showMore}>{busy ? 'Loading more' : 'Show more'}</button></div>
        )}
      </div>
    </section>
  )
}

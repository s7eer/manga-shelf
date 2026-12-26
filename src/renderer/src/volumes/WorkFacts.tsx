/** One line under what a work is about: its kind, by whom it is, how large it is, and where it is read. */
import { Fragment, type ReactNode } from 'react'
import { isNovel } from '../../../shared/kinds'
import { newCount } from '../../../shared/news'
import type { Series } from '../../../shared/types'
import { KindPicker } from '../library/KindPicker'
import { sizeOfWork } from '../library/work-facts'
import { LANGUAGE_NAME, shortName } from '../sites/names'
import { useSharpCovers } from '../state/sharp-covers'
import { sourceName, useSourceList } from '../state/sources'
import { byWhom } from './work-facts-line'

interface Props {
  series: Series
  /** The covers of its volumes come in full size, those near this one first. */
  near?: number
  /** Whoever its site names, where AniList was not asked. */
  author?: string | null
  /** How large it is, in words. */
  size?: string
  /** Where its reader is, or how many pages it has, where no plate of a chapter says so. */
  place?: string | null
  /** A heading further down counts what is new. */
  isCounted?: boolean
}

export function WorkFacts({ series, near, author, size = sizeOfWork(series), place, isCounted = false }: Props) {
  const { sources, loading } = useSourceList(), fresh = newCount(series), { web, anilist } = series
  const by = anilist && !isNovel(series) ? byWhom(anilist) : author, site = web && sources.find(({ id }) => id === web.sourceId)
  const facts: ReactNode[] = [
    <KindPicker key="kind" series={series} />,
    by && <bdi key="by" data-testid="anilist-author">{by}</bdi>,
    size,
    place && <span key="place" data-testid="work-place">{place}</span>,
    fresh > 0 && !isCounted && <span key="new" className="shelf-new-count" data-testid="shelf-new-count">{fresh} new</span>,
    web && !loading && <span key="site" data-testid="series-site"><bdi>{shortName(sourceName(sources, web.sourceId, web.url))}</bdi>{site && site.language !== 'multi' && `, ${LANGUAGE_NAME[site.language]}`}</span>
  ].filter(Boolean)
  return (
    <p className="work-facts" id="shelf-count">
      {facts.map((fact, at) => <Fragment key={at}>{at > 0 && ' · '}{fact}</Fragment>)}
      {near !== undefined && <Sharpening series={series} near={near} />}
    </p>
  )
}

function Sharpening({ series, near }: { series: Series; near: number }) {
  const sharpening = useSharpCovers(series, near)
  return sharpening && <> · <span role="status" data-testid="sharpening">getting full-size covers, {sharpening.done} of {sharpening.total}</span></>
}

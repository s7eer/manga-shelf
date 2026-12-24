/** Where a press on a work leads. */
import type { NextUp } from '../../../shared/next-up'
import type { Series } from '../../../shared/types'
import { isShelved } from '../../../shared/web-series'
import type { Route } from '../state/nav'
import { readRoute } from '../state/web-library'

/** A work's own page: its shelf, or the site's page for a work that is only read there. */
export const workRoute = (series: Series): Route =>
  series.web && !isShelved(series) ? { name: 'source-manga', sourceId: series.web.sourceId, url: series.web.url } : { name: 'shelf', seriesId: series.id }

/** On with a work that is being read, or to its page when every chapter is. */
export const goOnRoute = (series: Series, next: NextUp): Route =>
  next.step === 'done' ? workRoute(series) : readRoute(series, next.chapter.key, next.page, next.variant)

/** The works being read on sites, one press away from the page they were left at. */
import { kindOf } from '../../../shared/kinds'
import { placeWords } from '../../../shared/next-up'
import { useKindTabs } from '../library/KindTabs'
import { goOnRoute } from '../library/work-route'
import { useNav } from '../state/nav'
import { sourceName, webImageSrc } from '../state/sources'
import type { SourceInfo } from '../../../shared/sources'
import { shortName } from './names'
import type { Reading } from './reading'
import { COVER } from '../components/SitePicture'

const MOST = 6

export function ReadingRows({ reading, sources }: { reading: Reading[]; sources: SourceInfo[] }) {
  const { navigate } = useNav()
  const { shown, tabs } = useKindTabs('reading', reading, (entry) => kindOf(entry.series))
  if (!reading.length) return null
  return (
    <section className="section" aria-labelledby="reading-title" data-testid="site-reading">
      <div className="section-top"><h3 id="reading-title">You are reading on sites</h3>{tabs}</div>
      <div className="rows">
        {shown.slice(0, MOST).map(({ series, next }) => (
          <button key={series.id} type="button" className="row" data-focus-key={`reading-${series.id}`} onClick={() => navigate(goOnRoute(series, next))}>
            <span className="row-cover" aria-hidden="true">
              {series.web?.thumbnail && <img src={webImageSrc(series.web.thumbnail, COVER.card)} alt="" draggable={false} onError={(event) => { event.currentTarget.hidden = true }} />}
            </span>
            <span className="row-words">
              <strong dir="auto">{series.title}</strong>
              <small><span dir="auto">{placeWords(next)}</span> &#183; <bdi>{shortName(sourceName(sources, series.web!.sourceId))}</bdi></small>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

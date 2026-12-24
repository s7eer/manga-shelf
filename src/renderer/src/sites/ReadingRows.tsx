/** The works being read on sites, one press away from the page they were left at. */
import { useNav } from '../state/nav'
import { sourceName, webImageSrc } from '../state/sources'
import { readRoute } from '../state/web-library'
import type { SourceInfo } from '../../../shared/sources'
import { shortName } from './names'
import type { Reading } from './reading'
import { COVER } from '../components/SitePicture'

const MOST = 6

export function ReadingRows({ reading, sources }: { reading: Reading[]; sources: SourceInfo[] }) {
  const { navigate } = useNav()
  if (!reading.length) return null
  return (
    <section className="section" aria-labelledby="reading-title" data-testid="site-reading">
      <div className="section-top"><h3 id="reading-title">You are reading on sites</h3></div>
      <div className="rows">
        {reading.slice(0, MOST).map(({ series, chapter, progress }) => (
          <button key={series.id} type="button" className="row" data-focus-key={`reading-${series.id}`} onClick={() => navigate(readRoute(series, chapter.key, progress.page, progress.variant))}>
            <span className="row-cover" aria-hidden="true">
              {series.web?.thumbnail && <img src={webImageSrc(series.web.thumbnail, COVER.card)} alt="" draggable={false} onError={(event) => { event.currentTarget.hidden = true }} />}
            </span>
            <span className="row-words">
              <strong dir="auto">{series.title}</strong>
              <small><span dir="auto">{chapter.label}</span>, page {progress.page} &#183; <bdi>{shortName(sourceName(sources, series.web!.sourceId))}</bdi></small>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

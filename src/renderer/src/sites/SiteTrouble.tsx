/** One site is asked for, and it does not answer: why, and what can be done. */
import type { FeedSite } from '../../../shared/feed'
import type { SourceInfo } from '../../../shared/sources'
import { shortName } from './names'

interface Props {
  site: SourceInfo
  trouble: NonNullable<FeedSite['trouble']>
  onAgain(): void
  /** The site leads to another address now, and that one is to be used. */
  onMove(address: string): void
}

const hostOf = (address: string): string => { try { return new URL(address).host } catch { return address } }

export function SiteTrouble({ site, trouble: { message, shut, movedTo }, onAgain, onMove }: Props) {
  const name = shortName(site.name)
  if (site.closed) return <div className="source-state" role="alert" data-testid="site-silent"><p className="source-state-title"><bdi>{name}</bdi> has closed</p></div>
  return movedTo ? (
    <div className="source-state" role="alert" data-testid="site-moved">
      <p className="source-state-title"><bdi>{name}</bdi> has moved</p>
      <p className="source-state-text">Its address leads to <bdi>{hostOf(movedTo)}</bdi> now. What you follow stays.</p>
      <button type="button" className="reader-control" data-testid="site-new-address" onClick={() => onMove(movedTo)}>Check the new address</button>
    </div>
  ) : (
    <div className="source-state" role="alert" data-testid="site-silent">
      <p className="source-state-title"><bdi>{name}</bdi> {shut ? 'keeps Manga Shelf out' : 'did not answer'}</p>
      <p className="source-state-text">{message}</p>
      <div className="source-state-buttons">
        <button type="button" className="reader-control" onClick={onAgain}>Try again</button>
        {shut && <a className="reader-control" href={site.baseUrl} target="_blank" rel="noreferrer">Open the site <span aria-hidden="true">&#8599;</span></a>}
      </div>
    </div>
  )
}

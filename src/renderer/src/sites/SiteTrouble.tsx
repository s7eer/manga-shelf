/** One site is asked for, and it does not answer: why, and what can be done. */
import type { FeedSite } from '../../../shared/feed'
import type { SourceInfo } from '../../../shared/sources'
import type { ListToOpen } from '../components/AddSiteDialog'
import type { OfferFrom } from './list-offers'
import { offerWords } from './list-words'
import { shortName } from './names'

export interface TroubleCalls {
  /** A list that is kept says otherwise of the site. */
  offer?: OfferFrom
  /** The site leads to another address now, and that one is to be used. */
  onMove(address: string): void
  onList(list: ListToOpen): void
}
interface Props extends TroubleCalls {
  site: SourceInfo
  trouble: NonNullable<FeedSite['trouble']>
  onAgain(): void
}

const hostOf = (address: string): string => { try { return new URL(address).host } catch { return address } }

export function SiteTrouble({ site, trouble: { message, shut, movedTo, certificate }, offer, onAgain, onMove, onList }: Props) {
  const name = shortName(site.name)
  if (site.closed) return <div className="source-state" role="alert" data-testid="site-silent"><p className="source-state-title"><bdi>{name}</bdi> has closed</p></div>
  return movedTo ? (
    <div className="source-state" role="alert" data-testid="site-moved">
      <p className="source-state-title"><bdi>{name}</bdi> has moved</p>
      <p className="source-state-text">Its address is now <bdi>{hostOf(movedTo)}</bdi>. The series you follow there stay.</p>
      <button type="button" className="reader-control" data-testid="site-new-address" onClick={() => onMove(movedTo)}>Check the new address</button>
    </div>
  ) : (
    <div className="source-state" role="alert" data-testid="site-silent">
      <p className="source-state-title"><bdi>{name}</bdi> {certificate ? 'cannot be opened' : shut ? 'does not allow Manga Shelf' : 'did not answer'}</p>
      <p className="source-state-text">{offer ? `${offerWords(offer)} The series you follow there stay.` : message}</p>
      <div className="source-state-buttons">
        {offer && <button type="button" className="reader-control" data-testid="see-list" onClick={() => onList({ address: offer.list.address, row: offer.row })}>See the site list</button>}
        {!certificate && <button type="button" className="reader-control" onClick={onAgain}>Try again</button>}
        {certificate && <a className="reader-control" href={site.baseUrl} target="_blank" rel="noreferrer">Open in browser</a>}
        {shut && <a className="reader-control" href={site.baseUrl} target="_blank" rel="noreferrer">Open the site <span aria-hidden="true">&#8599;</span></a>}
      </div>
    </div>
  )
}

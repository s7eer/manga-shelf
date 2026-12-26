/** In a reader: the site of a chapter gives nothing, and a list that is kept says where it is, or how it is read. Sites asks whether that counts. */
import type { SourceId } from '../../../shared/sources'
import { useNav } from '../state/nav'
import { useOffers } from '../state/site-lists'
import { offerWords } from './list-words'

export function ListOffer({ site }: { site: SourceId }) {
  const offer = useOffers().get(site), { navigate } = useNav()
  if (!offer) return null
  return (
    // A press on the page turns it.
    <p className="list-offer" data-testid="list-offer" onClick={(event) => event.stopPropagation()}>
      <span>{offerWords(offer)}</span>
      <button type="button" className="reader-control small" onClick={() => navigate({ name: 'sources', sourceId: site })}>Open Sites</button>
    </p>
  )
}

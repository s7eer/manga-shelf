/** What the lists that are kept say otherwise of the sites that are here. Pure, no React. */
import type { KeptSiteList, ListOffer } from '../../../shared/list-look'

export interface OfferFrom extends ListOffer {
  list: Pick<KeptSiteList, 'address' | 'name'>
}

/** One word for each site: where it is, before how it is read. */
export function offersIn(lists: readonly KeptSiteList[]): ReadonlyMap<string, OfferFrom> {
  const offers = new Map<string, OfferFrom>()
  for (const { address, name, offers: own } of lists) for (const offer of own) if (!offers.has(offer.id) || (offer.other === 'address' && offers.get(offer.id)!.other !== 'address')) offers.set(offer.id, { ...offer, list: { address, name } })
  return offers
}

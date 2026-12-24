/**
 * The source registry: every web connector the app ships with, in display
 * order. Adding a site means one import and one line here — nothing else in
 * the app changes.
 */
import type { SourceConnector, SourceConnectorOptions } from './base'
import { AzoraConnector } from './azorafly'
import { KolnovelConnector } from './kolnovel'
import { MangaDexConnector } from './mangadex'
import { RewayatClubConnector } from './rewayat-club'
import { ThreeAsqConnector } from './three-asq'
import { WeebCentralConnector } from './weeb-central'

export { BaseConnector } from './base'
export type { SourceConnector, SourceConnectorOptions, SourceFetcher } from './base'
export { THREE_ASY_BASES, ThreeAsqConnector } from './three-asq'
export { MangaDexConnector } from './mangadex'
export { WEEB_CENTRAL_BASE, WeebCentralConnector } from './weeb-central'
export { AZORA_BASE, AzoraConnector } from './azorafly'
export { KOLNOVEL_BASE, KolnovelConnector } from './kolnovel'
export { REWAYAT_CLUB_BASE, RewayatClubConnector } from './rewayat-club'

export function createSourceConnectors(options: SourceConnectorOptions): SourceConnector[] {
  return [
    new ThreeAsqConnector(options), new WeebCentralConnector(options), new MangaDexConnector(options), new AzoraConnector(options),
    new KolnovelConnector(options), new RewayatClubConnector(options)
  ]
}
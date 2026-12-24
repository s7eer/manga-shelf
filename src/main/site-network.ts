/**
 * The connection the site connectors use: a session of its own, apart from the
 * app's, in which every request and every redirect passes the address guard.
 */
import { session, type Session } from 'electron'
import { AddressGuard } from './address-guard'

export interface SiteNetworkOptions {
  /** Development builds only: a server on this computer that answers as fake-site.com and second-fake-site.com. */
  fakeSite?: string
  /** Keeps suites without a network off the real sites. */
  offline: boolean
  /** Sites somebody added at home on purpose. */
  homeSites: () => string[]
}

export class SiteNetwork {
  private session: Session | undefined

  constructor(private readonly options: SiteNetworkOptions) {}

  readonly guard = new AddressGuard({
    resolve: async (host) => (await this.connect().resolveHost(host)).endpoints.map((endpoint) => endpoint.address),
    allowed: () => [...(this.options.fakeSite ? [this.options.fakeSite] : []), ...this.options.homeSites()]
  })

  private connect(): Session {
    if (this.session) return this.session
    const own = session.fromPartition('manga-site-requests', { cache: false })
    own.webRequest.onBeforeRequest((details, answer) => {
      void this.guard.allows(details.url).then((fine) => answer({ cancel: !fine }), () => answer({ cancel: true }))
    })
    return (this.session = own)
  }

  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const { fakeSite, offline } = this.options
    const { hostname } = new URL(url)
    // Some built-in sites are played by the same test server, each under its name.
    const named = /^(?:3asq\.online|s4\.anilist\.co|kolnovel\.com|(?:api\.)?rewayat\.club|novel-fake-site\.com)$/.test(hostname)
    if (fakeSite && (named || /(?:^|-)fake-site\.com$/.test(hostname))) {
      // The site's own greeting names an address this computer does not have; only what asks for the rest of a picture goes along.
      const headers = Object.fromEntries(Object.entries(init.headers ?? {}).filter(([name]) => /^(?:if-)?range$/i.test(name)))
      return this.connect().fetch(url.replace(/^https:\/\/[^/]+/, named ? `${fakeSite}/@${hostname}` : fakeSite), { method: init.method, body: init.body, signal: init.signal, headers, cache: 'no-store' })
    }
    if (offline) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
    return this.connect().fetch(url, { ...init, cache: 'no-store' })
  }
}

/**
 * The connection the site connectors use: a session of its own, apart from the
 * app's, in which every request and every redirect passes the address guard.
 * Lists of sites have another one, which only goes over https and keeps no cookie.
 */
import { session, type Session } from 'electron'
import { AddressGuard } from './address-guard'

export interface SiteNetworkOptions {
  /** Development builds only: a server on this computer that answers as fake-site.com, second-fake-site.com, every ".example" and the pictures of AniList. */
  fakeSite?: string
  /** Keeps suites without a network off the real sites. */
  offline: boolean
  /** Sites somebody added at home on purpose. */
  homeSites: () => string[]
}

type Purpose = 'requests' | 'lists'

export class SiteNetwork {
  private readonly sessions = new Map<Purpose, Session>()

  constructor(private readonly options: SiteNetworkOptions) {}

  readonly guard = new AddressGuard({
    resolve: async (host) => (await this.connect().resolveHost(host)).endpoints.map((endpoint) => endpoint.address),
    allowed: () => [...(this.options.fakeSite ? [this.options.fakeSite] : []), ...this.options.homeSites()]
  })

  private connect(purpose: Purpose = 'requests'): Session {
    const known = this.sessions.get(purpose)
    if (known) return known
    const own = session.fromPartition(`manga-site-${purpose}`, { cache: false })
    own.webRequest.onBeforeRequest(({ url }, answer) => {
      // Nobody on the way may change a list, wherever its address leads on to.
      if (purpose === 'lists' && !url.startsWith('https:') && new URL(url).origin !== this.options.fakeSite) return answer({ cancel: true })
      void this.guard.allows(url).then((fine) => answer({ cancel: !fine }), () => answer({ cancel: true }))
    })
    this.sessions.set(purpose, own)
    return own
  }

  fetch = (url: string, init: RequestInit): Promise<Response> => this.ask(url, init)
  /** A list of sites (site-list.ts). */
  fetchList = (url: string, init: RequestInit): Promise<Response> => this.ask(url, init, 'lists')

  private async ask(url: string, init: RequestInit, purpose?: Purpose): Promise<Response> {
    const { fakeSite, offline } = this.options
    const { hostname, protocol } = new URL(url)
    // Whatever a page or a recipe names: a file on this computer, or on another one in the network, is no site.
    if (!/^https?:$/.test(protocol)) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
    // One test server plays all of these, each under its name.
    const named = /^(?:s4\.anilist\.co|(?:novel|moved)-fake-site\.com|[\w.-]+\.example)$/.test(hostname)
    if (fakeSite && (named || /(?:^|-)fake-site\.com$/.test(hostname))) {
      // The site's own greeting names an address this computer does not have. The name of the app goes along, and what asks for the rest of a picture.
      const headers = Object.fromEntries(Object.entries(init.headers ?? {}).filter(([name]) => /^(?:user-agent|(?:if-)?range)$/i.test(name)))
      return this.connect(purpose).fetch(url.replace(/^https:\/\/[^/]+/, named ? `${fakeSite}/@${hostname}` : fakeSite), { method: init.method, body: init.body, signal: init.signal, headers, cache: 'no-store' })
    }
    if (offline) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
    return this.connect(purpose).fetch(url, { ...init, cache: 'no-store', ...(purpose === 'lists' ? { credentials: 'omit' } : {}) })
  }
}

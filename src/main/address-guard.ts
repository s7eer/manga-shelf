/**
 * Where requests for sites may go. A page is written by strangers: the address of
 * a cover, a redirect, or a public name that points at this computer could make
 * the app knock on the router, a camera or another program at home. Every request
 * of the site connectors and of the hidden browser passes this one check, which
 * looks at the address a name really leads to.
 */
import { BlockList, isIP } from 'node:net'

const OWN = new BlockList()
// 198.18.0.0/15 is left out on purpose: some VPN programs answer every name on the internet with it.
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['224.0.0.0', 3]
] as const) OWN.addSubnet(network, bits, 'ipv4')
for (const [network, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 9], ['ff00::', 8]] as const) OWN.addSubnet(network, bits, 'ipv6')

/** An old address inside a new one: "::ffff:10.0.0.1", or "64:ff9b::a00:1" in networks that only know new ones. */
function oldAddressIn(address: string): string | null {
  const found = /^(?:64:ff9b::|::(?:ffff:)?)(?:([\da-f]{1,4}):)?([\da-f]{1,4})$/.exec(address)
  if (!found) return null
  const [high, low] = [parseInt(found[1] ?? '0', 16), parseInt(found[2], 16)]
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`
}

/** An address of this computer or of the network it is in: no site lives there. */
export function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) return OWN.check(address, 'ipv4')
  try {
    const plain = new URL(`http://[${address.replace(/%.*$/, '')}]`).hostname.slice(1, -1)
    const old = oldAddressIn(plain)
    return OWN.check(plain, 'ipv6') || (old !== null && OWN.check(old, 'ipv4'))
  } catch {
    return true // Not an address at all.
  }
}

/** The name itself says "at home": 192.168.1.5, nas, nas.local. */
export const isHomeName = (host: string): boolean => {
  const bare = host.replace(/^\[|\]$/g, '')
  return isIP(bare) ? isPrivateAddress(bare) : !bare.includes('.') || /\.(?:localhost|local|lan|home|internal)$/i.test(bare)
}

export interface AddressGuardOptions {
  /** The addresses a name leads to. */
  resolve: (host: string) => Promise<string[]>
  /** Places that are fine wherever they lie: a site somebody added at home on purpose, the site of a test. */
  allowed?: () => string[]
}

const KEEP_MS = 30_000
const MAX_KNOWN = 500

export class AddressGuard {
  private readonly known = new Map<string, { until: number; open: Promise<boolean> }>()

  constructor(private readonly options: AddressGuardOptions) {}

  /** May a request go to this address? Only for web addresses; anything else is refused. */
  allows = async (address: string): Promise<boolean> => {
    let url: URL
    try {
      url = new URL(address.replace(/^ws/i, 'http'))
    } catch {
      return false
    }
    if (!/^https?:$/.test(url.protocol)) return false
    if (this.options.allowed?.().includes(url.origin)) return true
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host)) return !isPrivateAddress(host)
    const known = this.known.get(host)
    if (known && known.until > Date.now() && known.until <= Date.now() + KEEP_MS) return known.open
    const open = this.options.resolve(host).then(
      (found) => !found.some(isPrivateAddress),
      // No such name, or only a proxy knows it: the request itself will tell.
      () => true
    )
    if (this.known.size >= MAX_KNOWN) this.known.clear()
    this.known.set(host, { until: Date.now() + KEEP_MS, open })
    return open
  }
}

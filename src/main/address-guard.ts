/**
 * Where requests for sites may go. A page is written by strangers: the address of
 * a cover, a redirect, or a public name that points at this computer could make
 * the app knock on the router, a camera or another program at home. Every request
 * of the site connectors and of the hidden browser passes this one check, which
 * looks at the address a name really leads to.
 */
import { BlockList, isIP } from 'node:net'

const listOf = (old: readonly (readonly [string, number])[], fresh: readonly (readonly [string, number])[]): BlockList => {
  const list = new BlockList()
  for (const [network, bits] of old) list.addSubnet(network, bits, 'ipv4')
  for (const [network, bits] of fresh) list.addSubnet(network, bits, 'ipv6')
  return list
}
/** This computer and the networks people have at home. "64:ff9b:1::" leads from a network of new addresses into the old one beside it. */
const OWN = listOf([
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['224.0.0.0', 3]
], [['::', 127], ['fc00::', 7], ['fe80::', 9], ['ff00::', 8], ['64:ff9b:1::', 48]])
/**
 * What VPN and proxy programs answer for every name on the internet: the defaults of sing-box and Xray, the first one
 * also of Clash. Nobody's network at home has them. A site may be there by its name; a page that writes down such an
 * address itself means the program on this computer.
 */
const MADE_UP = listOf([['198.18.0.0', 15]], [['fc00::', 18]])

/** An old address inside a new one: "::ffff:10.0.0.1", "64:ff9b::a00:1" in networks that only know new ones, "2002:a00:1::". */
function oldAddressIn(address: string): string | null {
  const found = /^(?:64:ff9b::|::(?:ffff:(?:0:)?)?)(?:([\da-f]{1,4}):)?([\da-f]{1,4})$/.exec(address) ?? /^2002:([\da-f]{1,4}):([\da-f]{1,4}):/.exec(address)
  if (!found) return null
  const [high, low] = [parseInt(found[1] ?? '0', 16), parseInt(found[2], 16)]
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`
}

/** Is it in one of these networks, whichever way it is written? */
function isIn(list: BlockList, address: string): boolean {
  if (isIP(address) === 4) return list.check(address, 'ipv4')
  try {
    const plain = new URL(`http://[${address.replace(/%.*$/, '')}]`).hostname.slice(1, -1)
    const old = oldAddressIn(plain)
    return list.check(plain, 'ipv6') || (old !== null && list.check(old, 'ipv4'))
  } catch {
    return list === OWN // Not an address at all.
  }
}

/** An address of this computer or of the network it is in: no site lives there. */
export const isPrivateAddress = (address: string): boolean => isIn(OWN, address) && !isIn(MADE_UP, address)

/** The name itself says "at home": 192.168.1.5, nas, nas.local. */
export const isHomeName = (host: string): boolean => {
  const bare = host.replace(/^\[|\]$/g, '').replace(/\.+$/, '')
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
    if (isHomeName(host)) return false
    if (isIP(host)) return !isPrivateAddress(host) && !isIn(MADE_UP, host)
    const known = this.known.get(host)
    if (known && known.until > Date.now() && known.until <= Date.now() + KEEP_MS) return known.open
    const entry = { until: Date.now() + KEEP_MS, open: Promise.resolve(false) }
    const open = this.options.resolve(host).then(
      (found) => {
        const fine = !found.some(isPrivateAddress)
        if (fine && this.known.get(host) === entry) this.known.delete(host)
        return fine
      },
      // No such name, or only a proxy knows it: the request itself will tell. It is asked again next time.
      () => {
        if (this.known.get(host) === entry) this.known.delete(host)
        return true
      }
    )
    entry.open = open
    if (this.known.size >= MAX_KNOWN) this.known.clear()
    this.known.set(host, entry)
    return open
  }
}

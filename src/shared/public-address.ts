/** A secret of one person in the address itself, by the name it has there: a session, a key, an account. */
const PERSONAL = /token|sess|sid|auth|secret|passw|key|sig|jwt|user|mail/i
const isPersonal = (part: string): boolean => part.includes('=') && PERSONAL.test(part.slice(0, part.indexOf('=')))
/** Names that only a home or an office knows, and those that lead to a computer at somebody's home. */
const AT_HOME = /\.(?:localhost|local|lan|home|internal|intranet|corp|test|onion|arpa|duckdns\.org|ddns\.net|no-ip\.\w+|hopto\.org|zapto\.org|dynu\.net|synology\.me|myqnapcloud\.com|ts\.net|ngrok(?:-free)?\.\w+|trycloudflare\.com)$/i

/**
 * A web address that may stand in a file for somebody else, exactly as it was written; null for one that tells about the
 * person or their home: a path on the disk, a computer in their network, a site behind a port of its own, a sign-in.
 */
export function publicAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000 || /\s/.test(value)) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  const { protocol, hostname, username, password, port, pathname, search, hash } = url
  if (!/^https?:$/.test(protocol) || username || password || port || (pathname + search + hash).split(/[?&;#]/).slice(1).some(isPersonal)) return null
  // A name with an ending in letters. What is only a number is a computer without a name.
  return /\.(?:[a-z]{2,}|xn--[a-z\d-]+)$/i.test(hostname) && !AT_HOME.test(hostname) ? value : null
}

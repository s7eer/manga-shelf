/**
 * Goes through the XHTML of a book tag by tag, in one pass and without a tree.
 * Books are written by many programs, some of them sloppy: `<title/>` and
 * `<p/>` close themselves, a `<` may stand alone, a quote may never end. None of
 * that may swallow the text behind it, or take long.
 */
export type Token =
  | { type: 'text'; text: string }
  | { type: 'open'; name: string; attrs: Record<string, string>; closed: boolean }
  | { type: 'close'; name: string }

/** Longer than this no tag is, not even one with a picture inside it: it is text with a stray "<". */
const MAX_TAG = 2_000_000
/** Letters that may be looked at in vain in one page; after that only short tags are looked for. */
const PATIENCE = 4_000_000
const SHORT_TAG = 1_000
const ATTRIBUTE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g
/** What these hold is never text. */
const SILENT = new Set(['script', 'style'])

const LATIN = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
const OTHERS: Record<string, number> = {
  amp: 38, lt: 60, gt: 62, quot: 34, apos: 39, OElig: 338, oelig: 339, Scaron: 352, scaron: 353, Yuml: 376, fnof: 402, circ: 710, tilde: 732,
  ensp: 8194, emsp: 8195, thinsp: 8201, zwnj: 8204, zwj: 8205, lrm: 8206, rlm: 8207, ndash: 8211, mdash: 8212, lsquo: 8216, rsquo: 8217, sbquo: 8218,
  ldquo: 8220, rdquo: 8221, bdquo: 8222, dagger: 8224, Dagger: 8225, bull: 8226, hellip: 8230, permil: 8240, prime: 8242, Prime: 8243, lsaquo: 8249, rsaquo: 8250,
  oline: 8254, frasl: 8260, euro: 8364, trade: 8482, larr: 8592, uarr: 8593, rarr: 8594, darr: 8595, harr: 8596, minus: 8722, infin: 8734, asymp: 8776, ne: 8800, le: 8804, ge: 8805,
  loz: 9674, spades: 9824, clubs: 9827, hearts: 9829, diams: 9830, alpha: 945, beta: 946, gamma: 947, delta: 948, omega: 969, pi: 960, sigma: 963, Omega: 937, Delta: 916
}
const NAMED = new Map([...LATIN.split(' ').map((name, index) => [name, 160 + index] as const), ...Object.entries(OTHERS)])

const letter = (code: number): string => (code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '')

export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,9}));/gi, (whole, hex: string, digits: string, name: string) => {
    if (hex) return letter(parseInt(hex, 16))
    if (digits) return letter(Number(digits))
    const code = NAMED.get(name)
    return code === undefined ? whole : letter(code)
  })
}

export function attributesOf(text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of text.matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase()
    attrs[name] ??= decodeEntities((match[2] ?? match[3] ?? match[4] ?? '').trim())
  }
  return attrs
}

/** Where the tag that begins at `from` ends (behind its ">"), or -1. A ">" inside quotes does not count. */
function tagEnd(html: string, from: number, most: number): number {
  const last = Math.min(html.length, from + most)
  let quote = 0
  for (let at = from + 1; at < last; at++) {
    const sign = html.charCodeAt(at)
    if (quote) { if (sign === quote) quote = 0 }
    else if (sign === 62) return at + 1
    else if (sign === 34 || sign === 39) quote = sign
    else if (sign === 60) return -1
  }
  // A quote that never ends: then the first ">" is the end.
  const plain = quote ? html.indexOf('>', from) : -1
  return plain >= 0 && plain < last ? plain + 1 : -1
}

export function* tokensOf(html: string): Generator<Token> {
  let at = 0
  /** No closing tag of this name comes any more: looked for once, not once for every opening tag. */
  const missing = new Set<string>()
  const lower = html.toLowerCase()
  const lastEnd = html.lastIndexOf('>')
  let inVain = 0
  while (at < html.length) {
    const start = html.indexOf('<', at)
    if (start < 0) { yield { type: 'text', text: decodeEntities(html.slice(at)) }; return }
    if (start > at) yield { type: 'text', text: decodeEntities(html.slice(at, start)) }
    if (html.startsWith('<!--', start)) {
      const end = html.indexOf('-->', start + 4)
      at = end < 0 ? html.length : end + 3
      continue
    }
    if (html.startsWith('<![CDATA[', start)) {
      const end = html.indexOf(']]>', start)
      yield { type: 'text', text: html.slice(start + 9, end < 0 ? html.length : end) }
      at = end < 0 ? html.length : end + 3
      continue
    }
    const next = html[start + 1]
    if (next === '!' || next === '?') {
      const end = html.indexOf('>', start)
      at = end < 0 ? html.length : end + 1
      continue
    }
    const most = inVain > PATIENCE ? SHORT_TAG : MAX_TAG
    const end = start < lastEnd && /[a-z/]/i.test(next ?? '') ? tagEnd(html, start, most) : -1
    if (end < 0) {
      inVain += Math.min(most, Math.max(0, lastEnd - start))
      yield { type: 'text', text: '<' }
      at = start + 1
      continue
    }
    at = end
    const body = html.slice(start + 1, end - 1)
    const name = /^\/?([a-z][\w:.-]*)/i.exec(body)?.[1].toLowerCase()
    if (!name) continue
    if (body[0] === '/') { yield { type: 'close', name }; continue }
    const closed = /\/\s*$/.test(body)
    if (SILENT.has(name) && !closed) {
      const close = missing.has(name) ? -1 : lower.indexOf(`</${name}`, end)
      if (close < 0) missing.add(name)
      else at = Math.max(end, html.indexOf('>', close) + 1)
      continue
    }
    yield { type: 'open', name, attrs: attributesOf(body.slice(name.length)), closed }
  }
}

/** The part of an XML name behind its prefix: "opf:item" is "item". */
export const localName = (name: string): string => name.slice(name.lastIndexOf(':') + 1)

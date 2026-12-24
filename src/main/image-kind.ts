/**
 * What a file really is, by its first bytes. Sites answer a page's address with a
 * web page ("too many requests") and still say 200, so neither the name nor the
 * site's own word counts.
 */
export interface ImageKind {
  mime: string
  extension: string
}

const KINDS: { mime: string; extension: string; test: (bytes: Uint8Array) => boolean }[] = [
  { mime: 'image/jpeg', extension: '.jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 },
  { mime: 'image/png', extension: '.png', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/gif', extension: '.gif', test: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
  { mime: 'image/webp', extension: '.webp', test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  { mime: 'image/avif', extension: '.avif', test: (b) => ascii(b, 4, 8) === 'ftyp' && /^(?:avif|avis|mif1|msf1)$/.test(ascii(b, 8, 12)) }
]

const ascii = (bytes: Uint8Array, from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to))

export const imageKind = (bytes: Uint8Array): ImageKind | null => KINDS.find((kind) => kind.test(bytes)) ?? null

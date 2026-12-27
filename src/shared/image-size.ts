/**
 * Width and height of an image from the first bytes of its file, without decoding it.
 * Supports PNG, JPEG (honouring EXIF orientation), GIF, WebP, AVIF and BMP. Returns null when
 * the bytes are not a supported image or the header lies beyond the given bytes.
 */
export interface ImageSize {
  width: number
  height: number
  type: 'png' | 'jpeg' | 'gif' | 'webp' | 'avif' | 'bmp'
}

/** More dots than a page, a cover of a site or a picture in a text may have: four bytes each would fill the memory. */
export const MOST_PICTURE_DOTS = 150_000_000

const ascii = (b: Uint8Array, at: number, length: number): string => {
  let text = ''
  for (let i = 0; i < length && at + i < b.length; i++) text += String.fromCharCode(b[at + i])
  return text
}
const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1]
const u16le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8)
const u24le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0
const u32le = (b: Uint8Array, at: number) => ((b[at + 3] << 24) | (b[at + 2] << 16) | (b[at + 1] << 8) | b[at]) >>> 0

const valid = (size: ImageSize): ImageSize | null =>
  size.width > 0 && size.height > 0 && Number.isFinite(size.width) && Number.isFinite(size.height) ? size : null

export function imageSize(bytes: Uint8Array): ImageSize | null {
  try {
    if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG' && ascii(bytes, 12, 4) === 'IHDR') {
      return valid({ width: u32be(bytes, 16), height: u32be(bytes, 20), type: 'png' })
    }
    if (bytes.length >= 10 && ascii(bytes, 0, 4) === 'GIF8') {
      return valid({ width: u16le(bytes, 6), height: u16le(bytes, 8), type: 'gif' })
    }
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes)
    if (bytes.length >= 30 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return webpSize(bytes)
    if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') return avifSize(bytes)
    if (bytes.length >= 26 && ascii(bytes, 0, 2) === 'BM') {
      // The oldest header has two short numbers; in all others the height is negative when the rows run from the top.
      return u32le(bytes, 14) === 12
        ? valid({ width: u16le(bytes, 18), height: u16le(bytes, 20), type: 'bmp' })
        : valid({ width: u32le(bytes, 18) | 0, height: Math.abs(u32le(bytes, 22) | 0), type: 'bmp' })
    }
  } catch {
    /* truncated or malformed header */
  }
  return null
}

function jpegSize(b: Uint8Array): ImageSize | null {
  let at = 2
  let orientation = 1
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null
    const marker = b[at + 1]
    if (marker === 0xff) { at++; continue } // fill byte
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue }
    if (marker === 0xd9 || marker === 0xda) return null // end of image / start of scan before any frame header
    const length = u16be(b, at + 2)
    if (length < 2) return null
    if (marker === 0xe1 && ascii(b, at + 4, 6) === 'Exif\0\0') orientation = exifOrientation(b, at + 10, at + 2 + length)
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) {
      if (at + 9 > b.length) return null
      const height = u16be(b, at + 5)
      const width = u16be(b, at + 7)
      // Orientations 5–8 rotate by 90°, which swaps the displayed width and height.
      return orientation >= 5 && orientation <= 8 ? valid({ width: height, height: width, type: 'jpeg' }) : valid({ width, height, type: 'jpeg' })
    }
    at += 2 + length
  }
  return null
}

/** Orientation tag (0x0112) from a TIFF header starting at `start`; 1 when absent. */
function exifOrientation(b: Uint8Array, start: number, end: number): number {
  const limit = Math.min(end, b.length)
  if (start + 8 > limit) return 1
  const little = ascii(b, start, 2) === 'II'
  const u16 = (at: number) => (little ? u16le(b, at) : u16be(b, at))
  const u32 = (at: number) => (little ? u32le(b, at) : u32be(b, at))
  const ifd = start + u32(start + 4)
  if (ifd + 2 > limit) return 1
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > limit) break
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8)
      return value >= 1 && value <= 8 ? value : 1
    }
  }
  return 1
}

function webpSize(b: Uint8Array): ImageSize | null {
  const chunk = ascii(b, 12, 4)
  if (chunk === 'VP8 ') {
    // Key frame start code 9d 01 2a, then 14-bit width and height.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null
    return valid({ width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff, type: 'webp' })
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null
    const b0 = b[21], b1 = b[22], b2 = b[23], b3 = b[24]
    const width = 1 + (((b1 & 0x3f) << 8) | b0)
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
    return valid({ width, height, type: 'webp' })
  }
  if (chunk === 'VP8X') {
    return valid({ width: 1 + u24le(b, 24), height: 1 + u24le(b, 27), type: 'webp' })
  }
  return null
}

/** AVIF/HEIF: the largest 'ispe' (image spatial extent) in meta/iprp/ipco, rotated by 'irot'. */
function avifSize(b: Uint8Array): ImageSize | null {
  const brand = ascii(b, 8, 4)
  if (!/^(avif|avis|mif1|msf1|heic|heix)$/.test(brand)) {
    // The major brand may be generic; look for avif among the compatible brands.
    const ftypEnd = Math.min(b.length, u32be(b, 0))
    let found = false
    for (let at = 16; at + 4 <= ftypEnd; at += 4) if (ascii(b, at, 4) === 'avif') found = true
    if (!found) return null
  }
  let best: { width: number; height: number } | null = null
  let rotated = false
  const walk = (start: number, end: number, depth: number) => {
    let at = start
    while (at + 8 <= end && depth < 6) {
      let size = u32be(b, at)
      const type = ascii(b, at + 4, 4)
      let header = 8
      if (size === 1) {
        if (at + 16 > end) return
        size = u32be(b, at + 8) * 2 ** 32 + u32be(b, at + 12)
        header = 16
      } else if (size === 0) {
        size = end - at
      }
      if (size < header) return
      const boxEnd = Math.min(end, at + size)
      if (type === 'meta') walk(at + header + 4, boxEnd, depth + 1) // full box: version + flags
      else if (type === 'iprp' || type === 'ipco') walk(at + header, boxEnd, depth + 1)
      else if (type === 'ispe' && at + header + 12 <= b.length) {
        const width = u32be(b, at + header + 4)
        const height = u32be(b, at + header + 8)
        if (!best || width * height > best.width * best.height) best = { width, height }
      } else if (type === 'irot' && at + header < b.length) {
        rotated = (b[at + header] & 0x03) % 2 === 1
      }
      if (at + size > end && type !== 'meta' && type !== 'iprp' && type !== 'ipco') return
      at += size
    }
  }
  walk(0, b.length, 0)
  const found = best as { width: number; height: number } | null
  if (!found) return null
  return rotated ? valid({ width: found.height, height: found.width, type: 'avif' }) : valid({ ...found, type: 'avif' })
}

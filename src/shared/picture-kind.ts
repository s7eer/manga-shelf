/**
 * What a picture is, told by its own bytes: never by its name or by what a site calls it. An error page that was
 * sent as "001.jpg" is no picture, and a picture whose end is missing is not a whole one.
 */
export type PictureKind = 'jpeg' | 'png' | 'webp' | 'gif' | 'avif'

export const PICTURE_TYPES: Record<PictureKind, string> = {
  jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif'
}

/** The ending a file of each kind gets. */
export const PICTURE_ENDINGS: Record<PictureKind, string> = { jpeg: '.jpg', png: '.png', webp: '.webp', gif: '.gif', avif: '.avif' }

/** As many first bytes as `pictureKind` needs to know every kind. */
export const KIND_BYTES = 12
/** Some programs write a little more after the end of a picture. */
export const AFTER_END = 4096
/** So many zeros at the end were never written, because the power went or a copy has not come so far: Windows writes files in pieces of this size. A plain area at the end of a WebP is some hundred zeros. */
export const TORN_BYTES = 4096

const says = (bytes: Uint8Array, at: number, text: string): boolean =>
  bytes.length >= at + text.length && [...text].every((letter, index) => bytes[at + index] === letter.charCodeAt(0))
const u32 = (bytes: Uint8Array, at: number): number => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0

/** The kind of picture these first bytes begin; null for anything else. */
export function pictureKind(bytes: Uint8Array): PictureKind | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (bytes[0] === 0x89 && says(bytes, 1, 'PNG')) return 'png'
  if (says(bytes, 0, 'RIFF') && says(bytes, 8, 'WEBP')) return 'webp'
  if (says(bytes, 0, 'GIF8')) return 'gif'
  if (['avif', 'avis', 'mif1', 'msf1'].some((brand) => says(bytes, 4, `ftyp${brand}`))) return 'avif'
  return null
}

/**
 * Has a JPEG its end far in front of what was written behind it, as a phone writes megabytes of film there? It stands behind
 * the lines of the picture: what comes before them can hold a small copy of it with an end of its own.
 */
function endsBeforeMore(bytes: Uint8Array): boolean {
  let at = 2
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) at += bytes[at + 1] === 0xff ? 1 : 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
  for (at = bytes.indexOf(0xff, at + 2); at >= 0; at = bytes.indexOf(0xff, at + 1)) if (bytes[at + 1] === 0xd9) return true
  return false
}

/** The bytes run to the end of a picture of this kind: nothing was cut off on the way or on the disk. */
export function isWholePicture(bytes: Uint8Array, kind: PictureKind): boolean {
  if ((kind === 'webp' || kind === 'avif') && bytes.length > TORN_BYTES && bytes.subarray(-TORN_BYTES).every((byte) => byte === 0)) return false
  if (kind === 'webp') return bytes.length + 1 >= 8 + (((bytes[7] << 24) | (bytes[6] << 16) | (bytes[5] << 8) | bytes[4]) >>> 0)
  if (kind === 'avif') {
    // A row of boxes, each led by its own length; 0 means "to the end".
    for (let at = 0; at < bytes.length;) {
      const length = at + 8 <= bytes.length ? u32(bytes, at) : 0xffffffff
      if (length === 0 || (length === 1 && at > 0)) return true
      if (length < 8) return false
      at += length
      if (at > bytes.length) return false
    }
    return true
  }
  const end = bytes.subarray(Math.max(0, bytes.length - AFTER_END))
  // Inside a picture 0xff is always followed by something else, so its end cannot be met by chance.
  if (kind === 'jpeg') return end.some((byte, at) => byte === 0xff && end[at + 1] === 0xd9) || endsBeforeMore(bytes)
  if (kind === 'png') return end.some((byte, at) => byte === 0x49 && says(end, at, 'IEND'))
  let last = bytes.length - 1
  while (last > 0 && bytes[last] === 0) last--
  return bytes[last] === 0x3b
}

/** As many last bytes as `endsWell` looks at. */
export const END_BYTES = Math.max(AFTER_END, TORN_BYTES)

/**
 * The same for a file of which only its two ends were read: `head` from its beginning, `tail` the last ones of its
 * `length` bytes. True as well where the ends do not tell. A file that is still being copied can have its full length
 * already, with zeros where nothing has come yet.
 */
export function endsWell(head: Uint8Array, tail: Uint8Array, length: number): boolean {
  const kind = pictureKind(head)
  if (!kind || kind === 'avif') return true
  if (kind !== 'webp') return isWholePicture(tail, kind)
  const said = 8 + (((head[7] << 24) | (head[6] << 16) | (head[5] << 8) | head[4]) >>> 0)
  return length + 1 >= said && !(tail.length >= TORN_BYTES && tail.subarray(-TORN_BYTES).every((byte) => byte === 0))
}

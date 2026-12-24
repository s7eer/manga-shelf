import { nativeImage } from 'electron'
import { imageSize } from '../shared/image-size'

/** Opening a picture takes four bytes for each dot. This is the largest cover seen on a site (6400 x 9188). */
const MOST_DOTS = 60_000_000

/** A copy of a JPEG or PNG no wider than `width`; null when it cannot be opened (Electron's own reader knows no WebP). */
export function shrinkPicture(bytes: Uint8Array, width: number): Uint8Array | null {
  const size = imageSize(bytes)
  if (!size || size.width * size.height > MOST_DOTS) return null
  const image = nativeImage.createFromBuffer(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  return image.isEmpty() ? null : new Uint8Array(image.resize({ width, quality: 'better' }).toJPEG(86))
}

/** Wide enough for the largest place a cover is shown (the picture at the top of Home). */
const COVER_WIDTH = 1400
/** A front cover is at most this wide for its height; anything wider has the book's spine attached. */
const FRONT_ASPECT = 0.745
const FRONT_TRIM = 0.703

/**
 * A full-size cover file as the app keeps it: the front only, at most 1400 pixels
 * wide. Null when the picture cannot be read (the smaller copy stays).
 * @param spineRight Japanese books have the spine at the right of the front cover.
 */
export function prepareCover(bytes: Uint8Array, spineRight: boolean): { bytes: Uint8Array; width: number } | null {
  let image = nativeImage.createFromBuffer(Buffer.from(bytes))
  if (image.isEmpty()) return null
  const { width, height } = image.getSize()
  const aspect = width / height
  if (aspect > FRONT_ASPECT && aspect < 0.9) {
    const front = Math.round(height * FRONT_TRIM)
    image = image.crop({ x: spineRight ? 0 : width - front, y: 0, width: front, height })
  }
  if (image.getSize().width > COVER_WIDTH) image = image.resize({ width: COVER_WIDTH, quality: 'best' })
  return { bytes: new Uint8Array(image.toJPEG(90)), width: image.getSize().width }
}

/**
 * Opens a cover, sees what is in it, and makes the small copy that strips show. It knows nothing of the window, so that it can be
 * done beside it (look-worker.ts).
 */
import { imageSize, type ImageSize } from '../../../shared/image-size'
import { smallSize } from '../home/faces'
import { lookByEye, lookFor, type Look } from '../home/looks'
import { lightOf, type Light } from '../home/number-light'
import { COPY } from '../state/web-image'

export interface PictureFacts extends Look, Light {
  /** Its width next to its height, and its width in px. */
  ratio: number
  size: number
}
export interface LookedAt {
  facts: PictureFacts
  /** Files of its smaller copies; none where the picture is hardly larger. */
  copies: { width: number; bytes: Uint8Array<ArrayBuffer> }[]
}
/** `name`: the address of the picture on its site. `copies`: smaller ones are wanted. */
export interface LookAsk { src: string; name: string; copies: boolean }

/** Copies that are made, and how wide a picture is at least that they are made of. */
const COPIES = [{ width: COPY.strip, from: 300 }, { width: COPY.card, from: 960 }]
/** Wide enough to see faces in, and for the copy of a strip. */
const OPENED = 480
/** From here on opening a JPEG small is worth having all its bytes here. */
const WIDE = 1200
/** Opened whole, a picture of more dots takes tens of megabytes: one after another. */
const LARGE = 6_000_000

type Opened = { picture: ImageBitmap | VideoFrame; wide: number; high: number }

/** How large a picture is stands in its first bytes; behind a long note of a camera only when all of it is read. */
const HEAD = 32 * 1024
async function sizeOf(blob: Blob): Promise<ImageSize | null> {
  const head = imageSize(new Uint8Array(await blob.slice(0, HEAD).arrayBuffer()))
  return head ?? (blob.size > HEAD ? imageSize(new Uint8Array(await blob.arrayBuffer())) : null)
}

/** A JPEG can be opened small at once. An enormous one takes seventy megabytes otherwise. */
async function openSmall(bytes: ArrayBuffer, type: string, natural: { width: number; height: number }): Promise<Opened | null> {
  if (typeof ImageDecoder === 'undefined') return null
  const decoder = new ImageDecoder({ data: bytes, type, desiredWidth: OPENED, desiredHeight: Math.max(1, Math.round(OPENED / natural.width * natural.height)), preferAnimation: false })
  try {
    const { image } = await decoder.decode(), { displayWidth: wide, displayHeight: high } = image
    // A photo that lies on its side is turned only by the other way of opening it.
    if (Math.abs(wide / high / (natural.width / natural.height) - 1) < 0.05) return { picture: image, wide, high }
    image.close()
    return null
  } finally {
    decoder.close()
  }
}

let large: Promise<unknown> = Promise.resolve()
async function open(blob: Blob): Promise<Opened & { natural: number }> {
  const size = await sizeOf(blob)
  if (size?.type === 'jpeg' && size.width >= WIDE) {
    const small = await openSmall(await blob.arrayBuffer(), 'image/jpeg', size).catch(() => null)
    if (small) return { ...small, natural: size.width }
  }
  const whole = (): Promise<ImageBitmap> => createImageBitmap(blob)
  let picture: ImageBitmap
  if (size && size.width * size.height > LARGE) {
    const mine = large.then(whole)
    large = mine.catch(() => {})
    picture = await mine
  } else picture = await whole()
  return { picture, wide: picture.width, high: picture.height, natural: picture.width }
}

function drawn({ picture }: Opened, width: number, height: number, quality: ImageSmoothingQuality): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = quality
  context.drawImage(picture, 0, 0, width, height)
  return context
}

export async function lookAt({ src, name, copies: wanted }: LookAsk, signal: AbortSignal): Promise<LookedAt> {
  const answer = await fetch(src, { signal })
  if (!answer.ok) throw new Error(`The picture did not come (${answer.status})`)
  const opened = await open(await answer.blob())
  try {
    const ratio = opened.wide / opened.high, { width, height } = smallSize(ratio), { data } = drawn(opened, width, height, 'medium').getImageData(0, 0, width, height)
    const facts: PictureFacts = { ...(lookByEye(name) ?? lookFor(data, width, height)), ratio, size: opened.natural, ...lightOf(data, width, height) }
    // What is seen through stays so: JPEG knows no such thing.
    const isWhole = data.every((value, at) => at % 4 < 3 || value === 255), copies: LookedAt['copies'] = []
    for (const { width, from } of COPIES) {
      if (!wanted || opened.natural < from || opened.wide < width) continue
      const file = await drawn(opened, width, Math.max(1, Math.round(width / ratio)), 'high').canvas.convertToBlob({ type: isWhole ? 'image/jpeg' : 'image/webp', quality: 0.88 })
      copies.push({ width, bytes: new Uint8Array(await file.arrayBuffer()) })
    }
    return { facts, copies }
  } finally {
    opened.picture.close()
  }
}

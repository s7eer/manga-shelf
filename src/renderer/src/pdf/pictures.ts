import { imageSize } from '../../../shared/image-size'
import { END_BYTES, KIND_BYTES, endsWell, isWholePicture, pictureKind, type PictureKind } from '../../../shared/picture-kind'

/**
 * Opens the pictures of pages, also those whose file ends too soon: a download that stopped early, or a copy that is
 * still running. Two missing bytes are enough for `createImageBitmap` to refuse a picture that is whole to the eye.
 * What was drawn from such a file is remembered with it, so that the page can be drawn again when the file is another one.
 */

/** The file of a page as it was when it was read. */
export interface FileAsRead {
  address: string
  /** Its length and when it was written; null when it could not be read. */
  stamp: string | null
}

/* ---------- opening ---------- */

/** A decoder without a single row to show says nothing. After this long there is none; a large picture gets longer. */
const PATIENCE_MS = 2000
const PATIENCE_PER_DOT_MS = 1e-4

/** Only the size of the picture was in its file, and none of its rows. */
function isEmpty(bitmap: ImageBitmap): boolean {
  const context = new OffscreenCanvas(8, 64).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, 8, 64)
  return !context.getImageData(0, 0, 8, 64).data.some((value, at) => at % 4 === 3 && value > 0)
}

/** A picture as far as its file goes. The rows that are missing stay clear. */
async function openCut(file: Blob, options?: ImageBitmapOptions): Promise<ImageBitmap> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const size = imageSize(bytes)
  if (!size) throw new Error('This is no picture.')
  // A copy that is running can have its full length already, with zeros where nothing has come yet.
  let end = bytes.length
  while (end > 0 && bytes[end - 1] === 0) end--
  // The stream is never closed: told that more will come, the decoder hands out the rows it has. Told that this was all, it refuses.
  const data = new ReadableStream<Uint8Array<ArrayBuffer>>({ start: (stream) => stream.enqueue(bytes.subarray(0, end)) })
  const decoder = new ImageDecoder({ type: `image/${size.type}`, data })
  let timer = 0
  try {
    const { image } = await Promise.race([
      decoder.decode({ completeFramesOnly: false }),
      new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('Nothing of this picture is there.')), PATIENCE_MS + size.width * size.height * PATIENCE_PER_DOT_MS) })
    ])
    try {
      const bitmap = await createImageBitmap(image, options)
      if (!isEmpty(bitmap)) return bitmap
      bitmap.close()
      throw new Error('Nothing of this picture is there.')
    } finally {
      image.close()
    }
  } finally {
    window.clearTimeout(timer)
    decoder.close()
  }
}

export interface OpenedPicture {
  bitmap: ImageBitmap
  /** Its file runs to the end of the picture. */
  whole: boolean
}

const bytesOf = async (file: Blob): Promise<Uint8Array> => new Uint8Array(await file.arrayBuffer())

/** Opens a picture to be drawn, in another size if that is asked for. */
export async function openPicture(file: Blob, options?: ImageBitmapOptions): Promise<OpenedPicture> {
  const bitmap = await createImageBitmap(file, options).catch(() => null)
  if (!bitmap) return { bitmap: await openCut(file, options), whole: false }
  const [head, tail] = await Promise.all([file.slice(0, KIND_BYTES), file.slice(-END_BYTES)].map(bytesOf))
  // A phone puts a film behind a photo: then its end stands somewhere in the middle.
  return { bitmap, whole: endsWell(head, tail, file.size) || (pictureKind(head) === 'jpeg' && isWholePicture(await bytesOf(file), 'jpeg')) }
}

/* ---------- the file behind it ---------- */

const lengthOf = (response: Response): string => /\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '')?.[1] ?? response.headers.get('Content-Length') ?? ''
/** A page in an archive has no time of its own: there its length has to do. */
const stampOf = (response: Response): string => response.headers.get('X-File-Stamp') ?? lengthOf(response)

/** The file of a page, or null when it cannot be read now. */
export async function readFile(address: string): Promise<FileAsRead & { file: Blob | null }> {
  const response = await fetch(address, { cache: 'no-store' }).catch(() => null)
  const file = response?.ok ? await response.blob().catch(() => null) : null
  return { address, file, stamp: file && response ? stampOf(response) : null }
}

/** Another file lies there now than the one that was read, or one that can be read at all. */
export async function hasChanged({ address, stamp }: FileAsRead): Promise<boolean> {
  const response = await fetch(address, { method: 'HEAD', cache: 'no-store' }).catch(() => null)
  return !!response?.ok && stampOf(response) !== stamp
}

/** A file is looked at again after this long, then after twice as long, and so on, but at least so often. */
const FIRST_LOOK_MS = 1500
const SELDOM_MS = 30_000

/** Calls `changed` once, when another file lies there than the one that was read. Returns what ends the watch. */
export function whenChanged(file: FileAsRead, changed: () => void): () => void {
  let timer = 0
  let over = false
  const look = (after: number): void => {
    timer = window.setTimeout(() => {
      void hasChanged(file).then((is) => {
        if (over) return
        if (is) changed()
        else look(Math.min(SELDOM_MS, after * 2))
      })
    }, after)
  }
  look(FIRST_LOOK_MS)
  return () => { over = true; window.clearTimeout(timer) }
}

/**
 * For a picture that the browser shows from its address: its kind and its file when that ends too soon; null when all
 * of it is there, or nothing can be said. Only the two ends of the file are read, unless these say that something is missing.
 */
export async function endsTooSoon(address: string): Promise<(FileAsRead & { kind: PictureKind }) | null> {
  const part = async (from: number, to: number) => {
    const response = await fetch(address, { headers: { Range: `bytes=${from}-${to}` }, cache: 'no-store' }).catch(() => null)
    const bytes = response?.ok ? await response.arrayBuffer().catch(() => null) : null
    return response && bytes && { response, bytes: new Uint8Array(bytes) }
  }
  const head = await part(0, KIND_BYTES - 1)
  const kind = head && pictureKind(head.bytes)
  if (!head || !kind) return null
  // A page that lies packed in its archive always comes whole.
  const length = head.response.status === 206 ? Number(lengthOf(head.response)) : head.bytes.length
  const tail = head.bytes.length === length ? head : await part(Math.max(0, length - END_BYTES), length - 1)
  if (!tail || endsWell(head.bytes, tail.bytes, length)) return null
  if (kind === 'jpeg') {
    const all = tail === head ? head : await part(0, length - 1)
    if (all && isWholePicture(all.bytes, kind)) return null
  }
  return { address, stamp: stampOf(head.response), kind }
}

/** Canvases that do not show a whole page, each with the file it was drawn from. */
const unfinished = new WeakMap<HTMLCanvasElement, FileAsRead>()
export const setUnfinished = (canvas: HTMLCanvasElement, { address, stamp }: FileAsRead): void => { unfinished.set(canvas, { address, stamp }) }
export const unfinishedFile = (canvas: HTMLCanvasElement): FileAsRead | undefined => unfinished.get(canvas)

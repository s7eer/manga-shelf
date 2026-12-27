/** A cover from a site: asked for no wider than it is shown, and for no longer than it is on the page. */
import type { ImgHTMLAttributes, SyntheticEvent } from 'react'
import { hasBackend } from '../state/library'
import { webImageSrc } from '../state/sources'

/** How wide covers are shown at most, for a sharp picture on every screen. */
export const COVER = { card: 480, large: 720 } as const

/** A picture that is taken off the page would go on loading; without an address it stops. */
export function letGoOf(element: HTMLImageElement | null): void {
  // Looked at when the page has changed: React also calls this when it only puts the picture back.
  queueMicrotask(() => { if (element && !element.isConnected && !element.complete) element.src = '' })
}

async function makeSmaller(url: string, width: number): Promise<void> {
  const response = await fetch(webImageSrc(url))
  const bitmap = await createImageBitmap(await response.blob(), { resizeWidth: width, resizeQuality: 'high' })
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
  const small = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
  await window.mangaShelf.keepSmallerPicture(url, width, new Uint8Array(await small.arrayBuffer()))
}

/** Copies are made when no enormous cover has come for this long. */
const REST_MS = 3000
const seen = new Set<string>()
const waiting: { url: string; width: number }[] = []
let timer = 0
let working = false

async function work(): Promise<void> {
  if (working) return
  working = true
  for (let next = waiting.shift(); next; next = waiting.shift()) await makeSmaller(next.url, next.width).catch(() => { /* It is shown as it is again. */ })
  working = false
}

/**
 * The main process makes small copies of far too large covers, but its reader opens only JPEG and PNG. Any other kind
 * arrives here as it is: the copy is made here, once, and shown from the next time on. An original can take a hundred
 * megabytes while it is open, so that is done one after another, and not while the window opens the ones on screen.
 */
export function keepSmaller(url: string, width: number): void {
  const key = `${url} ${width}`
  if (seen.has(key) || !hasBackend()) return
  seen.add(key)
  waiting.push({ url, width })
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void work(), REST_MS)
}

/** The width of each cover that was shown next to its height: a page that shows it large has the right place for it before it comes. Null = it did not come. */
const shapes = new Map<string, number | null>()
export const shapeShown = (url: string): number | null | undefined => shapes.get(url)

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'width'> {
  url: string
  size?: keyof typeof COVER
}

export function SitePicture({ url, size = 'card', onLoad, onError, ...rest }: Props) {
  const width = COVER[size]
  const loaded = (event: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = event.currentTarget
    if (naturalWidth > width * 2) keepSmaller(url, width)
    if (naturalWidth && naturalHeight) shapes.set(url, naturalWidth / naturalHeight)
    onLoad?.(event)
  }
  const failed = (event: SyntheticEvent<HTMLImageElement>) => {
    // One that was let go of has not failed.
    if (event.currentTarget.isConnected) shapes.set(url, null)
    onError?.(event)
  }
  return <img ref={(element) => () => letGoOf(element)} src={webImageSrc(url, width)} alt="" draggable={false} onLoad={loaded} onError={failed} {...rest} />
}

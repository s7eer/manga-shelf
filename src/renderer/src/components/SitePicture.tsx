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

const made = new Set<string>()

/**
 * The main process makes small copies of far too large covers, but its reader opens only JPEG and PNG. Any other kind
 * arrives here as it is: the copy is made beside the window's own thread, once, and shown from the next time on.
 */
async function keepSmaller(url: string, width: number): Promise<void> {
  const key = `${url} ${width}`
  if (made.has(key) || !hasBackend()) return
  made.add(key)
  const response = await fetch(webImageSrc(url))
  const bitmap = await createImageBitmap(await response.blob(), { resizeWidth: width, resizeQuality: 'high' })
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
  const small = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
  window.mangaShelf.keepSmallerPicture(url, width, new Uint8Array(await small.arrayBuffer()))
}

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'width'> {
  url: string
  size?: keyof typeof COVER
}

export function SitePicture({ url, size = 'card', onLoad, ...rest }: Props) {
  const width = COVER[size]
  const loaded = (event: SyntheticEvent<HTMLImageElement>) => {
    if (event.currentTarget.naturalWidth > width * 2) void keepSmaller(url, width).catch(() => {})
    onLoad?.(event)
  }
  return <img ref={(element) => () => letGoOf(element)} src={webImageSrc(url, width)} alt="" draggable={false} onLoad={loaded} {...rest} />
}

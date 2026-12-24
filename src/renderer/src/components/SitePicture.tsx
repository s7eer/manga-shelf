/** A cover from a site: asked for no wider than it is shown, and for no longer than it is on the page. */
import type { ImgHTMLAttributes } from 'react'
import { webImageSrc } from '../state/sources'

/** How wide covers are shown at most, for a sharp picture on every screen. */
export const COVER = { card: 480, large: 720 } as const

/** A picture that is taken off the page would go on loading; without an address it stops. */
export function letGoOf(element: HTMLImageElement | null): void {
  // Looked at when the page has changed: React also calls this when it only puts the picture back.
  queueMicrotask(() => { if (element && !element.isConnected && !element.complete) element.src = '' })
}

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'width'> {
  url: string
  size?: keyof typeof COVER
}

export const SitePicture = ({ url, size = 'card', ...rest }: Props) => (
  <img ref={(element) => () => letGoOf(element)} src={webImageSrc(url, COVER[size])} alt="" draggable={false} decoding="async" {...rest} />
)

import { webImageSrc } from '../state/sources'
import { EnhancedLayer } from './EnhancedLayer'

interface Props {
  chapterUrl: string
  page: number
  /** The page's remote image URL (shown through the manga://web/ proxy). */
  imageUrl: string
  enhance: boolean
  /** Bump to reload a page whose image failed. */
  retryToken: number
  register(page: number, element: HTMLImageElement | null): void
  onLoad(page: number, image: HTMLImageElement): void
  onError(page: number): void
}

/**
 * One web page inside a page box: the image fills the box (which already has
 * the page's shape), and the enhanced copy is laid on top once it is ready.
 * The image is the upscaler seam: one element per page, addressed by data-page.
 */
export function WebPageImage({ chapterUrl, page, imageUrl, enhance, retryToken, register, onLoad, onError }: Props) {
  // A retry gets a new URL (the fragment never reaches the proxy) so the browser asks again.
  const src = webImageSrc(imageUrl) + (retryToken ? `#retry-${retryToken}` : '')
  return (
    <>
      <img
        key={retryToken}
        ref={(element) => register(page, element)}
        className="source-reader-image"
        data-page={page}
        src={src}
        alt=""
        draggable={false}
        decoding="async"
        onLoad={(event) => onLoad(page, event.currentTarget)}
        onError={() => onError(page)}
      />
      <EnhancedLayer sourceUrl={chapterUrl} page={page} enabled={enhance} />
    </>
  )
}

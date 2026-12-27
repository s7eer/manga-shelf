import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { letGoOf } from '../components/SitePicture'
import { useNetworkReturn } from '../state/network'
import { usePageTurn } from '../state/page-turns'
import { webImageSrc } from '../state/sources'
import { EnhancedLayer } from './EnhancedLayer'

interface Props {
  chapterUrl: string
  page: number
  /** The page's remote image URL (shown through the manga://web/ proxy). */
  imageUrl: string
  enhance: boolean
  /** Bump to try the pages again that did not load. The ones that did are left alone. */
  retryToken: number
  /** The site said that it does not have the pages that failed. */
  missing: boolean
  register(page: number, element: HTMLImageElement | null): void
  onLoad(page: number, image: HTMLImageElement): void
  onError(page: number): void
}

/**
 * One web page inside a page box: the image fills the box (which already has the page's shape), over a quiet sheet with
 * the page's number that it covers as it arrives. The enhanced copy is laid on top once it is ready. A page that did not
 * come says so and offers another try; when the network returns it is tried by itself.
 * The image is the upscaler seam: one element per page, addressed by data-page.
 */
export function WebPageImage(props: Props) {
  // Another picture in the same box starts anew.
  return <PagePicture key={props.imageUrl} {...props} />
}

function PagePicture({ chapterUrl, page, imageUrl, enhance, retryToken, missing, register, onLoad, onError }: Props) {
  /** Part of the address, so that the browser asks again; the main process never sees it. */
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'waiting' | 'here' | 'failed'>('waiting')
  const failed = state === 'failed'
  const turn = usePageTurn(chapterUrl, page)
  const again = useRef(() => {})
  again.current = () => {
    if (!failed) return
    setState('waiting')
    setAttempt((value) => value + 1)
  }

  const first = useRef(retryToken)
  useEffect(() => { if (retryToken !== first.current) again.current() }, [retryToken])
  useNetworkReturn(failed, () => again.current())

  // The box itself turns the page when it is pressed.
  const tryAgain = (event: MouseEvent) => {
    event.stopPropagation()
    again.current()
  }
  return (
    <>
      {/* The words are said once, in the notice over the pages: it has the button for the keyboard and for screen readers. */}
      {state !== 'here' && (
        <span className="page-waiting" data-testid={failed ? 'page-failed' : undefined} aria-hidden="true">
          {failed
            ? <span className="page-failed" onClick={tryAgain}>{missing ? 'This page is missing from the site' : 'This page did not load'}<span className="reader-control small">Try again</span></span>
            : <span className="page-number">{page}</span>}
        </span>
      )}
      {!failed && (
        <span className="page-turner" data-turn={turn || undefined}><img
          key={attempt}
          ref={(element) => {
            register(page, element)
            return () => {
              register(page, null)
              letGoOf(element)
            }
          }}
          className="source-reader-image"
          data-page={page}
          src={webImageSrc(imageUrl) + (attempt ? `#retry-${attempt}` : '')}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={(event) => { setState('here'); onLoad(page, event.currentTarget) }}
          onError={() => { setState('failed'); onError(page) }}
        /></span>
      )}
      <EnhancedLayer sourceUrl={chapterUrl} page={page} enabled={enhance} />
    </>
  )
}

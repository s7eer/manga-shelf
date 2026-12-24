/**
 * The cover of a web-source work, loaded through the manga://web/ proxy, with
 * a titled fallback when the site has no cover or it fails to load. The same
 * image, blurred, is the details panel's backdrop.
 */
import { useState } from 'react'
import { useNetworkReturn } from '../state/network'
import { webImageSrc } from '../state/sources'
import { SeriesTitle } from './common'
import { Glow } from './Glow'
import { COVER, SitePicture } from './SitePicture'

/** A remote cover; the work's title on the app's maroon cover colour shows until it loads, or when it cannot. */
export function SourceMangaCover({ thumbnail, title }: { thumbnail: string | null; title: string }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading')
  useNetworkReturn(state === 'failed', () => setState('loading'))
  return (
    <span className={`source-cover${state === 'loaded' ? ' is-loaded' : ''}`} aria-hidden="true">
      <span className="source-cover-name"><SeriesTitle title={title} /></span>
      {thumbnail && state !== 'failed' && (
        <SitePicture url={thumbnail} size="large" onLoad={() => setState('loaded')} onError={() => setState('failed')} />
      )}
    </span>
  )
}

/** The colours of the cover, softly, behind the details panel; nothing when there is no cover. */
export const SourceMangaBackdrop = ({ thumbnail }: { thumbnail: string | null }) => (
  <span className="source-hero-backdrop" aria-hidden="true">
    <Glow image={thumbnail && webImageSrc(thumbnail, COVER.large)} />
  </span>
)

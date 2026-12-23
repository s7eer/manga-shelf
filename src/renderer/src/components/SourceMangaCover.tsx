/**
 * The cover of a web-source work, loaded through the manga://web/ proxy, with
 * a titled fallback when the site has no cover or it fails to load. The same
 * image, blurred, is the details panel's backdrop.
 */
import { useState } from 'react'
import { webImageSrc } from '../state/sources'
import { SeriesTitle } from './common'

/** A remote cover; the work's title on the app's maroon cover colour shows until it loads, or when it cannot. */
export function SourceMangaCover({ thumbnail, title }: { thumbnail: string | null; title: string }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading')
  return (
    <span className={`source-cover${state === 'loaded' ? ' is-loaded' : ''}`} aria-hidden="true">
      <span className="source-cover-name"><SeriesTitle title={title} /></span>
      {thumbnail && state !== 'failed' && (
        <img
          src={webImageSrc(thumbnail)}
          alt=""
          draggable={false}
          onLoad={() => setState('loaded')}
          onError={() => setState('failed')}
        />
      )}
    </span>
  )
}

/** A blurred, darkened copy of the cover behind the details panel; nothing when there is no cover. */
export function SourceMangaBackdrop({ thumbnail }: { thumbnail: string | null }) {
  const [failed, setFailed] = useState(false)
  if (!thumbnail || failed) return <span className="source-hero-backdrop" aria-hidden="true" />
  return (
    <span className="source-hero-backdrop" aria-hidden="true">
      <img src={webImageSrc(thumbnail)} alt="" draggable={false} onError={() => setFailed(true)} />
    </span>
  )
}

/** The cover for the book of a found work. Its sites have it in every size, some hardly wider than a stamp, so another one takes its place where that is much sharper. */
import { useRef } from 'react'
import { webImageSrc } from '../state/sources'
import { usePicture, type PictureFacts } from '../strips/look-once'

/** Covers that are looked at until one is sharp enough. */
const LOOKED = [0, 1, 2, 3]
/** Only one that is so much wider takes the place of the one that stands there. */
const WIDER = 1.3
/** A picture that is drawn this much larger than it is still looks sharp. */
const STRETCH = 0.85
/** Covers are asked for no wider than this (COVER in components/SitePicture.tsx). */
const CARD = 480, LARGE = 720

/** `wide`: how wide the book is, px. `more`: AniList may still bring one. `seen`: null while nobody has looked at one, 'gone' where there is none. */
export function useCover(covers: readonly string[], wide: number, more: boolean): { src: string | null; seen: PictureFacts | 'gone' | null } {
  const stands = useRef<{ url: string; seen: PictureFacts } | null>(null), need = Math.min(CARD * STRETCH, wide * STRETCH * Math.min(1.5, window.devicePixelRatio))
  let best = stands.current && covers.includes(stands.current.url) ? stands.current : null, waits = false
  for (const at of LOOKED) {
    // The next one is asked for only when those before it are gone or not sharp; and before the sites AniList has a word, or every search would show another cover.
    const url = !waits && !(best && (more || best.seen.size >= need)) ? covers[at] : undefined, seen = usePicture(url ? webImageSrc(url, CARD) : null)
    if (!url) continue
    if (!seen) waits = true
    else if (seen !== 'gone' && (!best || seen.size > best.seen.size * WIDER)) best = { url, seen }
  }
  stands.current = best
  return { src: best && webImageSrc(best.url, LARGE), seen: best?.seen ?? (waits || more ? null : 'gone') }
}

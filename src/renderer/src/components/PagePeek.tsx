/** One page of a chapter in small, or the words of a paragraph: enough for a person to see that it is the right one. */
import { useEffect, useState, type ReactNode } from 'react'
import type { Progress } from '../../../shared/types'
import type { SourceId } from '../../../shared/sources'
import { readChapter } from '../novel/texts'
import { webImageSrc } from '../state/sources'

const WORDS = 150

export interface PeekAt {
  sourceId: SourceId
  chapterUrl: string
  novel: boolean
  /** The page to show, once it is known how many there are. */
  spot(pages: number): Pick<Progress, 'page' | 'share'>
  /** A picture of that page that is kept here, for a site that does not answer any more. */
  kept?(): Promise<string | null>
}

export type Peek =
  | { state: 'looking' | 'failed' }
  /** `pages`: how many the chapter has, when somebody could say. */
  | { state: 'there'; pages?: number; page: number; share?: number; image: string }
  | { state: 'there'; pages: number; page: number; share?: number; words: string }

type Found = { images: string[] } | { paragraphs: string[] } | { kept: string } | { failed: true }

async function lookAt({ sourceId, chapterUrl, novel, kept }: PeekAt): Promise<Found> {
  const found = novel
    ? await readChapter({ from: 'site', sourceId, url: chapterUrl }, '').then(({ paragraphs }) => ({ paragraphs }), () => null)
    : await window.mangaShelf.sourceChapterPages(sourceId, chapterUrl).then((reply) => (reply.ok && reply.value.images.length ? { images: reply.value.images } : null), () => null)
  const picture = found ? null : await kept?.().catch(() => null)
  return found ?? (picture ? { kept: picture } : { failed: true })
}

/** Null = nothing to look at. */
export function usePeek(at: PeekAt | null): Peek | null {
  const [found, setFound] = useState<{ key: string; what: Found } | null>(null)
  const key = at && `${at.sourceId}|${at.chapterUrl}`
  useEffect(() => {
    if (!at || !key) return
    let gone = false
    let picture: string | null = null
    const letGo = (): void => { if (picture) URL.revokeObjectURL(picture) }
    void lookAt(at).then((what) => {
      if ('kept' in what) picture = what.kept
      if (gone) letGo()
      else setFound({ key, what })
    })
    return () => { gone = true; letGo() }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!at) return null
  if (found?.key !== key) return { state: 'looking' }
  const { what } = found!
  if ('failed' in what) return { state: 'failed' }
  if ('kept' in what) return { state: 'there', ...at.spot(0), image: what.kept }
  const pages = 'images' in what ? what.images.length : what.paragraphs.length
  const spot = at.spot(pages)
  const page = Math.min(Math.max(1, spot.page), pages)
  return 'images' in what ? { state: 'there', pages, ...spot, page, image: webImageSrc(what.images[page - 1], 480) } : { state: 'there', pages, ...spot, page, words: what.paragraphs[page - 1] }
}

export function PagePeek({ peek, site, name, testId, children }: { peek: Peek; site: string; name: string; testId: string; children?: ReactNode }) {
  const [broken, setBroken] = useState('')
  const there = peek.state === 'there' ? peek : null
  const image = there && 'image' in there && broken !== there.image ? there.image : null
  const words = there && 'words' in there ? there.words : null
  return (
    <figure className="peek" data-testid={testId} data-state={peek.state} data-page={there?.page}>
      <span className={`peek-page${words !== null ? ' is-text' : ''}`} aria-hidden={image ? true : undefined}>
        {image ? <img src={image} alt="" draggable={false} style={{ objectPosition: `50% ${Math.round((there!.share ?? 0) * 100)}%` }} onError={() => setBroken(image)} />
          : words !== null ? <span dir="auto">{words.length > WORDS ? `${words.slice(0, WORDS).trimEnd()}…` : words}</span>
          : peek.state === 'looking' ? <span className="bone" />
          : <span className="peek-none">No picture of this page</span>}
      </span>
      <figcaption>
        <small><bdi>{site}</bdi></small>
        <b><bdi>{name}</bdi></b>
        {children}
      </figcaption>
    </figure>
  )
}

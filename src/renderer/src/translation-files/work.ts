/** Works and chapters as this part sees them: those of the library, those on a site, and the one that is open in a reader. */
import { useEffect } from 'react'
import type { SourceMangaDetails } from '../../../shared/sources'
import type { Chapter } from '../../../shared/types'
import { webChapters } from '../../../shared/web-series'
import type { Work } from './compare'

/** The page of a work on a site, in the shape a work of the library has: nobody may have opened a chapter of it yet. */
export const workOnSite = ({ sourceId, url, title, thumbnail, chapters, kind }: Pick<SourceMangaDetails, 'sourceId' | 'url' | 'title' | 'thumbnail' | 'chapters' | 'kind'>): Work => ({
  id: '', title, rootPath: url, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 0,
  chapters: webChapters(chapters, { novel: kind === 'novel' }), web: { sourceId, url, thumbnail, shelved: false, checkedAt: 0 }
})

export interface OpenChapter {
  work: Work
  chapter: Chapter
  variant: string | null
  /** The addresses of its pages, on a site. */
  images?: readonly string[]
  /** The paragraphs of a novel with the name of the chapter at 0. */
  texts?: readonly string[]
}

let open: OpenChapter | null = null
/** What is open in a reader now. A file that is dropped there is for this work, and the pages of a site can only be compared here. */
export const openHere = (): OpenChapter | null => open

export function useOpenHere(chapter: OpenChapter | null): void {
  useEffect(() => {
    open = chapter
    return () => { if (open === chapter) open = null }
  }, [chapter])
}

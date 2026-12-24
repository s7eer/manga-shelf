import { useEffect } from 'react'
import { useNav } from '../state/nav'
import { useOpenWebChapter } from '../state/web-library'
import type { WebWork } from './useWebChapter'

/**
 * A novel that was asked for as a comic, on a site that has both: a place, a chapter or a row of news from before the
 * app knew the difference. The reader for novels takes over at the same chapter, in place of this one, and the library
 * notes what the work is. True while that is about to happen: nothing went wrong then, whatever the pages say.
 */
export function useNovelInstead({ details, silent }: Pick<WebWork, 'details' | 'silent'>, chapterUrl: string, isText: boolean): boolean {
  const openWebChapter = useOpenWebChapter()
  const { replace } = useNav()
  const novel = details && (isText || details.kind === 'novel') ? details : null
  useEffect(() => {
    if (!novel || openWebChapter({ ...novel, kind: 'novel' }, chapterUrl, 1, true)) return
    // The site does not list this chapter any more: the work's page has the others.
    replace({ name: 'source-manga', sourceId: novel.sourceId, url: novel.url })
  }, [novel, chapterUrl]) // eslint-disable-line react-hooks/exhaustive-deps
  return novel !== null || (isText && !silent)
}

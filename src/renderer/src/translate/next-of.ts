import type { LanguageId } from '../../../shared/languages/index'
import type { SourceChapter, SourceId, SourceInfo } from '../../../shared/sources'
import type { Chapter, Series } from '../../../shared/types'
import { openSource } from '../pdf/sources'
import { chapterSource } from '../reader/useChapter'
import { keptList, pageList } from '../reader/useWebChapter'
import { chapterLabel } from '../reader/webChapters'
import { isFileAlready, isThereAlready } from './already-there'
import type { NextChapter } from './next-chapter'

/** The next chapter of a work, as it is translated ahead (next-chapter.ts): one of its files, or one of its site. `language`: the one it is translated into. */

export function nextFile(series: Series, chapter: Chapter, edition: string | null, language: LanguageId): NextChapter {
  const { url } = chapterSource(series, chapter, edition)
  return {
    sourceUrl: url, label: chapter.label, title: { work: series.title, chapter: chapter.label }, already: isFileAlready(series, chapter, edition, language),
    open: async () => ({ sourceUrl: url, pageCount: (await openSource(url)).pageCount })
  }
}

/** Its list of pages is the one the reader takes when it is opened: the site is asked for it once. */
export function nextOnSite(sourceId: SourceId, site: SourceInfo | undefined, chapter: SourceChapter, work: string, language: LanguageId): NextChapter {
  const { url } = chapter, label = chapterLabel(chapter)
  return {
    sourceUrl: url, label, title: { work, chapter: label }, already: isThereAlready(site, chapter, language),
    open: async () => {
      const images = keptList(url) ?? await pageList(sourceId, url, false)
      return { sourceUrl: url, pageCount: images.length, webImages: images }
    }
  }
}

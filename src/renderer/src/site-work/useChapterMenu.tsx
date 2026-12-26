/** What a right click on a chapter offers: the marks of the library, and in a work it does not have yet, how far somebody has read it elsewhere. */
import { useState, type ReactNode } from 'react'
import type { SourceChapter, SourceMangaDetails } from '../../../shared/sources'
import type { Series } from '../../../shared/types'
import { mergeWebChapters } from '../../../shared/web-series'
import type { MenuItem } from '../components/menu-item'
import { showNotice } from '../components/Notices'
import { PopMenu, type MenuPlace } from '../components/PopMenu'
import { useMarking } from '../library/chapter-marks'
import { markEntries } from '../library/mark-entries'
import { readSet, useLibrary } from '../state/library'
import { libraryChapter } from '../state/web-library'
import { chapterEntries } from '../translation-files/menu'
import { workOnSite } from '../translation-files/work'

export function useChapterMenu(work: SourceMangaDetails | null, series: Series | null, isElsewhere: boolean): { open(chapter: SourceChapter, at: MenuPlace): void; menu: ReactNode } {
  const { library, saveWebWork, setRead } = useLibrary()
  const mark = useMarking(series?.id ?? '')
  const [asked, setAsked] = useState<{ url: string; at: MenuPlace } | null>(null)
  /** By its address: a look for new chapters may have brought a new list since the menu opened. */
  const itemsOf = (url: string): MenuItem[] => {
    const chapter = work?.chapters.find((entry) => entry.url === url)
    if (!work || !chapter) return []
    const kept = series && libraryChapter(series, chapter)
    if (kept) return [...markEntries(series, kept, readSet(library, series.id), mark), ...chapterEntries(series, kept)]
    // One that nobody has opened here can have a translation out of a file.
    const site = workOnSite(work), listed = site.chapters.find(({ file }) => file === url), translation = listed ? chapterEntries(site, listed) : []
    if (isElsewhere || chapter.locked) return translation
    return [{
      label: 'Mark as read up to here',
      run: () => {
        const { id } = saveWebWork(work), all = mergeWebChapters([], work.chapters, { novel: work.kind === 'novel' }).chapters
        const keys = all.slice(0, all.findIndex(({ file }) => file === url) + 1).map(({ key }) => key)
        showNotice(`${keys.length} ${keys.length === 1 ? 'chapter' : 'chapters'} marked as read.`, [{ label: 'Undo', run: setRead(id, keys, true) }])
      }
    }, ...translation]
  }
  return {
    open: ({ url }, at) => { if (itemsOf(url).length) setAsked({ url, at }) },
    menu: asked && <PopMenu label="Chapter" at={asked.at} items={itemsOf(asked.url)} onClose={() => setAsked(null)} />
  }
}

/** "Download" on the page of a work that is read on a site: the same choices as on the site's own page. */
import { useMemo } from 'react'
import type { NextUp } from '../../../shared/next-up'
import type { Series } from '../../../shared/types'
import { oldestFirst } from '../../../shared/web-series'
import { SourceMangaDownloadMenu } from '../components/SourceMangaDownloadAll'
import { useFolderChapters, useQueueChapters, useSavedChapters } from '../components/SourceMangaDownloads'
import { siteDetails } from './site-details'

export function DownloadMenu({ series, next, read }: { series: Series; next: NextUp | null; read: ReadonlySet<string> }) {
  const work = useMemo(() => siteDetails(series), [series])
  const ascending = useMemo(() => oldestFirst(work.chapters), [work])
  const saved = useSavedChapters(work.url), inFolder = useFolderChapters(work), { download } = useQueueChapters(work)
  const start = useMemo(() => {
    const from = next && next.step !== 'start' ? series.chapters.indexOf(next.chapter) : -1
    return from < 0 ? null : (series.chapters.slice(from).find(({ key }) => !read.has(key)) ?? series.chapters[series.chapters.length - 1]).file
  }, [series, next, read])
  return <SourceMangaDownloadMenu ascending={ascending} start={start} saved={saved} inFolder={inFolder} download={download} />
}
